// Finding F20 (same problem elsewhere): PUT /api/maintenance/:id and PUT /api/breakdown-history/:id
// copied the whole request body into the stored record. Now each accepts only the fields its
// screen sends, checked. Resolving a breakdown is done once, with the time and person set by
// the server. Invented data only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const MAINTENANCE = {
    vehicleid: 'TEST-BUS-01', service_type: 'Oil change', service_date: '2026-12-01', next_due_date: '2027-03-01',
    cost: 1500, vendor: 'Test Garage', status: 'Scheduled', remarks: 'Test'
};
const BREAKDOWN = {
    broken_vehicleid: 'TEST-BUS-01', replacement_vehicleid: 'TEST-BUS-09', routeid: 'TEST-R1',
    status: 'Active Breakdown', dispatch_status: 'Dispatched', affectedPassengersCount: 3
};

let stored;
let saved;
function useDatabase(initial) {
    stored = { ...initial };
    saved = [];
    const { pool } = fakePool((sql, params) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (/^SELECT (id, record_key, )?payload FROM app_records WHERE id = \? AND record_type = \?$/.test(q)) {
            return [[{ id: 5, record_key: 'test-5', payload: JSON.stringify(stored) }]];
        }
        if (/^UPDATE app_records SET payload = \? WHERE id = \? AND record_type = \?$/.test(q)) {
            stored = JSON.parse(params[0]);
            return [{ affectedRows: 1 }];
        }
        if (/^INSERT INTO app_records/.test(q)) { saved.push(params); return [{ insertId: 1, affectedRows: 1 }]; }
        return [[]];
    });
    app.locals.connection = pool;
}
const put = (path, body) => request(app).put(path).set('Authorization', `Bearer ${adminToken}`).send(body);

describe('PUT /api/maintenance/:id', () => {
    test('the edit form can change its fields; other fields are not stored', async () => {
        useDatabase(MAINTENANCE);
        const edit = { ...MAINTENANCE, service_type: 'Brake check', cost: 2500, status: 'Completed', remarks: 'Done' };
        const res = await put('/api/maintenance/5', { ...edit, isDeleted: true, approved_by: 'FORGED', id: 99 });
        expect(res.status).toBe(200);
        expect(stored).toEqual(edit);
    });

    test('a status change alone still works (Mark Completed button)', async () => {
        useDatabase(MAINTENANCE);
        expect((await put('/api/maintenance/5', { status: 'Completed' })).status).toBe(200);
        expect(stored).toEqual({ ...MAINTENANCE, status: 'Completed' });
    });

    test.each([
        ['an unknown status (the screen\'s "Deleted" fallback)', { status: 'Deleted', isDeleted: true }],
        ['a negative cost', { cost: -1 }],
        ['a cost that is not a number', { cost: 'lots' }],
        ['a service date that is not a date', { service_date: '2026-13-01' }],
        ['a service type that is far too long', { service_type: 'x'.repeat(201) }]
    ])('%s is refused and nothing is saved', async (_, body) => {
        useDatabase(MAINTENANCE);
        expect((await put('/api/maintenance/5', body)).status).toBe(400);
        expect(stored).toEqual(MAINTENANCE);
    });

    test('next due date may be cleared', async () => {
        useDatabase(MAINTENANCE);
        expect((await put('/api/maintenance/5', { next_due_date: null })).status).toBe(200);
        expect(stored.next_due_date).toBeNull();
    });
});

describe('PUT /api/breakdown-history/:id', () => {
    test('resolving sets the status, the server time and who resolved it; nothing else from the request', async () => {
        useDatabase(BREAKDOWN);
        const before = Date.now();
        const res = await put('/api/breakdown-history/5', {
            status: 'Resolved', resolved_at: '2000-01-01T00:00:00.000Z', broken_vehicleid: 'FORGED', affectedPassengersCount: 0
        });
        expect(res.status).toBe(200);
        expect(stored.status).toBe('Resolved');
        expect(stored.resolved_by).toBe('admin@example.test');
        expect(new Date(stored.resolved_at).getTime()).toBeGreaterThanOrEqual(before - 1000);
        expect(stored.broken_vehicleid).toBe('TEST-BUS-01');
        expect(stored.affectedPassengersCount).toBe(3);
        expect(saved.some((p) => p[0] === 'vehicle_status' && p[1] === 'TEST-BUS-01')).toBe(true);
    });

    test('any other change is refused', async () => {
        useDatabase(BREAKDOWN);
        expect((await put('/api/breakdown-history/5', { status: 'Active Breakdown', broken_vehicleid: 'X' })).status).toBe(400);
        expect((await put('/api/breakdown-history/5', { dispatch_status: 'Cancelled' })).status).toBe(400);
        expect(stored).toEqual(BREAKDOWN);
    });

    test('a breakdown is resolved only once', async () => {
        useDatabase({ ...BREAKDOWN, status: 'Resolved', resolved_at: '2026-12-01T00:00:00.000Z', resolved_by: 'admin@example.test' });
        const res = await put('/api/breakdown-history/5', { status: 'Resolved' });
        expect(res.status).toBe(409);
        expect(stored.resolved_at).toBe('2026-12-01T00:00:00.000Z');
        expect(saved).toEqual([]);
    });
});
