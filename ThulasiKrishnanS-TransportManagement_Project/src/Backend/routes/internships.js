const express = require('express');
const router = express.Router();
const { withTransaction } = require('../dbPool');
const { saveRecord, updateRecord, deleteRecord } = require('../dbRecords');
const store = require('../internshipStore');
const { requireRole } = require('../authToken');
const { singleUpload } = require('../uploads');

const adminOnly = requireRole('admin');

const MAX_LETTER_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_LETTER_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

// One letter, checked by its content, not the type the browser claims (uploads.js, finding F11).
const uploadLetter = singleUpload('letter', { label: 'Letter', types: ALLOWED_LETTER_TYPES, maxBytes: MAX_LETTER_BYTES });

const connectionOf = (req) => req.app.locals.connection;
const fail = (res, error) => {
    console.error('Internship database error:', error.message);
    return res.status(500).json({ success: false, message: 'Database request failed' });
};

// Multipart requests send the form as a JSON string in the "data" field
const parseBody = (req) => {
    if (req.body && typeof req.body.data === 'string') {
        try {
            return JSON.parse(req.body.data);
        } catch (_) {
            return null;
        }
    }
    return req.body || {};
};

const isStaffRow = (t) =>
    String(t.role || '').trim().toLowerCase() === 'staff' || String(t.stafftype || '').trim().length > 0;

/** Validate and clean the shared fields. Returns { errors, fields }. */
function validateFields(body) {
    const errors = {};
    const fields = {
        type: String(body.type || '').trim(),
        company: String(body.company || '').trim(),
        location_type: String(body.location_type || '').trim(),
        city: String(body.city || '').trim(),
        from_date: store.toDateString(body.from_date),
        to_date: store.toDateString(body.to_date),
        seat_action: String(body.seat_action || '').trim().toLowerCase(),
        remarks: String(body.remarks || '').trim()
    };

    if (!store.TYPES.includes(fields.type)) errors.type = 'Choose a type.';
    if (!fields.company) errors.company = 'Company / organiser name is required.';
    if (fields.company.length > 150) errors.company = 'Company name is too long.';
    if (!store.LOCATION_TYPES.includes(fields.location_type)) errors.location_type = 'Choose a location type.';
    if (fields.city.length > 100) errors.city = 'City is too long.';
    if (!store.isValidDateString(fields.from_date)) errors.from_date = 'Enter a valid From date.';
    if (!store.isValidDateString(fields.to_date)) errors.to_date = 'Enter a valid To date.';
    if (!errors.from_date && !errors.to_date && fields.to_date < fields.from_date) {
        errors.to_date = 'To date must be on or after the From date.';
    }
    if (!store.SEAT_ACTIONS.includes(fields.seat_action)) errors.seat_action = 'Choose Pause seat or Keep seat.';
    if (fields.remarks.length > 1000) errors.remarks = 'Remarks must be 1000 characters or fewer.';

    return { errors, fields };
}

/** Current traveller details (route & bus) for the given roll numbers. */
async function travellersByRollno(connection, rollnos) {
    const unique = [...new Set(rollnos.map((r) => String(r).trim()).filter(Boolean))];
    if (!unique.length) return new Map();
    const [rows] = await connection.promise().query(
        `SELECT t.id, t.rollno, t.name, t.role, t.stafftype, t.year, t.branch, t.routeid,
                r.routename, vehicle_map.busno
         FROM traveller t
         LEFT JOIN route r ON t.routeid = r.routeid
         LEFT JOIN (
             SELECT v.routeid, MIN(v.vehicleid) AS busno
             FROM vehicle v
             WHERE v.routeid IS NOT NULL AND v.routeid <> ''
             GROUP BY v.routeid
         ) AS vehicle_map ON t.routeid = vehicle_map.routeid
         WHERE t.rollno IN (?)`,
        [unique]
    );
    return new Map(rows.map((row) => [store.normRoll(row.rollno), row]));
}

/** Add derived fields (status, days) and the student's current route/bus. */
function decorate(entry, travellerMap, today) {
    const t = travellerMap.get(store.normRoll(entry.rollno)) || {};
    return {
        ...entry,
        name: t.name || entry.name,
        branch: t.branch || entry.branch || '',
        year: t.year || entry.year || '',
        routeid: t.routeid ?? entry.routeid ?? '',
        routename: t.routename || entry.routename || '',
        busno: t.busno ?? entry.busno ?? '',
        status: store.statusOn(entry, today),
        days: store.dayCount(entry.from_date, entry.to_date),
        duty_label: store.dutyLabel(entry)
    };
}

