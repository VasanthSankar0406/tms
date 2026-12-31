// Finding F41: a driver's sessions end when the admin moves them to another bus or deletes
// them, and their live-update connections close at once. An edit that keeps the bus does not
// sign the driver out. Finding F15: updating a driver does not write personal details to the
// server log. Invented drivers only.
'use strict';
const request = require('supertest');
const { io: connect } = require('socket.io-client');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken, verifyToken } = require('../authToken');

const { app, server, io } = loadApp();
let url;
beforeAll((done) => { server.listen(0, '127.0.0.1', () => { url = `http://127.0.0.1:${server.address().port}`; done(); }); });
afterAll((done) => { io.close(); server.close(() => done()); });
afterEach(() => jest.restoreAllMocks());

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const driverSession = () => issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;
const otherDriverSession = () => issueToken({ sub: 'TEST-D02', role: 'driver', name: 'Test Driver Two', vehicleId: 'TEST-BUS-02' }).token;

function useDatabase() {
    const { pool } = fakePool((sql) => {
        if (/^\s*(UPDATE driver SET|DELETE FROM driver|UPDATE vehicle SET routeid)/.test(sql)) return [{ affectedRows: 1 }];
        return [[]];
    });
    app.locals.connection = pool;
}

const DETAILS = {
    staffname: 'Test Driver One', routeid: 'TEST-R1', doorno: '1', streetname: 'Test Street', city: 'Test City',
    state: 'Test State', pincode: '600000', mobileno: '9000000001', email: 'test.driver@example.test', driver_type: 'permanent'
};
const update = (vehicleid) => request(app).put('/updateDriver/TEST-D01').set('Authorization', `Bearer ${adminToken}`).send({ ...DETAILS, vehicleid });

test('moving a driver to another bus ends their sessions; other drivers are not affected', async () => {
    useDatabase();
    const mine = driverSession();
    const other = otherDriverSession();
    expect((await update('TEST-BUS-09')).status).toBe(200);
    expect(verifyToken(mine)).toBeNull();
    expect(verifyToken(other)).not.toBeNull();
});

test('an edit that keeps the same bus does not sign the driver out', async () => {
    useDatabase();
    const mine = driverSession();
    expect((await update('TEST-BUS-01')).status).toBe(200);
    expect(verifyToken(mine)).not.toBeNull();
});

test('deleting a driver ends their sessions', async () => {
    useDatabase();
    const mine = driverSession();
    const res = await request(app).delete('/deleteDriver/TEST-D01').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(verifyToken(mine)).toBeNull();
});

test("an open live-update connection closes when the driver's session ends", async () => {
    useDatabase();
    const mine = driverSession();
    const socket = connect(url, { auth: { token: mine }, transports: ['websocket'], reconnection: false, timeout: 5000 });
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });
    const closed = new Promise((resolve) => socket.on('disconnect', resolve));
    await request(app).delete('/deleteDriver/TEST-D01').set('Authorization', `Bearer ${adminToken}`);
    await expect(Promise.race([closed, new Promise((r) => setTimeout(() => r('still open'), 3000))])).resolves.not.toBe('still open');
    socket.close();
});

test('updating a driver does not write their personal details to the log (F15)', async () => {
    useDatabase();
    const lines = [];
    for (const level of ['log', 'info', 'warn', 'error']) {
        jest.spyOn(console, level).mockImplementation((...args) => lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')));
    }
    expect((await update('TEST-BUS-01')).status).toBe(200);
    const logged = lines.join('\n');
    for (const value of [DETAILS.mobileno, DETAILS.email, DETAILS.streetname, DETAILS.staffname]) expect(logged).not.toContain(value);
});

test('a driver photo in an unexpected form is not written to the log (F15)', async () => {
    const { pool } = fakePool(() => [[{ staffcode: 'TEST-D01', staffname: 'Test Driver One', vehicleid: 'TEST-BUS-01', photo: { bytes: 'TEST-PHOTO-CONTENT' } }]]);
    app.locals.connection = pool;
    const lines = [];
    for (const level of ['log', 'info', 'warn', 'error']) {
        jest.spyOn(console, level).mockImplementation((...args) => lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')));
    }
    const res = await request(app).get('/api/driver/TEST-BUS-01').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(lines.join('\n')).not.toContain('TEST-PHOTO-CONTENT');
});
