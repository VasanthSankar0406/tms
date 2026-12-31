// Finding F30: trip and delay events were sent to every connected user (io.emit), including
// each student's personal delay notice. Now they go only to admins and to the bus's own room;
// student notices go to a per-student room that only the server could put someone in.
'use strict';
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { io: connect } = require('socket.io-client');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
let url;
beforeAll((done) => { server.listen(0, '127.0.0.1', () => { url = `http://127.0.0.1:${server.address().port}`; done(); }); });
afterAll((done) => { io.close(); server.close(() => done()); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const sessions = {
    admin: adminToken,
    ownBus: issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token,
    otherBus: issueToken({ sub: 'TEST-D02', role: 'driver', name: 'Test Driver Two', vehicleId: 'TEST-BUS-02' }).token
};
const open = (token) => new Promise((resolve, reject) => {
    const socket = connect(url, { auth: { token }, transports: ['websocket'], reconnection: false, timeout: 5000 });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
});

test('a finished trip is announced to admins and that bus only', async () => {
    app.locals.connection = fakePool((sql) => (/FROM bus_trips WHERE trip_id/.test(sql)
        ? [[{ trip_id: 41, vehicle_id: 'TEST-BUS-01', route_id: 'TEST-R1', status: 'active' }]] : [{ affectedRows: 1 }])).pool;
    const sockets = Object.fromEntries(await Promise.all(Object.entries(sessions).map(async ([k, t]) => [k, await open(t)])));
    const got = { admin: false, ownBus: false, otherBus: false };
    for (const k of Object.keys(sockets)) sockets[k].on('busTripCompleted', () => { got[k] = true; });
    const res = await request(app).post('/api/trip/end').set('Authorization', `Bearer ${adminToken}`).send({ trip_id: 41 });
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 200));
    Object.values(sockets).forEach((s) => s.close());
    expect(got).toEqual({ admin: true, ownBus: true, otherBus: false });
});

test('no route sends to every connected user', () => {
    const dir = path.join(__dirname, '..', 'routes');
    const offenders = fs.readdirSync(dir).filter((f) => f.endsWith('.js'))
        .filter((f) => /\bio\.emit\(/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
    expect(offenders).toEqual([]);
});

test('student notices go to a per-student room, not to everyone', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'delayMonitoring.js'), 'utf8');
    expect(source).not.toMatch(/emit\(`studentNotification_/);
    expect(source).toMatch(/io\.to\(`student:\$\{student\.rollno\}`\)\.emit\('studentNotification'/);
});
