const express = require('express');
const router = express.Router();
const {
    TABLE,
    REASONS,
    ACTION_TYPES,
    DELAYS,
    ACTIVE_STATUSES,
    toAlert
} = require('../models/emergencyAlertSchema');
const { requireRole } = require('../authToken');
const { withTransaction } = require('../dbPool');

const adminOnly = requireRole('admin');

const MAX_PHOTO_CHARS = 4 * 1024 * 1024; // ~3 MB image as a base64 data URL
const PHOTO_PATTERN = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

const connectionOf = (req) => req.app.locals.connection;
const fail = (res, error, message = 'Database request failed') => {
    console.error('Emergency alert error:', error.message);
    return res.status(500).json({ success: false, message });
};

const generateRequestId = () => {
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `ERR-${dateStr}-${rand}`;
};

const cleanStageList = (value) =>
    [...new Set((Array.isArray(value) ? value : []).map((s) => String(s || '').trim()).filter(Boolean))]
        .slice(0, 30)
        .map((s) => s.slice(0, 120));

// Alerts go to admins and to the reporting driver / bus only (they contain phone numbers and GPS)
const emit = (req, event, payload) => {
    const io = req.app.locals.io;
    if (!io) return;
    try {
        io.to('admins')
            .to(`bus:${payload.bus_id}`)
            .to(`driver:${payload.driver_id}`)
            .emit(event, payload);
    } catch (error) {
        console.error('Socket emit error:', error.message);
    }
};

/** Driver, bus, route and the route's stages for a driver staff code or bus id. */
async function assignedTrip(connection, identifier) {
    const db = connection.promise();
    const [drivers] = await db.query(
        `SELECT d.staffcode, d.staffname, d.mobileno, d.vehicleid,
                v.vehicletype, v.registrationno, v.routeid,
                r.routename, r.city, r.totalstages, r.totaldistance
         FROM driver d
         LEFT JOIN vehicle v ON v.vehicleid = d.vehicleid
         LEFT JOIN route r ON r.routeid = v.routeid
         WHERE d.staffcode = ? OR d.vehicleid = ?
         ORDER BY d.staffcode = ? DESC
         LIMIT 1`,
        [identifier, identifier, identifier]
    );
    let trip = drivers[0] || null;

    if (!trip) {
        const [vehicles] = await db.query(
            `SELECT v.vehicleid, v.vehicletype, v.registrationno, v.routeid,
                    r.routename, r.city, r.totalstages, r.totaldistance
             FROM vehicle v LEFT JOIN route r ON r.routeid = v.routeid
             WHERE v.vehicleid = ? LIMIT 1`,
            [identifier]
        );
        if (!vehicles[0]) return null;
        trip = { staffcode: null, staffname: null, mobileno: null, ...vehicles[0] };
    }

    let stages = [];
    if (trip.routeid) {
        const [rows] = await db.query(
            'SELECT stageid, stagename, arrivaltime FROM stage WHERE routeid = ? ORDER BY arrivaltime IS NULL, arrivaltime, stagename',
            [trip.routeid]
        );
        stages = rows.map((s) => ({ stageid: s.stageid, stagename: s.stagename, arrivaltime: s.arrivaltime }));
    }
    return { ...trip, stages };
}

const refuse = (status, body) => ({ refused: status, body });

