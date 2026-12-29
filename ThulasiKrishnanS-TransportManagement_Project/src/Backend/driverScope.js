// Record-level limits for signed-in drivers (findings F8, F22, F29, F32, F33).
//
// accessPolicy.js decides WHICH routes a driver may call. This file decides WHOSE records:
// a driver may only use their own staff code, their own bus and that bus's route (as recorded
// now in the driver table, not as remembered in the login token) and trips of their own bus.
// Every route a driver may call has an entry here; a test checks none is forgotten.
// Admins are not limited by this file.
'use strict';

const SCOPE_MESSAGE = 'You can only use your own records.';
const NO_RECORD_MESSAGE = 'Your driver record was not found. Please contact the transport office.';

// What a value in the request must be:
//   staff       the driver's own staff code
//   bus         the driver's own bus
//   route       the route of the driver's own bus
//   staffOrBus  either of the two above
//   trip        a trip of the driver's own bus or started by the driver (must exist)
// For body and query fields: if the field is missing, the driver's own value is filled in;
// for a trip there is nothing to fill in, so the route's own "missing" answer applies.
const NOT_SCOPED = (reason) => ({ none: reason });
const DRIVER_SCOPE = new Map([
    ['GET /api/auth/me', NOT_SCOPED('Returns only the signed-in user, read from the token.')],
    ['POST /api/auth/change-password', NOT_SCOPED('routes/auth.js changes only the signed-in driver\'s password.')],
    ['GET /api/driver/:id', { params: { id: 'bus' } }],
    ['PUT /api/driver/:vehicleid', { params: { vehicleid: 'bus' } }],
    ['GET /api/vehicle/:id', { params: { id: 'bus' } }],
    ['POST /submitLeaveRequest', { body: { staffcode: 'staff' } }],
    ['GET /getDriverLeaveRequests/:staffcode', { params: { staffcode: 'staff' } }],
    ['POST /submitDriverQuery', { body: { staffcode: 'staff' } }],
    ['GET /getDriverQueriesByStaffcode/:staffcode', { params: { staffcode: 'staff' } }],
    ['POST /submitStudentCount', { body: { vehicleid: 'bus', marked_by: 'staff', routeid: 'route' } }],
    ['GET /api/trip/active/:identifier', { params: { identifier: 'staffOrBus' } }],
    ['POST /api/trip/start', { body: { vehicle_id: 'bus', driver_id: 'staff' } }],
    ['POST /api/trip/end', { body: { trip_id: 'trip' } }],
    ['POST /api/trip/gps-update', { body: { trip_id: 'trip', vehicle_id: 'bus' } }],
    ['GET /api/delay-monitoring/trip/:tripId', { params: { tripId: 'trip' } }],
    ['POST /api/delay-monitoring/simulate-step', { body: { trip_id: 'trip' } }],
    ['GET /api/internships/on-duty', { query: { routeid: 'route' } }],
    ['POST /api/emergency-alerts', NOT_SCOPED('emergencyRoute.js uses the signed-in driver, never the request.')],
    ['GET /api/emergency-alerts/driver/:identifier', { params: { identifier: 'staffOrBus' } }],
    ['GET /api/driver-assigned-trip/:identifier', { params: { identifier: 'staffOrBus' } }],
    ['GET /api/privacy/consent/me', NOT_SCOPED('privacy.js reads the signed-in person from the token.')],
    ['POST /api/privacy/consent/me', NOT_SCOPED('privacy.js reads the signed-in person from the token.')],
    ['GET /api/privacy/requests', NOT_SCOPED('privacy.js lists only the signed-in person\'s requests.')],
    ['POST /api/privacy/requests', NOT_SCOPED('privacy.js files requests for the signed-in person.')],
    ['GET /api/privacy/export/:kind/:id', NOT_SCOPED('privacy.js checks the record belongs to the signed-in person.')]
]);

// Match request paths to entries the same way accessPolicy.js does, keeping ":param" names.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const compile = (key, rule) => {
    const [method, routePath] = key.split(' ');
    const names = [];
    const body = routePath.split('/').map((seg) => {
        if (!seg.startsWith(':')) return escape(seg);
        names.push(seg.slice(1));
        return '([^/]+)';
    }).join('/');
    return { key, method, rule, names, regex: new RegExp(`^${body}/?$`, 'i') };
};
const COMPILED = [...DRIVER_SCOPE.entries()]
    .map(([key, rule]) => compile(key, rule))
    .sort((a, b) => a.names.length - b.names.length);

