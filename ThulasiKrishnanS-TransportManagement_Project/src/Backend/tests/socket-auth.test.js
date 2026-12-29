// Live updates (Socket.IO) use the same sign-in token as the REST API. A token without a valid
// signature is refused, and so is a driver session that must still change its temporary
// password (finding F3): it may only change the password.
'use strict';
const { io: connect } = require('socket.io-client');
const { loadApp } = require('./helpers/app');
const { issueToken } = require('../authToken');

const { server, io } = loadApp();
let url;
beforeAll((done) => { server.listen(0, '127.0.0.1', () => { url = `http://127.0.0.1:${server.address().port}`; done(); }); });
afterAll((done) => { io.close(); server.close(() => done()); });

const attempt = (token) => new Promise((resolve) => {
    const socket = connect(url, { auth: { token }, transports: ['websocket'], reconnection: false, timeout: 5000 });
    socket.on('connect', () => { socket.close(); resolve('connected'); });
    socket.on('connect_error', (err) => { socket.close(); resolve(err.message); });
});

test('a normal driver session can connect', async () => {
    const token = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;
    expect(await attempt(token)).toBe('connected');
});

test('a forged token is refused', async () => {
    expect(await attempt('not-a-token.x')).toBe('AUTH_REQUIRED');
});

test('a session that must change its temporary password is refused', async () => {
    const token = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01', mustChangePassword: true }).token;
    expect(await attempt(token)).toBe('PASSWORD_CHANGE_REQUIRED');
});