async function alertRowById(connection, id, { lock = false } = {}) {
    const [rows] = await connection.promise().query(`SELECT * FROM ${TABLE} WHERE id = ? OR request_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [id, id]);
    return rows[0] || null;
}

// The table is made and upgraded by migrations/003_app_schema.sql (finding F40).

// ---------------------------------------------------------------------------
// Driver side
// ---------------------------------------------------------------------------

// 1. Driver's assigned bus, route and stages
router.get('/api/driver-assigned-trip/:identifier', async (req, res) => {
    try {
        const trip = await assignedTrip(connectionOf(req), req.params.identifier);
        if (!trip) return res.status(404).json({ success: false, message: 'No bus is assigned to this driver.' });
        res.json({ success: true, data: trip });
    } catch (error) { fail(res, error); }
});

// 2. Driver reports an emergency
router.post('/api/emergency-alerts', async (req, res) => {
    const body = req.body || {};
    // A logged-in driver can only report for themselves
    const identifier = req.user?.role === 'driver'
        ? String(req.user.sub)
        : String(body.driver_id || body.bus_id || '').trim();
    const reason = String(body.reason || '').trim();
    const actionType = String(body.action_type || '').trim();
    const delay = String(body.delay || '').trim();
    const skipped = cleanStageList(body.skipped_stages);
    const added = cleanStageList(body.new_stages);
    const routeDescription = String(body.route_description || '').trim().slice(0, 500);
    const note = String(body.note || '').trim().slice(0, 1000);
    const photo = body.photo ? String(body.photo) : null;
    const lat = body.latitude === null || body.latitude === undefined || body.latitude === '' ? null : Number(body.latitude);
    const lng = body.longitude === null || body.longitude === undefined || body.longitude === '' ? null : Number(body.longitude);

    const errors = [];
    if (!identifier) errors.push('Driver or bus is missing. Please log in again.');
    if (!REASONS.includes(reason)) errors.push('Choose a reason.');
    if (!ACTION_TYPES[actionType]) errors.push('Choose what you are doing.');
    if (!DELAYS[delay]) errors.push('Choose the expected delay.');
    if (actionType === 'alternate_route' && !skipped.length && !added.length && !routeDescription) {
        errors.push('For an alternate route, pick the stages to skip / add or describe the route.');
    }
    if (photo && (photo.length > MAX_PHOTO_CHARS || !PHOTO_PATTERN.test(photo))) {
        errors.push('Photo must be a PNG, JPG or WEBP image under 3 MB.');
    }
    if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))) {
        errors.push('Location coordinates are invalid.');
    }
    if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });

    try {
        const connection = connectionOf(req);
        const db = connection.promise();
        const trip = await assignedTrip(connection, identifier);
        if (!trip || !trip.vehicleid) {
            return res.status(404).json({ success: false, message: 'No bus is assigned to this driver.' });
        }

        // One open alert per bus at a time
        const [open] = await db.query(
            `SELECT id, request_id FROM ${TABLE} WHERE vehicle_id = ? AND status IN (?) LIMIT 1`,
            [String(trip.vehicleid), ACTIVE_STATUSES]
        );
        if (open.length) {
            return res.status(409).json({
                success: false,
                message: `Bus #${trip.vehicleid} already has an open alert (${open[0].request_id}). Ask the transport office to resolve it first.`,
                existing_id: open[0].id
            });
        }

        const driverName = trip.staffname || 'Assigned Driver';
        const now = new Date().toISOString();
        const history = [{ status: 'Sent', action: 'Alert sent by driver', at: now, by: driverName }];
        const locationText = lat !== null && lng !== null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : '';
        const requestId = generateRequestId();

        const [result] = await db.query(
            `INSERT INTO ${TABLE} (
                request_id, driver_id, driver_name, driver_phone, vehicle_id, original_route_id, original_route_name,
                emergency_reason, action_type, skipped_stages, new_stages, expected_delay,
                current_location, latitude, longitude, proposed_route, description, attachment, status, status_history
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sent', ?)`,
            [
                requestId,
                String(trip.staffcode || identifier),
                driverName,
                trip.mobileno || null,
                String(trip.vehicleid),
                String(trip.routeid || 'N/A'),
                trip.routename || null,
                reason,
                actionType,
                JSON.stringify(actionType === 'alternate_route' ? skipped : []),
                JSON.stringify(actionType === 'alternate_route' ? added : []),
                delay,
                locationText,
                lat,
                lng,
                actionType === 'alternate_route' ? routeDescription || null : null,
                note || null,
                photo,
                JSON.stringify(history)
            ]
        );

        const alert = toAlert(await alertRowById(connection, result.insertId));
        emit(req, 'emergencyAlertCreated', alert);
        res.status(201).json({ success: true, message: 'Emergency alert sent to the transport office.', data: alert });
    } catch (error) { fail(res, error, 'Could not send the emergency alert'); }
});

// 3. A driver's recent alerts (newest first) — used for the live status card
router.get('/api/emergency-alerts/driver/:identifier', async (req, res) => {
    try {
        const id = req.params.identifier;
        const [rows] = await connectionOf(req).promise().query(
            `SELECT * FROM ${TABLE} WHERE driver_id = ? OR vehicle_id = ? ORDER BY created_at DESC LIMIT 10`,
            [id, id]
        );
        res.json({ success: true, data: rows.map((r) => toAlert(r)) });
    } catch (error) { fail(res, error); }
});

// ---------------------------------------------------------------------------
// Admin side
// ---------------------------------------------------------------------------

