// Section 6 test 3 (another person's record: download/export). A driver may download only their
// own personal data from the privacy export; another driver's or a student's is refused, and
// nothing is read for it. Admins may export anyone's (the privacy office answers requests).
// Invented people only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const driver = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;
const admin = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
let reads;
function useDatabase() {
    reads = [];
    app.locals.connection = fakePool((sql, params) => {
        if (/FROM driver WHERE staffcode = \?/.test(sql)) { reads.push(params[0]); return [[{ staffcode: params[0], staffname: `Test ${params[0]}`, vehicleid: params[0] === 'TEST-D01' ? 'TEST-BUS-01' : 'TEST-BUS-02' }]]; }
        if (/FROM traveller WHERE rollno = \?/.test(sql)) { reads.push(params[0]); return [[{ rollno: params[0], name: 'Test Student' }]]; }
        return [[]];
    }).pool;
}
const exportOf = (token, kind, id) => request(app).get(`/api/privacy/export/${kind}/${id}`).set('Authorization', `Bearer ${token}`);

test('a driver downloads their own data', async () => {
    useDatabase();
    const res = await exportOf(driver, 'driver', 'TEST-D01');
    expect(res.status).toBe(200);
    expect(res.body.profile.staffcode).toBe('TEST-D01');
});

test.each([['driver', 'TEST-D02'], ['traveller', 'TEST-S01'], ['admin', 'admin@example.test']])('a driver cannot download %s %s', async (kind, id) => {
    useDatabase();
    const res = await exportOf(driver, kind, id);
    expect(res.status).toBe(403);
    expect(reads).toEqual([]);
});

test('an admin can export a student\'s data for a privacy request', async () => {
    useDatabase();
    const res = await exportOf(admin, 'traveller', 'TEST-S01');
    expect(res.status).toBe(200);
    expect(res.body.profile.rollno).toBe('TEST-S01');
});
