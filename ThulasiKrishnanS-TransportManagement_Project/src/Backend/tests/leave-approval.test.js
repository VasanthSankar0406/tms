// Finding F9: leave approval. Owner decision (Q4, 2026-12-29): keep the approve/reject in
// routes/route.js and remove the unreachable copies in routes/leave.js. Approval is
// admin-only (role policy), only a pending request can be decided (once), and who decided
// and when is recorded.
'use strict';
jest.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: async () => { throw new Error('test: no mail'); } }) }));
const request = require('supertest');
const { loadApp, listRoutes } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const driverToken = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;

// In-memory leave_requests: id 1 pending, id 2 already rejected.
function useLeaveTable() {
    const rows = new Map([[1, 'pending'], [2, 'rejected']]);
    const writes = [];
    const { pool, events } = fakePool((sql, params, conn) => {
        if (/^UPDATE leave_requests SET status = \? WHERE id = \? AND status = 'pending'$/.test(sql.replace(/\s+/g, ' ').trim())) {
            const id = Number(params[1]);
            if (rows.get(id) !== 'pending') return [{ affectedRows: 0 }];
            rows.set(id, params[0]);
            writes.push({ conn, what: 'status', id, status: params[0] });
            return [{ affectedRows: 1 }];
        }
        if (/^\s*UPDATE leave_requests/i.test(sql)) throw new Error(`unexpected leave update: ${sql}`);
        if (/SELECT status FROM leave_requests WHERE id = \?/.test(sql)) {
            const id = Number(params[0]);
            return [rows.has(id) ? [{ status: rows.get(id) }] : []];
        }
        if (/INSERT INTO app_records/.test(sql)) {
            writes.push({ conn, what: 'record', type: params[0], key: params[1], payload: JSON.parse(params[2]) });
            return [{ affectedRows: 1 }];
        }
        if (/FROM app_records WHERE record_type = \? AND record_key = \?/.test(sql)) return [[{ id: 1, record_key: params[1], payload: '{}' }]];
        return [[]];
    });
    app.locals.connection = pool;
    return { rows, writes, events };
}

const decide = (token, id, status) => request(app).put(`/approveLeaveRequest/${id}`).set('Authorization', `Bearer ${token}`).send({ status });

test('an admin can approve a pending request; who and when are recorded in the same transaction', async () => {
    const db = useLeaveTable();
    const res = await decide(adminToken, 1, 'approved');
    expect(res.status).toBe(200);
    expect(db.rows.get(1)).toBe('approved');
    const record = db.writes.find((w) => w.what === 'record');
    expect(record).toMatchObject({ type: 'leave_decision', key: '1', payload: { leave_request_id: 1, status: 'approved', decided_by: 'admin@example.test' } });
    expect(Number.isNaN(Date.parse(record.payload.decided_at))).toBe(false);
    expect(new Set(db.writes.map((w) => w.conn))).toEqual(new Set(['conn-1']));
    expect(db.events.filter((e) => e[0] === 'conn-1').map((e) => e[1]).slice(-2)).toEqual(['commit', 'release']);
});

test('a request that was already decided cannot be decided again (409), and nothing is written', async () => {
    const db = useLeaveTable();
    const res = await decide(adminToken, 2, 'approved');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ success: false, message: 'This leave request was already rejected.' });
    expect(db.rows.get(2)).toBe('rejected');
    expect(db.writes).toEqual([]);
});

test('approving twice (double click or two admins at once) changes it only once', async () => {
    const db = useLeaveTable();
    const [a, b] = await Promise.all([decide(adminToken, 1, 'approved'), decide(adminToken, 1, 'rejected')]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(db.writes.filter((w) => w.what === 'status')).toHaveLength(1);
    expect(db.writes.filter((w) => w.what === 'record')).toHaveLength(1);
});

test('unknown request gives 404; a non-numeric ID or wrong status gives 400', async () => {
    useLeaveTable();
    expect((await decide(adminToken, 99, 'approved')).status).toBe(404);
    expect((await decide(adminToken, 'abc', 'approved')).status).toBe(400);
    expect((await decide(adminToken, 1, 'maybe')).status).toBe(400);
});

test('a driver cannot approve or reject leave', async () => {
    const db = useLeaveTable();
    const res = await decide(driverToken, 1, 'approved');
    expect(res.status).toBe(403);
    expect(db.writes).toEqual([]);
});

test('each leave route has exactly one handler (the unreachable leave.js copies are gone)', () => {
    const count = (method, path) => listRoutes(app).filter((r) => r.method === method && r.path === path).length;
    expect(count('GET', '/getLeaveRequests')).toBe(1);
    expect(count('POST', '/submitLeaveRequest')).toBe(1);
    expect(count('PUT', '/approveLeaveRequest/:id')).toBe(1);
});
