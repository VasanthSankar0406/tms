// Finding F20: PUT /api/bus-washing/:id copied the whole request body into the stored record,
// so any field (bus, registration, completion history) could be overwritten. Now only the
// fields the edit form sends are accepted, each checked; the bus cannot be changed. Marking a
// wash complete before its due date stays possible for the admin (the screen uses it), but is
// recorded as early, with who did it. Invented data only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const future = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
const ORIGINAL = {
    vehicleid: 'TEST-BUS-01', registrationno: 'TEST-REG-01', routeid: 'TEST-R1', routename: 'Test Route',
    wash_type: 'Basic Bus Wash', scheduled_date: future(10), scheduled_time: '10:00 AM', service_bay: 'Bay 1',
    cleaner_incharge: 'Test Cleaners', status: 'Scheduled', next_scheduled_date: future(40), remarks: 'Test',
    completed_at: null, last_completed_at: null, cycle_initialized: true
};

let stored;
function useDatabase() {
    stored = { ...ORIGINAL };
    const { pool } = fakePool((sql, params) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (/^SELECT id, record_key, payload FROM app_records WHERE id = \? AND record_type = \? LIMIT 1$/.test(q)) {
            return [[{ id: 7, record_key: 'wash-test-7', payload: JSON.stringify(stored) }]];
        }
        if (/^UPDATE app_records SET payload = \? WHERE id = \? AND record_type = \?$/.test(q)) {
            stored = JSON.parse(params[0]);
            return [{ affectedRows: 1 }];
        }
        return [[]];
    });
    app.locals.connection = pool;
}
const put = (body) => request(app).put('/api/bus-washing/7').set('Authorization', `Bearer ${adminToken}`).send(body);

test('fields the form does not edit are not changed, whatever the request says', async () => {
    useDatabase();
    const res = await put({
        remarks: 'Changed', registrationno: 'FORGED', routeid: 'FORGED', last_completed_at: '2000-01-01 00:00:00',
        cycle_initialized: false, next_scheduled_date: '2000-01-01', id: 99, record_key: 'forged', completed_early: false
    });
    expect(res.status).toBe(200);
    expect(stored.remarks).toBe('Changed');
    for (const key of ['registrationno', 'routeid', 'last_completed_at', 'cycle_initialized', 'next_scheduled_date']) {
        expect(stored[key]).toEqual(ORIGINAL[key]);
    }
    for (const key of ['id', 'record_key', 'completed_early']) expect(stored).not.toHaveProperty(key);
});

test('the edit form can still change its own fields', async () => {
    useDatabase();
    const edit = { vehicleid: 'TEST-BUS-01', scheduled_date: future(12), scheduled_time: '11:30 AM', wash_type: 'Deep Clean',
        service_bay: 'Bay 2', cleaner_incharge: 'Other Cleaners', remarks: 'Moved two days' };
    expect((await put(edit)).status).toBe(200);
    expect(stored).toMatchObject(edit);
});

test('the bus of a schedule cannot be changed', async () => {
    useDatabase();
    const res = await put({ vehicleid: 'TEST-BUS-02' });
    expect(res.status).toBe(400);
    expect(stored.vehicleid).toBe('TEST-BUS-01');
});

test.each([
    ['an unknown status', { status: 'Done!' }],
    ['a date that is not a date', { scheduled_date: '2026-02-31' }],
    ['a date in another format', { scheduled_date: '31/12/2026' }],
    ['a remark that is far too long', { remarks: 'x'.repeat(1001) }],
    ['a field that is not text', { service_bay: { $gt: '' } }]
])('%s is refused and nothing is saved', async (_, body) => {
    useDatabase();
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(stored).toEqual(ORIGINAL);
});

test('completing before the due date needs force, and is then recorded as early, with who did it', async () => {
    useDatabase();
    expect((await put({ status: 'Completed' })).status).toBe(400);
    expect(stored).toEqual(ORIGINAL);
    const res = await put({ status: 'Completed', force: true });
    expect(res.status).toBe(200);
    expect(stored.completed_early).toBe(true);
    expect(stored.early_due_date).toBe(ORIGINAL.scheduled_date);
    expect(stored.completed_by).toBe('admin@example.test');
    expect(stored.status).toBe('Scheduled');
});
