// Emergency-alert status changes (found in Phase 5 review; S10, S18): the approver's name was
// taken from the request (admin_name), so any name could be recorded as "approved by"; and the
// alert was read, checked and written with no lock, so two admins (or a double click) could
// both acknowledge it, adding the step twice. Now the name is the signed-in admin's, and each
// change locks the alert row in a transaction. Invented alert only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminA = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const adminB = issueToken({ sub: 'admin2@example.test', role: 'admin', name: 'admin2@example.test' }).token;
const pause = () => new Promise((r) => setTimeout(r, 2));

function alertDatabase(status = 'Sent') {
    const row = {
        id: 1, request_id: 'EMR-TEST-1', driver_id: 'TEST-D01', driver_name: 'Test Driver', vehicle_id: 'TEST-BUS-01',
        original_route_id: 'TEST-R1', emergency_reason: 'Traffic Jam', action_type: 'bus_stopped', status,
        status_history: JSON.stringify([{ status: 'Sent', action: 'Alert sent by driver', at: '2026-12-31T08:00:00.000Z', by: 'Test Driver' }]),
        created_at: '2026-12-31T08:00:00.000Z', updated_at: '2026-12-31T08:00:00.000Z'
    };
    let owner = null; let waiters = [];
    const onTransaction = (conn, action) => {
        if ((action === 'commit' || action === 'rollback') && owner === conn) { owner = null; const w = waiters; waiters = []; w.forEach((r) => r()); }
    };
    const { pool } = fakePool(async (sql, params, conn) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        await pause();
        if (/^INSERT INTO audit_log /.test(q)) return [{ affectedRows: 1 }];
        let m;
        if ((m = /^SELECT \* FROM emergency_route_requests WHERE id = \? OR request_id = \? LIMIT 1( FOR UPDATE)?$/.exec(q))) {
            if (m[1] && conn !== 'pool') { while (owner && owner !== conn) await new Promise((r) => waiters.push(r)); owner = conn; }
            return [String(params[0]) === '1' || params[0] === row.request_id ? [{ ...row }] : []];
        }
        if ((m = /^UPDATE emergency_route_requests SET (.+) WHERE id = \?$/.exec(q))) {
            m[1].split(', ').map((p) => p.replace(' = ?', '')).forEach((column, i) => { row[column] = params[i]; });
            return [{ affectedRows: 1 }];
        }
        throw new Error(`alert test database: unexpected query: ${q}`);
    }, { onTransaction });
    app.locals.connection = pool;
    return row;
}
const act = (token, body) => request(app).put('/api/emergency-alerts/1/status').set('Authorization', `Bearer ${token}`).send(body);

test('the approver recorded is the signed-in admin, whatever name the request sends', async () => {
    const row = alertDatabase();
    const res = await act(adminA, { action: 'approve', admin_name: 'Someone Else' });
    expect(res.status).toBe(200);
    expect(row.approved_by).toBe('admin@example.test');
    const history = JSON.parse(row.status_history);
    expect(history[history.length - 1].by).toBe('admin@example.test');
    expect(JSON.stringify(history)).not.toContain('Someone Else');
});

test('two admins acknowledging at the same moment: one succeeds, the other is told it is done', async () => {
    const row = alertDatabase();
    const results = await Promise.all([act(adminA, { action: 'acknowledge' }), act(adminB, { action: 'acknowledge' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(JSON.parse(row.status_history).filter((h) => h.status === 'Acknowledged')).toHaveLength(1);
});

test('a resolved alert cannot be approved again', async () => {
    const row = alertDatabase('Resolved');
    const res = await act(adminA, { action: 'approve' });
    expect(res.status).toBe(409);
    expect(row.status).toBe('Resolved');
});
