const express = require('express');
const router = express.Router();
const {
    listRecords, getRecord, saveRecord, updateRecord, deleteRecord, saveNotification
} = require('../dbRecords');
const { acceptFields, text, date, oneOf } = require('../fieldRules');
const internshipStore = require('../internshipStore');
const crypto = require('crypto');
const { withTransaction } = require('../dbPool');

const normalize = (value) => String(value || '').trim().toLowerCase();
const todayString = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const addDaysToDate = (dateString, days) => {
    const date = new Date(`${dateString}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
};
const fail = (res, error) => {
    console.error('Fees/fleet database error:', error.message);
    return res.status(500).json({ success: false, message: 'Database request failed' });
};
const connectionOf = (req) => req.app.locals.connection;

async function recordById(connection, type, id) {
    const [rows] = await connection.promise().query(
        'SELECT id, record_key, payload FROM app_records WHERE id = ? AND record_type = ? LIMIT 1', [id, type]
    );
    if (!rows.length) return null;
    const payload = typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload) : rows[0].payload;
    return { ...payload, id: Number(rows[0].id), record_key: rows[0].record_key };
}

async function vehicleDetails(connection, vehicleid) {
    const [rows] = await connection.promise().query(
        `SELECT v.*, r.routename, r.city, d.staffname AS driver_name, d.mobileno AS driver_phone
         FROM vehicle v LEFT JOIN route r ON r.routeid = v.routeid
         LEFT JOIN driver d ON d.vehicleid = v.vehicleid WHERE v.vehicleid = ? LIMIT 1`, [vehicleid]
    );
    return rows[0] || null;
}

async function routeFeeMap(connection) {
    const routeFees = await listRecords(connection, 'bus_route_fee');
    return new Map(routeFees.map((item) => [String(item.routeid || item.record_key), Number(item.fee_amount) || 0]));
}

async function travellerFeeRoster(connection) {
    const [travellers] = await connection.promise().query(`
        SELECT t.id AS traveller_id, t.name AS student_name, t.rollno, t.role, t.branch, t.year,
               t.city, t.routeid, t.stage_name, t.point, r.routename, vm.busno, t.phoneno
        FROM traveller t
        LEFT JOIN route r ON r.routeid = t.routeid
        LEFT JOIN (
            SELECT routeid, MIN(vehicleid) AS busno
            FROM (SELECT routeid, vehicleid FROM vehicle WHERE routeid IS NOT NULL GROUP BY routeid, vehicleid) distinct_vehicles
            GROUP BY routeid
        ) vm ON vm.routeid = t.routeid
        WHERE t.routeid IS NOT NULL AND t.routeid <> '' AND LOWER(COALESCE(t.role, 'student')) <> 'staff'
        ORDER BY t.name
    `);
    return travellers;
}

// Finding F19: what a student's fee record should say now, from the route fee and the saved
// record (if any). needsSave: the saved record is missing or out of date. Pure: saves nothing.
function feeRowFor(traveller, existing, routeFees) {
    const key = String(traveller.rollno || '').trim();
    const configuredFee = routeFees.get(String(traveller.routeid));
    const totalFee = configuredFee || Number(existing?.total_fee) || 0;
    const common = {
        ...(existing || {}), traveller_id: traveller.traveller_id, student_name: traveller.student_name,
        rollno: key, role: traveller.role || 'Student', branch: traveller.branch, year: traveller.year,
        city: traveller.city, routeid: traveller.routeid, routename: traveller.routename,
        stage_name: traveller.stage_name || traveller.point, busno: traveller.busno, phoneno: traveller.phoneno
    };
    if (!(totalFee > 0)) {
        return { row: { ...common, total_fee: 0, paid_amount: 0, pending_amount: 0, status: 'Fee Not Set' }, needsSave: false };
    }
    const paid = Math.min(totalFee, Number(existing?.paid_amount) || 0);
    const pending = Math.max(0, totalFee - paid);
    const row = { ...common, total_fee: totalFee, paid_amount: paid, pending_amount: pending, status: pending === 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending' };
    const needsSave = !existing || Number(existing.total_fee) !== totalFee || Number(existing.traveller_id) !== Number(traveller.traveller_id);
    return { row, needsSave };
}

async function feeRosterInputs(connection) {
    const routeFees = await routeFeeMap(connection);
    const existingFees = await listRecords(connection, 'bus_fee');
    const feeByRoll = new Map(existingFees.map((fee) => [String(fee.rollno || fee.record_key).toLowerCase(), fee]));
    const travellers = (await travellerFeeRoster(connection)).filter((t) => String(t.rollno || '').trim());
    return { routeFees, feeByRoll, travellers };
}

/** The fee roster as it should be now. Read only (F19): records not saved yet have no id. */
async function feeRoster(connection) {
    const { routeFees, feeByRoll, travellers } = await feeRosterInputs(connection);
    return travellers.map((traveller) => {
        const existing = feeByRoll.get(String(traveller.rollno).trim().toLowerCase());
        const { row } = feeRowFor(traveller, existing, routeFees);
        return existing ? { ...row, id: existing.id, record_key: existing.record_key } : row;
    });
}

/**
 * Save the fee records that are missing or out of date. Each one is locked and worked out
 * again from the locked copy, so a payment recorded at the same moment is not overwritten.
 */
async function syncFeeRoster(connection) {
    const { routeFees, feeByRoll, travellers } = await feeRosterInputs(connection);
    const stale = travellers.filter((t) => feeRowFor(t, feeByRoll.get(String(t.rollno).trim().toLowerCase()), routeFees).needsSave);
    if (!stale.length) return 0;
    let saved = 0;
    await withTransaction(connection, async (tx) => {
        for (const traveller of stale) {
            const key = String(traveller.rollno).trim();
            const [rows] = await tx.promise().query(
                'SELECT id, record_key, payload FROM app_records WHERE record_type = ? AND record_key = ? LIMIT 1 FOR UPDATE', ['bus_fee', key]
            );
            const current = rows.length ? { ...parsePayload(rows[0]), id: Number(rows[0].id), record_key: rows[0].record_key } : null;
            const { row, needsSave } = feeRowFor(traveller, current, routeFees);
            if (!needsSave) continue;
            await saveRecord(tx, 'bus_fee', key, row);
            saved += 1;
        }
    });
    return saved;
}

async function saveRouteFee(connection, routeid, feeAmount) {
    const fee = Number(feeAmount);
    if (!Number.isFinite(fee) || fee <= 0) throw new Refused(400, 'Enter a route fee greater than zero');
    const [[route]] = await connection.promise().query('SELECT routeid, routename, city FROM route WHERE routeid = ? LIMIT 1', [routeid]);
    if (!route) throw new Refused(400, 'Route was not found');
    await saveRecord(connection, 'bus_route_fee', routeid, {
        routeid, routename: route.routename, city: route.city, fee_amount: fee
    });
}

function buildSeats(capacity) {
    const seats = [];
    const columns = ['A', 'B', 'C', 'D'];
    const frontSeatCount = Math.max(0, capacity - 5);
    const lastRow = Math.ceil(frontSeatCount / columns.length);
    for (let index = 0; index < frontSeatCount; index += 1) {
        const column = columns[index % columns.length];
        const row = Math.floor(index / columns.length) + 1;
        seats.push({
            seat_no: `${row}${column}`, row, column,
            position: column === 'A' || column === 'D' ? 'Window' : 'Aisle',
            side: column === 'A' || column === 'B' ? 'Left' : 'Right',
            is_rear_bench: false, is_occupied: false
        });
    }
    ['R1', 'R2', 'R3', 'R4', 'R5'].forEach((seat_no, index) => seats.push({
        seat_no, row: lastRow + 1, column: `Rear-${index + 1}`,
        position: index === 0 || index === 4 ? 'Window' : 'Middle',
        side: 'Center Back', is_rear_bench: true, is_occupied: false
    }));
    return seats;
}

const newSeating = (vehicle) => {
    const capacity = Number(vehicle.seatcapacity) || 40;
    return {
        vehicleid: String(vehicle.vehicleid), registrationno: vehicle.registrationno,
        vehicletype: vehicle.vehicletype, capacity, routeid: vehicle.routeid,
        routename: vehicle.routename || `Route ${vehicle.routeid || ''}`,
        seats: buildSeats(capacity)
    };
};

async function seatingFor(connection, vehicle) {
    const seating = await getRecord(connection, 'bus_seating', vehicle.vehicleid);
    return seating ? grownSeating(seating, vehicle) : newSeating(vehicle);
}

// Traveller columns the seat screen uses (finding F21: not SELECT *).
const SEAT_TRAVELLER_COLUMNS = 'id, name, rollno, role, branch, year, stage_name, point, phoneno, routeid';

/**
 * Inside a transaction: the bus's seat plan, locked until commit (finding F21), so two admins
 * changing seats at the same moment cannot overwrite each other. Returns { id, seating }.
 */
async function lockedSeating(tx, vehicle) {
    const key = String(vehicle.vehicleid);
    try {
        // Make sure the plan exists, so there is a row to lock (the unique key stops a double).
        await tx.promise().query('INSERT INTO app_records (record_type, record_key, payload) VALUES (?, ?, ?)', ['bus_seating', key, JSON.stringify(newSeating(vehicle))]);
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
    }
    const [rows] = await tx.promise().query('SELECT id, record_key, payload FROM app_records WHERE record_type = ? AND record_key = ? LIMIT 1 FOR UPDATE', ['bus_seating', key]);
    const { id: _id, record_key: _key, ...payload } = parsePayload(rows[0]);
    return { id: Number(rows[0].id), seating: grownSeating(payload, vehicle) };
}

function grownSeating(seating, vehicle) {
    const capacity = Number(vehicle.seatcapacity) || 40;
    if (Array.isArray(seating.seats) && seating.seats.length < capacity) {
        const oldSeats = new Map(seating.seats.map((seat) => [seat.seat_no, seat]));
        seating.seats = buildSeats(capacity).map((seat) => ({ ...seat, ...(oldSeats.get(seat.seat_no) || {}) }));
        seating.capacity = capacity;
    }
    return seating;
}

function putPassengerInSeat(seat, passenger) {
    Object.assign(seat, {
        is_occupied: true, traveller_id: passenger.id, passenger_name: passenger.name,
        rollno: passenger.rollno, role: passenger.role, branch: passenger.branch,
        year: passenger.year, stage_name: passenger.stage_name || passenger.point || 'Campus Gate',
        phoneno: passenger.phoneno, allocated_at: new Date().toISOString().slice(0, 19).replace('T', ' ')
    });
}
function clearSeat(seat) {
    for (const key of ['traveller_id', 'passenger_name', 'rollno', 'role', 'branch', 'year', 'stage_name', 'phoneno', 'allocated_at']) delete seat[key];
    seat.is_occupied = false;
}

// Bus fee records
router.get('/api/bus-route-fees', async (req, res) => {
    try {
        const connection = connectionOf(req);
        const [routes] = await connection.promise().query('SELECT routeid, routename, city FROM route ORDER BY city, routename');
        const fees = await routeFeeMap(connection);
        res.json({ success: true, routes: routes.map((route) => ({ ...route, fee_amount: fees.get(String(route.routeid)) || 0 })) });
    } catch (error) { fail(res, error); }
});

router.put('/api/bus-route-fees/:routeid', async (req, res) => {
    try {
        const connection = connectionOf(req);
        await saveRouteFee(connection, req.params.routeid, req.body?.fee_amount);
        await syncFeeRoster(connection);
        const roster = await feeRoster(connection);
        res.json({ success: true, message: 'Route bus fee saved.', count: roster.filter((fee) => String(fee.routeid) === String(req.params.routeid)).length });
    } catch (error) {
        // F36: only the messages written above for the person; a database error gets fail()'s fixed text.
        if (error instanceof Refused) return res.status(error.status).json({ success: false, message: error.message });
        return fail(res, error);
    }
});

// Bring the saved fee records up to date (the fee page calls this before reading the list).
router.post('/api/bus-fees/refresh-roster', async (req, res) => {
    try {
        const saved = await syncFeeRoster(connectionOf(req));
        res.json({ success: true, saved });
    } catch (error) { fail(res, error); }
});

router.get('/api/bus-fees', async (req, res) => {
    try {
        const connection = connectionOf(req);
        const fees = await feeRoster(connection); // read only (F19)
        const { routeid, status, year, branch, search } = req.query;
        const term = normalize(search);
        const filtered = fees.filter(f =>
            (!routeid || String(f.routeid) === String(routeid)) &&
            (!status || status === 'All' || normalize(f.status) === normalize(status)) &&
            (!year || year === 'All' || normalizeYear(f.year) === normalizeYear(year)) &&
            (!branch || branch === 'All' || f.branch === branch) &&
            (!term || [f.student_name, f.rollno, f.receipt_no, f.stage_name].some(value => normalize(value).includes(term)))
        );
        const totalFeesAssessed = fees.reduce((sum, f) => sum + Number(f.total_fee || 0), 0);
        const totalPaid = fees.reduce((sum, f) => sum + Number(f.paid_amount || 0), 0);
        const totalPending = fees.reduce((sum, f) => sum + Number(f.pending_amount || 0), 0);
        res.json({
            success: true, count: filtered.length,
            summary: {
                totalFeesAssessed, totalPaid, totalPending,
                collectionRate: totalFeesAssessed ? Math.round(totalPaid / totalFeesAssessed * 100) : 0,
                defaultersCount: fees.filter(f => Number(f.pending_amount) > 0).length,
                criticalOverdueCount: fees.filter(f => f.status === 'Overdue').length
            },
            fees: filtered
        });
    } catch (error) { fail(res, error); }
});

const normalizeYear = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

// Fee payments go through a ledger (finding F17/F18, owner decision Q3: payments are recorded
// in this app by an admin). Every payment:
//  - is a whole number of rupees, more than 0 and not more than the pending balance;
//  - has a request ID, so a double submit, retry or resent upload is recorded once;
//  - locks the student's fee record (SELECT ... FOR UPDATE) for the whole transaction, so two
//    payments at the same moment are both counted and cannot together exceed the balance;
//  - is kept as its own 'bus_fee_payment' record (never overwritten) with who recorded it.
const PAYMENT_MODES = ['UPI / GPay', 'Net Banking', 'Cash', 'Demand Draft', 'Credit / Debit Card'];
const IMPORT_MODE = 'Imported paid list';
const MAX_PAYMENT = 10000000; // rupees; far above any bus fee, stops typing mistakes
const MAX_UPLOAD_ROWS = 5000;
const REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/;

class Refused extends Error {
    constructor(status, message, errors) { super(message); this.status = status; this.errors = errors; }
}

const parsePayload = (row) => (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload);

/** Inside a transaction: lock the fee record and add one ledger payment. */
async function recordPayment(tx, { feeId, amount, mode, notes = null, requestId, recordedBy, source,
    externalReceiptNo = null, paymentDate = null, notify }) {
    const db = tx.promise();
    const [feeRows] = await db.query(
        'SELECT id, record_key, payload FROM app_records WHERE id = ? AND record_type = ? LIMIT 1 FOR UPDATE',
        [Number(feeId), 'bus_fee']
    );
    if (!feeRows.length) throw new Refused(404, 'Fee record not found');
    const fee = parsePayload(feeRows[0]);

    // Same request again: answer with the payment already recorded.
    const [previous] = await db.query(
        'SELECT id, record_key, payload FROM app_records WHERE record_type = ? AND record_key = ? LIMIT 1',
        ['bus_fee_payment', String(requestId)]
    );
    if (previous.length) {
        const earlier = parsePayload(previous[0]);
        if (Number(earlier.fee_id) !== Number(feeId)) throw new Refused(409, 'This payment request was already used for another student.');
        return { duplicate: true, receipt: earlier.receipt_no, fee };
    }

    const totalFee = Number(fee.total_fee || 0);
    const paidBefore = Number(fee.paid_amount || 0);
    const balanceBefore = Math.max(0, totalFee - paidBefore);
    if (amount > balanceBefore) throw new Refused(400, `The amount is more than the pending balance (${balanceBefore}).`);
    const balanceAfter = balanceBefore - amount;
    const recordedAt = new Date().toISOString();
    const entry = {
        fee_id: Number(feeId), rollno: fee.rollno || feeRows[0].record_key, amount, payment_mode: mode, notes,
        source, external_receipt_no: externalReceiptNo, payment_date: paymentDate || recordedAt.slice(0, 10),
        recorded_by: String(recordedBy), recorded_at: recordedAt, balance_before: balanceBefore, balance_after: balanceAfter
    };
    const [inserted] = await db.query(
        'INSERT INTO app_records (record_type, record_key, payload) VALUES (?, ?, ?)',
        ['bus_fee_payment', String(requestId), JSON.stringify(entry)]
    );
    const receipt = `REC-${recordedAt.slice(0, 4)}-${String(inserted.insertId).padStart(6, '0')}`;
    await updateRecord(tx, 'bus_fee_payment', inserted.insertId, { ...entry, receipt_no: receipt });

    const updated = {
        ...fee, paid_amount: paidBefore + amount, pending_amount: balanceAfter,
        status: balanceAfter === 0 ? 'Paid' : 'Partial', payment_mode: mode,
        receipt_no: receipt, last_payment_date: entry.payment_date, last_payment_notes: notes
    };
    await updateRecord(tx, 'bus_fee', Number(feeId), updated);
    if (notify) {
        await saveNotification(tx, {
            recipient: `${fee.student_name || fee.rollno} (${fee.phoneno || 'no phone'})`, channel: 'Payment receipt',
            subject: `Payment receipt ${receipt}`,
            message: `Payment of ${amount} recorded. Remaining balance: ${balanceAfter}. Receipt: ${receipt}.`,
            status: 'Queued', sent_at: recordedAt
        });
    }
    return { duplicate: false, receipt, fee: updated };
}

const refusedOrFail = (res, error) => {
    if (error instanceof Refused) {
        return res.status(error.status).json({ success: false, message: error.message, ...(error.errors ? { errors: error.errors } : {}) });
    }
    // Two identical requests at the very same moment: the second hits the unique key.
    if (error && error.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, message: 'This payment is already being recorded. Please refresh.' });
    return fail(res, error);
};

// Record one fee payment (admin only, see accessPolicy.js).
router.post('/api/bus-fees/pay', async (req, res) => {
    const { id, amount, payment_mode, notes, request_id } = req.body || {};
    const payAmount = Number(amount);
    const mode = payment_mode === undefined || payment_mode === null || payment_mode === '' ? 'Cash' : String(payment_mode);
    if (!/^\d+$/.test(String(id ?? ''))) return res.status(400).json({ success: false, message: 'Fee record ID is required' });
    if (!Number.isInteger(payAmount) || payAmount <= 0 || payAmount > MAX_PAYMENT) {
        return res.status(400).json({ success: false, message: 'Payment amount must be a whole number of rupees greater than zero' });
    }
    if (!PAYMENT_MODES.includes(mode)) return res.status(400).json({ success: false, message: 'Unknown payment mode' });
    if (!REQUEST_ID.test(String(request_id ?? ''))) {
        return res.status(400).json({ success: false, message: 'Please reload the page and try again (missing payment request ID).' });
    }
    try {
        const result = await withTransaction(connectionOf(req), (tx) => recordPayment(tx, {
            feeId: Number(id), amount: payAmount, mode, notes: notes === undefined || notes === null ? null : String(notes).slice(0, 500),
            requestId: String(request_id), recordedBy: req.user.sub, source: 'counter', notify: true
        }));
        res.json({
            success: true,
            message: result.duplicate ? 'This payment was already recorded.' : 'Payment recorded successfully.',
            duplicate: result.duplicate, receipt_no: result.receipt, fee: result.fee
        });
    } catch (error) { refusedOrFail(res, error); }
});

// --- Paid-list upload and bulk import (finding F18, owner decisions 2026-12-29) -------------------
// Each row gives a student's paid-to-date amount. Only students in the file change: each gets a
// ledger payment for the increase (never a decrease); the total fee always comes from the route fee
// setting. Every row is checked first; if any row has a problem the whole file is refused with the
// list of problems and nothing is saved. A resent upload (same request ID) is not counted twice.

const excelSerialToDate = (n) => new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
function parsePaymentDate(value) {
    if (value === undefined || value === null || String(value).trim() === '') return { ok: true, date: null };
    const text = String(value).trim();
    let m;
    if (/^\d{1,6}$/.test(text) && Number(text) > 0 && Number(text) < 100000) return { ok: true, date: excelSerialToDate(Number(text)) };
    let iso = null;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text))) iso = `${m[1]}-${m[2]}-${m[3]}`;
    else if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text))) iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!iso) return { ok: false };
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? { ok: false } : { ok: true, date: iso };
}

/** Check the rows' own values. Returns { rows, errors }. */
function checkUploadRows(records, source) {
    const rows = [];
    const errors = [];
    records.forEach((input, index) => {
        const row = index + 1;
        const rollno = String(input?.rollno ?? '').trim();
        const problem = (text) => errors.push({ row, rollno, problem: text });
        if (!rollno || rollno.length > 50) return problem('Roll number is missing or too long.');
        const status = normalize(input.status);
        if (source === 'paid-list' && status && !['paid', 'partial'].includes(status)) return problem('Payment status must be Paid or Partial.');
        const amountText = input.paid_amount === undefined || input.paid_amount === null ? '' : String(input.paid_amount).trim();
        let target = null; // null: the full fee (paid list) or no change (bulk import)
        if (amountText) {
            const n = Number(amountText);
            if (!Number.isInteger(n) || n < 0 || n > MAX_PAYMENT) return problem('Paid amount must be a whole number of rupees.');
            target = n;
        } else if (source === 'paid-list' && status === 'partial') {
            return problem('Paid amount is required for a partial payment.');
        }
        const modeText = String(input.payment_mode ?? '').trim();
        let mode = IMPORT_MODE;
        if (modeText) {
            mode = PAYMENT_MODES.find((m) => m.toLowerCase() === modeText.toLowerCase());
            if (!mode) return problem(`Unknown payment mode "${modeText.slice(0, 40)}".`);
        }
        const date = parsePaymentDate(input.last_payment_date);
        if (!date.ok) return problem('Payment date is not a valid date.');
        const receipt = String(input.receipt_no ?? '').trim().slice(0, 50) || null;
        rows.push({ row, rollno, target, fullFee: source === 'paid-list' && target === null, mode, receipt, paymentDate: date.date });
    });
    return { rows, errors };
}

async function applyPaidList(req, res, source) {
    const { records, request_id } = req.body || {};
    if (!REQUEST_ID.test(String(request_id ?? ''))) {
        return res.status(400).json({ success: false, message: 'Please reload the page and try again (missing upload request ID).' });
    }
    if (!Array.isArray(records) || !records.length) return res.status(400).json({ success: false, message: 'No rows were found in the file.' });
    if (records.length > MAX_UPLOAD_ROWS) return res.status(400).json({ success: false, message: `The file has more than ${MAX_UPLOAD_ROWS} rows.` });

    const connection = connectionOf(req);
    try {
        // 1. Check every row without saving anything.
        const { rows, errors } = checkUploadRows(records, source);
        const routeFees = await routeFeeMap(connection);
        const travellers = new Map((await travellerFeeRoster(connection)).map((t) => [String(t.rollno || '').trim().toLowerCase(), t]));
        const seen = new Set();
        for (const r of rows) {
            const key = r.rollno.toLowerCase();
            const problem = (text) => errors.push({ row: r.row, rollno: r.rollno, problem: text });
            const traveller = travellers.get(key);
            if (!traveller) { problem('Not a student bus traveller.'); continue; }
            const routeFee = routeFees.get(String(traveller.routeid));
            if (!routeFee) { problem('No bus fee is set for this student\'s route.'); continue; }
            if (r.target !== null && r.target > routeFee) { problem(`Paid amount (${r.target}) is more than the bus fee (${routeFee}).`); continue; }
            if (seen.has(key)) { problem('This roll number appears more than once in the file.'); continue; }
            seen.add(key);
        }
        if (errors.length) {
            errors.sort((a, b) => a.row - b.row);
            return res.status(400).json({ success: false, message: `The file has ${errors.length} problem(s); nothing was saved.`, errors });
        }

        // 2. Make sure every listed student has a fee record (same as opening the fee page).
        await syncFeeRoster(connection);

        // 3. Apply all rows in one transaction.
        const outcome = await withTransaction(connection, async (tx) => {
            let recorded = 0;
            let unchanged = 0;
            for (const r of rows) {
                const [feeRows] = await tx.promise().query(
                    'SELECT id, record_key, payload FROM app_records WHERE record_type = ? AND record_key = ? LIMIT 1 FOR UPDATE',
                    ['bus_fee', r.rollno]
                );
                if (!feeRows.length) throw new Refused(409, 'The fee records changed while saving; nothing was saved. Please try again.');
                const fee = parsePayload(feeRows[0]);
                const total = Number(fee.total_fee || 0);
                const target = r.fullFee ? total : r.target;
                const paid = Number(fee.paid_amount || 0);
                if (target === null || target <= paid) { unchanged++; continue; }
                if (target > total) throw new Refused(409, 'The fee records changed while saving; nothing was saved. Please try again.');
                const rowKey = `list-${crypto.createHash('sha256').update(`${request_id}|${r.rollno.toLowerCase()}`).digest('hex').slice(0, 40)}`;
                const result = await recordPayment(tx, {
                    feeId: feeRows[0].id, amount: target - paid, mode: r.mode, requestId: rowKey, recordedBy: req.user.sub,
                    source, externalReceiptNo: r.receipt, paymentDate: r.paymentDate, notify: false
                });
                if (result.duplicate) unchanged++; else recorded++;
            }
            return { recorded, unchanged };
        });
        res.json({
            success: true,
            message: `File saved: ${outcome.recorded} payment(s) recorded, ${outcome.unchanged} student(s) unchanged. Students not in the file were not changed.`,
            paymentsRecorded: outcome.recorded, unchanged: outcome.unchanged
        });
    } catch (error) { refusedOrFail(res, error); }
}

router.post('/api/bus-fees/reconcile-paid-list', (req, res) => applyPaidList(req, res, 'paid-list'));
router.post('/api/bus-fees/bulk-import', (req, res) => applyPaidList(req, res, 'bulk-import'));

router.post('/api/bus-fees/send-reminder', async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : (req.body?.id ? [Number(req.body.id)] : []);
    if (!ids.length) return res.status(400).json({ success: false, message: 'No student fee IDs provided' });
    try {
        const connection = connectionOf(req);
        const fees = await listRecords(connection, 'bus_fee');
        const byId = new Map(fees.map(f => [Number(f.id), f]));
        let dispatchedCount = 0;
        for (const id of ids) {
            const fee = byId.get(id);
            if (!fee || Number(fee.pending_amount) <= 0) continue;
            await saveNotification(connection, {
                recipient: `${fee.student_name || fee.rollno} (${fee.phoneno || 'no phone'})`, channel: 'Fee reminder',
                subject: `Transport fee due: ${fee.pending_amount}`,
                message: req.body.custom_message || `Your bus transport fee balance of ${fee.pending_amount} is pending. Due date: ${fee.due_date || 'not specified'}.`,
                status: 'Queued', sent_at: new Date().toISOString()
            });
            dispatchedCount++;
        }
        res.json({ success: true, message: `Reminder records saved for ${dispatchedCount} student(s).`, dispatchedCount });
    } catch (error) { fail(res, error); }
});

// Seat plans are stored per vehicle in MySQL; passenger and vehicle details are read from relational tables.
router.get('/api/bus-seating/:vehicleid', async (req, res) => {
    try {
        const connection = connectionOf(req);
        const vehicle = await vehicleDetails(connection, req.params.vehicleid);
        if (!vehicle) return res.status(404).json({ success: false, message: 'Vehicle not found' });
        const seating = await seatingFor(connection, vehicle);
        const [travellers] = await connection.promise().query(`SELECT ${SEAT_TRAVELLER_COLUMNS} FROM traveller WHERE routeid = ? ORDER BY name`, [vehicle.routeid]);
        const occupied = new Set(seating.seats.filter(s => s.is_occupied).map(s => Number(s.traveller_id)));
        const unassignedPassengers = travellers.filter(t => !occupied.has(Number(t.id)));
        const occupiedCount = seating.seats.filter(s => s.is_occupied).length;
        const totalSeats = seating.seats.length;

        // Seats whose student is away (Internship / Placement) with "Pause seat" are shown as
        // temporarily free for those dates. Nothing is written to the seat plan, so the seat
        // is automatically back with its owner once the To date has passed.
        const seatDate = internshipStore.isValidDateString(req.query.date)
            ? internshipStore.toDateString(req.query.date)
            : internshipStore.todayString();
        let pausedByRoll = new Map();
        try {
            const active = await internshipStore.activeByRollno(connection, seatDate);
            pausedByRoll = new Map([...active].filter(([, entry]) => entry.seat_action === 'pause'));
        } catch (error) {
            console.error('Could not load internship entries for seating:', error.message);
        }
        seating.seats = seating.seats.map((seat) => {
            const entry = seat.is_occupied && seat.rollno ? pausedByRoll.get(internshipStore.normRoll(seat.rollno)) : null;
            if (!entry) return { ...seat, temporarily_free: false };
            return {
                ...seat,
                temporarily_free: true,
                free_from: entry.from_date,
                free_until: entry.to_date,
                free_reason: `${internshipStore.dutyLabel(entry)} – ${entry.company}`
            };
        });
        const temporarilyFreeCount = seating.seats.filter((s) => s.temporarily_free).length;

        res.json({
            success: true,
            vehicle: {
                vehicleid: vehicle.vehicleid, registrationno: vehicle.registrationno, vehicletype: vehicle.vehicletype,
                seatcapacity: seating.capacity, routeid: vehicle.routeid, routename: vehicle.routename || `Route ${vehicle.routeid || ''}`,
                city: vehicle.city || 'Campus Depot', driver_name: vehicle.driver_name || 'Assigned Driver',
                driver_phone: vehicle.driver_phone || 'N/A'
            },
            seat_date: seatDate,
            metrics: {
                totalSeats, occupiedCount, availableCount: totalSeats - occupiedCount,
                temporarilyFreeCount,
                occupancyRate: totalSeats ? Math.round(occupiedCount / totalSeats * 100) : 0
            },
            seats: seating.seats, unassignedPassengers
        });
    } catch (error) { fail(res, error); }
});

router.post('/api/bus-seating/allocate', async (req, res) => {
    const { vehicleid, seat_no, traveller_id } = req.body || {};
    try {
        const connection = connectionOf(req);
        const vehicle = await vehicleDetails(connection, vehicleid);
        if (!vehicle) return res.status(404).json({ success: false, message: 'Vehicle not found' });
        const [rows] = await connection.promise().query(`SELECT ${SEAT_TRAVELLER_COLUMNS} FROM traveller WHERE id = ? LIMIT 1`, [traveller_id]);
        const passenger = rows[0];
        if (!passenger) return res.status(404).json({ success: false, message: 'Passenger not found' });
        if (String(passenger.routeid) !== String(vehicle.routeid)) return res.status(400).json({ success: false, message: 'Passenger is not assigned to this vehicle route' });
        const result = await withTransaction(connection, async (tx) => {
            const { id, seating } = await lockedSeating(tx, vehicle);
            const seat = seating.seats.find(item => item.seat_no === seat_no);
            if (!seat) throw new Refused(404, `Seat ${seat_no} not found`);
            if (seat.is_occupied && Number(seat.traveller_id) !== Number(passenger.id)) throw new Refused(409, 'Seat is already occupied');
            seating.seats.forEach(item => { if (Number(item.traveller_id) === Number(passenger.id)) clearSeat(item); });
            putPassengerInSeat(seat, passenger);
            await updateRecord(tx, 'bus_seating', id, seating);
            return { seat, seating: { ...seating, id } };
        });
        res.json({ success: true, message: `Seat ${seat_no} allocated to ${passenger.name} (${passenger.rollno}).`, ...result });
    } catch (error) { refusedOrFail(res, error); }
});

router.post('/api/bus-seating/deallocate', async (req, res) => {
    const { vehicleid, seat_no } = req.body || {};
    try {
        const connection = connectionOf(req);
        const vehicle = await vehicleDetails(connection, vehicleid);
        if (!vehicle) return res.status(404).json({ success: false, message: 'Vehicle not found' });
        const { seat, previousPassenger } = await withTransaction(connection, async (tx) => {
            const { id, seating } = await lockedSeating(tx, vehicle);
            const found = seating.seats.find(item => item.seat_no === seat_no);
            if (!found) throw new Refused(404, `Seat ${seat_no} not found`);
            const previous = found.passenger_name || 'Passenger';
            clearSeat(found);
            await updateRecord(tx, 'bus_seating', id, seating);
            return { seat: found, previousPassenger: previous };
        });
        res.json({ success: true, message: `Seat ${seat_no} is now available (previously assigned to ${previousPassenger}).`, seat });
    } catch (error) { refusedOrFail(res, error); }
});

router.post('/api/bus-seating/auto-allocate', async (req, res) => {
    const { vehicleid } = req.body || {};
    try {
        const connection = connectionOf(req);
        const vehicle = await vehicleDetails(connection, vehicleid);
        if (!vehicle) return res.status(404).json({ success: false, message: 'Vehicle not found' });
        const [passengers] = await connection.promise().query(`SELECT ${SEAT_TRAVELLER_COLUMNS} FROM traveller WHERE routeid = ? ORDER BY name`, [vehicle.routeid]);
        const allocatedCount = await withTransaction(connection, async (tx) => {
            const { id, seating } = await lockedSeating(tx, vehicle);
            const assigned = new Set(seating.seats.filter(s => s.is_occupied).map(s => Number(s.traveller_id)));
            const available = seating.seats.filter(s => !s.is_occupied);
            let count = 0;
            for (const passenger of passengers) {
                if (assigned.has(Number(passenger.id)) || !available.length) continue;
                putPassengerInSeat(available.shift(), passenger);
                count++;
            }
            await updateRecord(tx, 'bus_seating', id, seating);
            return count;
        });
        res.json({ success: true, message: `Auto-allocated ${allocatedCount} passenger(s).`, allocatedCount });
    } catch (error) { refusedOrFail(res, error); }
});

// Bus washing schedule records
router.get('/api/bus-washing/today', async (req, res) => {
    try {
        const date = todayString();
        const schedules = (await listRecords(connectionOf(req), 'bus_washing')).filter(item => item.scheduled_date === date);
        res.json({ success: true, date, count: schedules.length, summary: {
            totalToday: schedules.length,
            completedToday: schedules.filter(w => w.status === 'Completed').length,
            inProgressToday: schedules.filter(w => w.status === 'In Progress').length,
            scheduledToday: schedules.filter(w => w.status === 'Scheduled').length
        }, buses: schedules });
    } catch (error) { fail(res, error); }
});

// Finding F19: what a bus's washing record should say now. change: 'create' (no record yet),
// 'update' (a completed wash rolls on to the next one, or the cycle is not set up), or null.
// Pure: saves nothing.
function washingItemFor(vehicle, existing, index) {
    if (!existing) {
        const scheduledDate = addDaysToDate(todayString(), index);
        return { change: 'create', key: `wash-cycle-${vehicle.vehicleid}`, item: {
            vehicleid: String(vehicle.vehicleid), registrationno: vehicle.registrationno,
            routeid: vehicle.routeid, routename: vehicle.routename || `Route ${vehicle.routeid || ''}`,
            wash_type: 'Basic Bus Wash', scheduled_date: scheduledDate,
            status: 'Scheduled', next_scheduled_date: scheduledDate,
            completed_at: null, last_completed_at: null,
            cycle_initialized: true,
            remarks: 'Recurring wash every 30 days'
        } };
    }
    const current = { ...existing, registrationno: vehicle.registrationno, routeid: vehicle.routeid, routename: vehicle.routename || `Route ${vehicle.routeid || ''}` };
    if (current.status === 'Completed') {
        const completedDate = String(current.completed_at || current.scheduled_date || todayString()).slice(0, 10);
        current.last_completed_at = current.completed_at || current.last_completed_at || null;
        current.scheduled_date = addDaysToDate(completedDate, 30);
        current.next_scheduled_date = current.scheduled_date;
        current.status = 'Scheduled';
        current.cycle_initialized = true;
        return { change: 'update', item: current };
    }
    if (!current.cycle_initialized) {
        current.scheduled_date = addDaysToDate(todayString(), index);
        current.next_scheduled_date = current.scheduled_date;
        current.status = 'Scheduled';
        current.cycle_initialized = true;
        return { change: 'update', item: current };
    }
    return { change: null, item: current };
}

async function washingInputs(connection) {
    const [vehicles] = await connection.promise().query(
        `SELECT v.vehicleid, v.registrationno, v.routeid, r.routename
         FROM vehicle v LEFT JOIN route r ON r.routeid = v.routeid
         ORDER BY v.vehicleid`
    );
    const records = await listRecords(connection, 'bus_washing');
    return vehicles.map((vehicle, index) => ({ vehicle, index, existing: records.find((item) => String(item.vehicleid) === String(vehicle.vehicleid)) }));
}

// Save the washing records that are missing or due to roll on; each changed record is locked
// and worked out again from the locked copy (the washing page calls this before reading).
router.post('/api/bus-washing/refresh', async (req, res) => {
    try {
        const connection = connectionOf(req);
        const due = (await washingInputs(connection)).filter((x) => washingItemFor(x.vehicle, x.existing, x.index).change);
        let saved = 0;
        if (due.length) {
            await withTransaction(connection, async (tx) => {
                for (const { vehicle, index, existing } of due) {
                    const [rows] = existing
                        ? await tx.promise().query('SELECT id, record_key, payload FROM app_records WHERE id = ? AND record_type = ? LIMIT 1 FOR UPDATE', [existing.id, 'bus_washing'])
                        : await tx.promise().query('SELECT id, record_key, payload FROM app_records WHERE record_type = ? AND record_key = ? LIMIT 1 FOR UPDATE', ['bus_washing', `wash-cycle-${vehicle.vehicleid}`]);
                    const current = rows.length ? { ...parsePayload(rows[0]), id: Number(rows[0].id), record_key: rows[0].record_key } : null;
                    const { change, key, item } = washingItemFor(vehicle, current, index);
                    if (change === 'create') await saveRecord(tx, 'bus_washing', key, item);
                    else if (change === 'update') await updateRecord(tx, 'bus_washing', current.id, item);
                    if (change) saved += 1;
                }
            });
        }
        res.json({ success: true, saved });
    } catch (error) { fail(res, error); }
});

router.get('/api/bus-washing', async (req, res) => {
    try {
        const connection = connectionOf(req);
        // Read only (F19): the list shows what each record should say now; POST
        // /api/bus-washing/refresh saves it.
        const list = (await washingInputs(connection)).map(({ vehicle, index, existing }) => washingItemFor(vehicle, existing, index).item);
        const date = todayString();
        const { status, vehicleid, today } = req.query;
        const filtered = list.filter(w =>
            (!(today === 'true' || today === true) || w.scheduled_date === date) &&
            (!status || status === 'All' || normalize(w.status) === normalize(status)) &&
            (!vehicleid || vehicleid === 'All' || String(w.vehicleid) === String(vehicleid))
        );
        const todayList = list.filter(w => w.scheduled_date === date);
        res.json({ success: true, count: filtered.length, todayDate: date, summary: {
            totalWashes: list.length, totalToday: todayList.length,
            totalTodayCompleted: todayList.filter(w => w.status === 'Completed').length,
            todayInProgress: todayList.filter(w => w.status === 'In Progress').length,
            todayScheduled: todayList.filter(w => w.status === 'Scheduled').length,
            inProgress: list.filter(w => w.status === 'In Progress').length,
            scheduledUpcoming: list.filter(w => w.status === 'Scheduled').length,
            totalCompleted: list.filter(w => w.status === 'Completed').length
        }, schedules: filtered });
    } catch (error) { fail(res, error); }
});

router.post('/api/bus-washing', async (req, res) => {
    const body = req.body || {};
    if (!body.vehicleid) return res.status(400).json({ success: false, message: 'Please provide vehicleid' });
    try {
        const connection = connectionOf(req);
        const vehicle = await vehicleDetails(connection, body.vehicleid);
        if (!vehicle) return res.status(404).json({ success: false, message: 'Vehicle not found' });
        const scheduledDate = body.scheduled_date || todayString();
        const nextDate = addDaysToDate(scheduledDate, 30);
        const key = `wash-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const record = await saveRecord(connection, 'bus_washing', key, {
            vehicleid: String(vehicle.vehicleid), registrationno: vehicle.registrationno,
            routeid: vehicle.routeid, routename: vehicle.routename || `Route ${vehicle.routeid || ''}`,
            wash_type: 'Basic Bus Wash', scheduled_date: scheduledDate,
            scheduled_time: body.scheduled_time || '10:00 AM',
            service_bay: body.service_bay || null, cleaner_incharge: body.cleaner_incharge || null,
            status: 'Scheduled', next_scheduled_date: nextDate,
            remarks: body.remarks || 'Recurring wash every 30 days', completed_at: null, last_completed_at: null, cycle_initialized: true
        });
        res.json({ success: true, message: `Bus ${vehicle.vehicleid} wash scheduled for ${scheduledDate}.`, record });
    } catch (error) { fail(res, error); }
});