function match(method, path) {
    for (const entry of COMPILED) {
        if (entry.method !== method) continue;
        const m = entry.regex.exec(path);
        if (!m) continue;
        const params = {};
        entry.names.forEach((name, i) => {
            try { params[name] = decodeURIComponent(m[i + 1]); } catch (_) { params[name] = m[i + 1]; }
        });
        return { entry, params };
    }
    return null;
}

// Staff codes and bus IDs are compared the way MySQL compares them (case and trailing spaces ignored).
const norm = (v) => String(v).trim().toLowerCase();
const isEmpty = (v) => v === undefined || v === null || String(v).trim() === '';
const same = (a, b) => !isEmpty(a) && !isEmpty(b) && norm(a) === norm(b);

async function loadDriver(db, staffcode) {
    const [rows] = await db.query(
        'SELECT d.staffcode, d.vehicleid, v.routeid FROM driver d LEFT JOIN vehicle v ON v.vehicleid = d.vehicleid WHERE d.staffcode = ? LIMIT 1',
        [String(staffcode)]
    );
    return rows[0] || null;
}

async function tripIsOwn(db, me, tripId) {
    const [rows] = await db.query('SELECT trip_id, vehicle_id, driver_id FROM bus_trips WHERE trip_id = ? LIMIT 1', [String(tripId)]);
    const trip = rows[0];
    return Boolean(trip && (same(trip.vehicle_id, me.vehicleid) || same(trip.driver_id, me.staffcode)));
}

const OWN_VALUE = { staff: (me) => me.staffcode, bus: (me) => me.vehicleid, route: (me) => me.routeid };

/** true if `value` is allowed for this kind; fills nothing. */
async function allowed(kind, value, me, db) {
    switch (kind) {
        case 'staff': return same(value, me.staffcode);
        case 'bus': return same(value, me.vehicleid);
        case 'route': return same(value, me.routeid);
        case 'staffOrBus': return same(value, me.staffcode) || same(value, me.vehicleid);
        case 'trip': return tripIsOwn(db, me, value);
        default: throw new Error(`Unknown driver scope kind: ${kind}`);
    }
}

/** Check (and for missing body/query fields, fill in) every scoped value. Returns false to refuse. */
async function checkFields(source, fields, me, db, { fillMissing }) {
    for (const [name, kind] of Object.entries(fields)) {
        const value = source[name];
        if (isEmpty(value)) {
            if (fillMissing && OWN_VALUE[kind]) source[name] = OWN_VALUE[kind](me);
            continue; // a missing trip or path value is left to the route's own check
        }
        if (!(await allowed(kind, value, me, db))) return false;
    }
    return true;
}

/** Use after requireAuth and enforceRolePolicy. */
async function scopeDriverRequests(req, res, next) {
    if (!req.user || req.user.role !== 'driver') return next();
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const found = match(method, req.path);
    // enforceRolePolicy already refused driver calls to routes without a driver entry.
    if (!found || found.entry.rule.none) return next();

    const { rule } = found.entry;
    try {
        const db = req.app.locals.connection.promise();
        const me = await loadDriver(db, req.user.sub);
        if (!me) return res.status(403).json({ success: false, message: NO_RECORD_MESSAGE });

        if (rule.params && !(await checkFields(found.params, rule.params, me, db, { fillMissing: false }))) {
            return res.status(403).json({ success: false, message: SCOPE_MESSAGE });
        }
        if (rule.body) {
            if (!req.body || typeof req.body !== 'object') req.body = {};
            if (!(await checkFields(req.body, rule.body, me, db, { fillMissing: true }))) {
                return res.status(403).json({ success: false, message: SCOPE_MESSAGE });
            }
        }
        if (rule.query && !(await checkFields(req.query, rule.query, me, db, { fillMissing: true }))) {
            return res.status(403).json({ success: false, message: SCOPE_MESSAGE });
        }
        req.driver = me;
        return next();
    } catch (error) {
        console.error('[driverScope] Could not check the driver record:', error.message);
        return res.status(500).json({ success: false, message: 'Database error' });
    }
}

module.exports = { DRIVER_SCOPE, scopeDriverRequests, SCOPE_MESSAGE, NO_RECORD_MESSAGE };
