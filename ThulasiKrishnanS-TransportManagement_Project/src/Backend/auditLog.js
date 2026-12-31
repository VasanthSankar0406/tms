// Activity log (finding F14). After a request that changed something succeeds, and after
// every sign-in attempt, one row goes into audit_log (migrations/002_audit_log.sql):
// who, role, action, record (IDs in the address), the NAMES of the fields sent (never their
// values), status code, client address. Reads (except personal-data downloads) and refused
// changes are not logged, nor GPS location updates (every few seconds). A failed log write
// is reported in the server log.
// Limits: written just after the change, not in the same database transaction, and old values
// are not kept.
'use strict';

const NOT_LOGGED = new Set([
    'POST /api/updateDeviceLocation', 'POST /updateLocation', 'POST /api/trip/gps-update',
    'POST /api/delay-monitoring/simulate-step'
]);
const ALWAYS_LOGGED = new Set(['POST /login']); // also failed attempts
// Reads that hand out personal data are recorded too (S17): who downloaded whose record.
const LOGGED_READS = new Set(['GET /api/privacy/export/:kind/:id', 'GET /api/internships/:id/letter']);
const MAX_FIELDS = 100;

const INSERT = 'INSERT INTO audit_log (actor, role, action, record_key, fields, outcome, client_address) VALUES (?, ?, ?, ?, ?, ?, ?)';

function entryFor(req, res) {
    if (!req.route) return null; // no route matched
    const action = `${req.method} ${req.baseUrl || ''}${req.route.path}`;
    if (NOT_LOGGED.has(action)) return null;
    if (req.method === 'GET' && !LOGGED_READS.has(action)) return null;
    if (res.statusCode >= 400 && !ALWAYS_LOGGED.has(action)) return null;
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const signingIn = action === 'POST /login';
    const actor = req.user ? req.user.sub : (signingIn ? String(body.username || '').trim().slice(0, 255) || null : null);
    const role = req.user ? req.user.role : (signingIn ? String(body.role || '').trim().slice(0, 20) || null : null);
    const fields = Object.keys(body).filter((k) => !/password/i.test(k)).slice(0, MAX_FIELDS).map((k) => k.slice(0, 60));
    const params = req.params && Object.keys(req.params).length ? JSON.stringify(req.params).slice(0, 500) : null;
    return [actor, role, action, params, JSON.stringify(fields), res.statusCode, String(req.ip || '').slice(0, 64) || null];
}

/** Use after the body parsers, before sign-in checks (so sign-in attempts are seen). */
function auditChanges(req, res, next) {
    if (req.method === 'OPTIONS' || req.method === 'HEAD') return next();
    res.on('finish', () => {
        const entry = entryFor(req, res);
        if (!entry) return;
        const connection = req.app.locals.connection;
        Promise.resolve()
            .then(() => connection.promise().query(INSERT, entry))
            .catch((error) => console.error(`[audit] Could not record ${entry[2]} by ${entry[0] || 'unknown'}: ${error.message}`));
    });
    return next();
}

// The start-up check that the audit_log table exists is in schemaCheck.js (F40).

module.exports = { auditChanges };