async function decorateAll(connection, entries, today) {
    const travellerMap = await travellersByRollno(connection, entries.map((e) => e.rollno));
    return entries.map((entry) => decorate(entry, travellerMap, today));
}

/** Entries for the same student whose date range overlaps `range` (optionally ignoring one id). */
function findOverlaps(allEntries, rollno, range, ignoreId) {
    return allEntries.filter(
        (entry) =>
            store.normRoll(entry.rollno) === store.normRoll(rollno) &&
            Number(entry.id) !== Number(ignoreId) &&
            store.rangesOverlap(entry, range)
    );
}

const overlapMessage = (conflicts) =>
    conflicts
        .map((c) => `${c.name || c.rollno} (${c.rollno}) already has ${c.type} at ${c.company} from ${c.from_date} to ${c.to_date}`)
        .join('; ');

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

// All entries, newest first, with status derived from today's date
router.get('/api/internships', adminOnly, async (req, res) => {
    try {
        const connection = connectionOf(req);
        const today = store.todayString();
        const entries = await store.listInternships(connection);
        const decorated = await decorateAll(connection, entries, today);
        decorated.sort((a, b) => (b.from_date || '').localeCompare(a.from_date || '') || b.id - a.id);
        res.json({ success: true, today, entries: decorated });
    } catch (error) { fail(res, error); }
});

// Students away on a given date (default today) — used by Traveller Management badges
router.get('/api/internships/active', async (req, res) => {
    try {
        const connection = connectionOf(req);
        const date = store.isValidDateString(req.query.date) ? store.toDateString(req.query.date) : store.todayString();
        const entries = (await store.listInternships(connection)).filter((e) => store.isActiveOn(e, date));
        res.json({ success: true, date, entries: await decorateAll(connection, entries, date) });
    } catch (error) { fail(res, error); }
});

// Students of one route who are On Duty on a date — used by the driver attendance page
router.get('/api/internships/on-duty', async (req, res) => {
    const { routeid } = req.query;
    if (!routeid) return res.status(400).json({ success: false, message: 'routeid is required' });
    try {
        const connection = connectionOf(req);
        const date = store.isValidDateString(req.query.date) ? store.toDateString(req.query.date) : store.todayString();
        const entries = (await store.listInternships(connection)).filter((e) => store.isActiveOn(e, date));
        const decorated = await decorateAll(connection, entries, date);
        res.json({
            success: true,
            date,
            entries: decorated.filter((e) => String(e.routeid) === String(routeid))
        });
    } catch (error) { fail(res, error); }
});