// Fields an admin may change on a washing schedule (finding F20). Everything else in the
// stored record (bus, registration, completion history) is set by the server.
const WASH_FIELDS = {
    scheduled_date: date(), scheduled_time: text(20), wash_type: text(100), service_bay: text(100),
    cleaner_incharge: text(100), remarks: text(1000), status: oneOf(['Scheduled', 'In Progress', 'Completed'])
};

function washingChanges(body, record) {
    if (body.vehicleid !== undefined && body.vehicleid !== null && String(body.vehicleid) !== String(record.vehicleid)) {
        return { problem: 'The bus of a washing schedule cannot be changed. Delete this schedule and add one for the other bus.' };
    }
    return acceptFields(body, WASH_FIELDS);
}

router.put('/api/bus-washing/:id', async (req, res) => {
    try {
        const connection = connectionOf(req);
        const record = await recordById(connection, 'bus_washing', req.params.id);
        if (!record) return res.status(404).json({ success: false, message: 'Washing schedule record not found' });
        const body = req.body || {};
        const { changes, problem } = washingChanges(body, record);
        if (problem) return res.status(400).json({ success: false, message: problem });
        const early = changes.status === 'Completed' && record.scheduled_date > todayString();
        if (early && body.force !== true) {
            return res.status(400).json({ success: false, message: `This bus is not due for washing until ${record.scheduled_date}.` });
        }
        const { id: _id, record_key: _key, ...stored } = record;
        const updated = { ...stored, ...changes };
        if (changes.status === 'Completed') {
            // Who completed it, and whether it was before the due date (admin override, recorded).
            updated.completed_by = req.user.sub;
            updated.completed_early = early;
            updated.early_due_date = early ? record.scheduled_date : null;
            const completedDate = todayString();
            const nextDate = addDaysToDate(completedDate, 30);
            updated.last_completed_at = `${completedDate} ${new Date().toTimeString().slice(0, 8)}`;
            updated.completed_at = updated.last_completed_at;
            updated.last_washed_date = completedDate;
            updated.scheduled_date = nextDate;
            updated.next_scheduled_date = nextDate;
            updated.status = 'Scheduled';
            updated.cycle_initialized = true;
        }
        await updateRecord(connection, 'bus_washing', req.params.id, updated);
        res.json({ success: true, message: `Bus ${updated.vehicleid} washing schedule updated.`, record: { ...updated, id: record.id } });
    } catch (error) { fail(res, error); }
});

router.delete('/api/bus-washing/:id', async (req, res) => {
    try {
        const deleted = await deleteRecord(connectionOf(req), 'bus_washing', req.params.id);
        if (!deleted) return res.status(404).json({ success: false, message: 'Record not found' });
        res.json({ success: true, message: 'Washing schedule entry deleted successfully!' });
    } catch (error) { fail(res, error); }
});

module.exports = router;