// 4. List alerts. ?active=1 → only open alerts; ?from=YYYY-MM-DD&to=YYYY-MM-DD → by created date.
router.get('/api/emergency-alerts', adminOnly, async (req, res) => {
    const conditions = [];
    const params = [];
    if (req.query.active === '1' || req.query.active === 'true') {
        conditions.push('status IN (?)');
        params.push(ACTIVE_STATUSES);
    }
    if (req.query.from) {
        conditions.push('created_at >= ?');
        params.push(`${req.query.from} 00:00:00`);
    }
    if (req.query.to) {
        conditions.push('created_at <= ?');
        params.push(`${req.query.to} 23:59:59`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    try {
        const [rows] = await connectionOf(req).promise().query(
            `SELECT * FROM ${TABLE} ${where} ORDER BY created_at DESC LIMIT 2000`,
            params
        );
        res.json({ success: true, data: rows.map((r) => toAlert(r)) });
    } catch (error) { fail(res, error); }
});

// 5. One alert with its photo
router.get('/api/emergency-alerts/:id', adminOnly, async (req, res) => {
    try {
        const row = await alertRowById(connectionOf(req), req.params.id);
        if (!row) return res.status(404).json({ success: false, message: 'Alert not found.' });
        res.json({ success: true, data: toAlert(row, { includePhoto: true }) });
    } catch (error) { fail(res, error); }
});

// 6. Admin actions: acknowledge | approve | assign_replacement | resolve | note
router.put('/api/emergency-alerts/:id/status', adminOnly, async (req, res) => {
    const body = req.body || {};
    const action = String(body.action || '').trim();
    const adminNote = body.admin_note !== undefined ? String(body.admin_note || '').trim().slice(0, 1000) : undefined;
    // The approver is the signed-in admin, never a name sent in the request (body.admin_name is ignored).
    const adminName = String(req.user.name || req.user.sub || 'Transport Office').slice(0, 150);
    const replacementBusId = String(body.replacement_bus_id || '').trim();

    if (!['acknowledge', 'approve', 'assign_replacement', 'resolve', 'note'].includes(action)) {
        return res.status(400).json({ success: false, message: 'Unknown action.' });
    }

    try {
        const connection = connectionOf(req);
        // One change at a time per alert: the row stays locked until this change is saved.
        const outcome = await withTransaction(connection, async (tx) => {
        const db = tx.promise();
        const row = await alertRowById(tx, req.params.id, { lock: true });
        if (!row) return refuse(404, { success: false, message: 'Alert not found.' });

        const current = toAlert(row);
        if (current.status === 'Resolved' && action !== 'note') {
            return refuse(409, { success: false, message: 'This alert is already resolved.' });
        }
        if (current.status === 'Rejected' && action !== 'note') {
            return refuse(409, { success: false, message: 'This older request was rejected and cannot be changed.' });
        }

        const now = new Date();
        const nowIso = now.toISOString();
        const set = {};
        const history = [...current.status_history];
        const addHistory = (status, text) =>
            history.push({ status, action: text, at: nowIso, by: adminName, note: adminNote || null });
        const markAcknowledged = () => {
            if (!row.acknowledged_at) set.acknowledged_at = now;
        };
        const markApproved = () => {
            markAcknowledged();
            set.status = 'Approved';
            set.approved_at = now;
            set.approved_by = adminName;
        };

        let message;
        if (action === 'acknowledge') {
            if (current.status !== 'Sent') {
                return refuse(409, { success: false, message: `Alert is already ${current.status.toLowerCase()}.` });
            }
            markAcknowledged();
            set.status = 'Acknowledged';
            addHistory('Acknowledged', 'Acknowledged by transport office');
            message = 'Alert acknowledged. The driver can see this now.';
        } else if (action === 'approve') {
            if (current.status === 'Approved') {
                return refuse(409, { success: false, message: 'Alert is already approved.' });
            }
            markApproved();
            addHistory('Approved', current.action_type === 'alternate_route' ? 'Route change approved' : 'Driver action approved');
            message = 'Approved. The driver has been informed.';
        } else if (action === 'assign_replacement') {
            if (!replacementBusId) return refuse(400, { success: false, message: 'Choose a replacement bus.' });
            if (replacementBusId === String(row.vehicle_id)) {
                return refuse(400, { success: false, message: 'Replacement bus must be a different bus.' });
            }
            const [buses] = await db.query('SELECT vehicleid, registrationno FROM vehicle WHERE vehicleid = ? LIMIT 1', [replacementBusId]);
            if (!buses.length) return refuse(404, { success: false, message: `Bus #${replacementBusId} not found.` });
            set.replacement_bus_id = replacementBusId;
            if (current.status !== 'Approved') markApproved();
            else markAcknowledged();
            addHistory(set.status || current.status, `Replacement bus #${replacementBusId}${buses[0].registrationno ? ` (${buses[0].registrationno})` : ''} assigned`);
            message = `Replacement bus #${replacementBusId} assigned.`;
        } else if (action === 'resolve') {
            markAcknowledged();
            set.status = 'Resolved';
            set.resolved_at = now;
            addHistory('Resolved', 'Marked resolved');
            message = 'Alert marked as resolved.';
        } else {
            if (!adminNote) return refuse(400, { success: false, message: 'Write a note for the driver.' });
            addHistory(current.status, 'Note sent to driver');
            message = 'Note sent to the driver.';
        }

        if (adminNote !== undefined && adminNote !== '') set.admin_remarks = adminNote;
        set.status_history = JSON.stringify(history);

        const columns = Object.keys(set);
        await db.query(
            `UPDATE ${TABLE} SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
            [...columns.map((c) => set[c]), row.id]
        );
        return { id: row.id, message };
        });
        if (outcome.refused) return res.status(outcome.refused).json(outcome.body);

        const updated = toAlert(await alertRowById(connection, outcome.id));
        emit(req, 'emergencyAlertUpdated', updated);
        res.json({ success: true, message: outcome.message, data: updated });
    } catch (error) { fail(res, error, 'Could not update the alert'); }
});

module.exports = router;