// Create one entry per selected student (a placement drive can include many students)
router.post('/api/internships', adminOnly, uploadLetter, async (req, res) => {
    const body = parseBody(req);
    if (!body) return res.status(400).json({ success: false, message: 'Invalid form data.' });

    const rollnos = [...new Set((Array.isArray(body.rollnos) ? body.rollnos : [body.rollno]).map((r) => String(r || '').trim()).filter(Boolean))];
    const { errors, fields } = validateFields(body);
    if (!rollnos.length) errors.rollnos = 'Select at least one student.';
    if (Object.keys(errors).length) {
        return res.status(400).json({ success: false, message: Object.values(errors)[0], errors });
    }

    try {
        const connection = connectionOf(req);
        const travellerMap = await travellersByRollno(connection, rollnos);

        const missing = rollnos.filter((r) => !travellerMap.has(store.normRoll(r)));
        if (missing.length) {
            return res.status(404).json({ success: false, message: `Student not found: ${missing.join(', ')}` });
        }
        const staff = rollnos.filter((r) => isStaffRow(travellerMap.get(store.normRoll(r))));
        if (staff.length) {
            return res.status(400).json({ success: false, message: `Only students can be added. Staff selected: ${staff.join(', ')}` });
        }

        const allEntries = await store.listInternships(connection);
        const conflicts = rollnos.flatMap((r) => findOverlaps(allEntries, r, fields));
        if (conflicts.length) {
            return res.status(409).json({ success: false, message: `Overlapping entry: ${overlapMessage(conflicts)}.`, conflicts });
        }

        // F34: the letter and its entries are saved together or not at all. The letter table is
        // made first, outside the transaction (MySQL commits an open transaction on CREATE TABLE).
        if (req.file) await store.ensureLetterTable(connection);
        const now = new Date().toISOString();
        const groupId = rollnos.length > 1 ? `group-${Date.now()}` : null;

        const created = await withTransaction(connection, async (tx) => {
        const letter = req.file ? await store.saveLetter(tx, req.file) : {};
        const saved = [];
        for (const rollno of rollnos) {
            const t = travellerMap.get(store.normRoll(rollno));
            const key = `intern-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            saved.push(await saveRecord(tx, store.RECORD_TYPE, key, {
                rollno: t.rollno,
                traveller_id: t.id,
                name: t.name,
                branch: t.branch || '',
                year: t.year || '',
                ...fields,
                ...letter,
                group_id: groupId,
                created_at: now,
                updated_at: now
            }));
        }
        return saved;
        });

        const decorated = await decorateAll(connection, created, store.todayString());
        res.json({
            success: true,
            message: created.length === 1
                ? `${created[0].name} added for ${fields.type} at ${fields.company}.`
                : `${created.length} students added for ${fields.type} at ${fields.company}.`,
            entries: decorated
        });
    } catch (error) { fail(res, error); }
});

// Edit one entry (the student itself cannot be changed)
router.put('/api/internships/:id', adminOnly, uploadLetter, async (req, res) => {
    const body = parseBody(req);
    if (!body) return res.status(400).json({ success: false, message: 'Invalid form data.' });

    const { errors, fields } = validateFields(body);
    if (Object.keys(errors).length) {
        return res.status(400).json({ success: false, message: Object.values(errors)[0], errors });
    }

    try {
        const connection = connectionOf(req);
        const existing = await store.internshipById(connection, req.params.id);
        if (!existing) return res.status(404).json({ success: false, message: 'Entry not found.' });

        const allEntries = await store.listInternships(connection);
        const conflicts = findOverlaps(allEntries, existing.rollno, fields, existing.id);
        if (conflicts.length) {
            return res.status(409).json({ success: false, message: `Overlapping entry: ${overlapMessage(conflicts)}.`, conflicts });
        }

        const oldLetterId = existing.letter_id || null;
        let letter = {
            letter_id: existing.letter_id || null,
            letter_name: existing.letter_name || null,
            letter_mime: existing.letter_mime || null,
            letter_size: existing.letter_size || null
        };
        if (req.file || oldLetterId) await store.ensureLetterTable(connection); // outside the transaction (F34)
        const { id, record_key, status, days, duty_label, ...stored } = existing;
        let updated;
        await withTransaction(connection, async (tx) => {
            if (req.file) {
                letter = await store.saveLetter(tx, req.file);
            } else if (body.remove_letter) {
                letter = { letter_id: null, letter_name: null, letter_mime: null, letter_size: null };
            }
            updated = { ...stored, ...fields, ...letter, updated_at: new Date().toISOString() };
            await updateRecord(tx, store.RECORD_TYPE, existing.id, updated);
            if (oldLetterId && Number(oldLetterId) !== Number(letter.letter_id)) {
                await store.deleteLetterIfUnused(tx, oldLetterId);
            }
        });

        const [decorated] = await decorateAll(connection, [{ ...updated, id: existing.id, record_key }], store.todayString());
        res.json({ success: true, message: `${decorated.name}'s entry updated.`, entry: decorated });
    } catch (error) { fail(res, error); }
});

router.delete('/api/internships/:id', adminOnly, async (req, res) => {
    try {
        const connection = connectionOf(req);
        const existing = await store.internshipById(connection, req.params.id);
        if (!existing) return res.status(404).json({ success: false, message: 'Entry not found.' });
        await deleteRecord(connection, store.RECORD_TYPE, existing.id);
        await store.deleteLetterIfUnused(connection, existing.letter_id);
        res.json({ success: true, message: `Entry for ${existing.name || existing.rollno} deleted.` });
    } catch (error) { fail(res, error); }
});

// Stream the uploaded approval / offer letter (shown inline in the side drawer)
router.get('/api/internships/:id/letter', adminOnly, async (req, res) => {
    try {
        const connection = connectionOf(req);
        const entry = await store.internshipById(connection, req.params.id);
        if (!entry || !entry.letter_id) return res.status(404).json({ success: false, message: 'No letter uploaded.' });
        const letter = await store.getLetter(connection, entry.letter_id);
        if (!letter) return res.status(404).json({ success: false, message: 'Letter file not found.' });
        const safeName = String(letter.file_name).replace(/["\r\n]/g, '');
        res.setHeader('Content-Type', letter.mime_type);
        res.setHeader('Content-Length', letter.data.length);
        res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(letter.data);
    } catch (error) { fail(res, error); }
});

module.exports = router;
