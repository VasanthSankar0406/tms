// Finding F5 (owner approved 2026-12-29): sign-in is a server-side session in an HttpOnly,
// Secure, SameSite=Strict cookie. The session ID is never given to page scripts (not in the
// login response, not in a URL). A session ends after 30 minutes without use, after 8 hours
// in all, and at sign-out. Requests that change data and rely on the cookie must carry the
// X-TMS-Client header, which another site cannot add (cross-site request forgery).
'use strict';
const request = require('supertest');
const { io: connect } = require('socket.io-client');
const { loadApp } = require('./helpers/app');

const { app, server, io } = loadApp();
let url;
beforeAll((done) => { server.listen(0, '127.0.0.1', () => { url = `http://127.0.0.1:${server.address().port}`; done(); }); });
afterAll((done) => { io.close(); server.close(() => done()); });
afterEach(() => jest.restoreAllMocks());

const COOKIE = 'tms_session';
const CLIENT = { 'X-TMS-Client': 'web' };
const adminLogin = () => request(app).post('/login').set(CLIENT)
    .send({ username: process.env.ADMIN_EMAIL, password: process.env.TEST_ADMIN_PASSWORD, role: 'admin' });
const sessionCookie = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith(`${COOKIE}=`));
const cookiePair = (res) => sessionCookie(res).split(';')[0];
const me = (pair) => request(app).get('/api/auth/me').set('Cookie', pair);

test('sign-in sets an HttpOnly, Secure, SameSite=Strict cookie and gives no token to the page', async () => {
    const res = await adminLogin();
    expect(res.status).toBe(200);
    const cookie = sessionCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*SameSite=Strict/i);
    expect(cookie).toMatch(/;\s*Path=\//i);
    expect(cookie.split(';')[0].length).toBeGreaterThan(COOKIE.length + 40);
    expect(res.body.token).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(cookie.split(';')[0].split('=')[1]);
    expect(res.headers['cache-control']).toMatch(/no-store/);
});

test('the cookie signs the user in; an invented session ID does not', async () => {
    const pair = cookiePair(await adminLogin());
    const ok = await me(pair);
    expect(ok.status).toBe(200);
    expect(ok.body.user.role).toBe('admin');
    expect((await me(`${COOKIE}=invented-${'x'.repeat(40)}`)).status).toBe(401);
});

test('a change made with the cookie needs the X-TMS-Client header (cross-site request forgery)', async () => {
    const pair = cookiePair(await adminLogin());
    const without = await request(app).post('/api/auth/logout').set('Cookie', pair).send({});
    expect(without.status).toBe(403);
    expect(without.body.code).toBe('CLIENT_HEADER_REQUIRED');
    expect((await me(pair)).status).toBe(200); // the refused sign-out did nothing
    const blocked = await request(app).post('/addPermit').set('Cookie', pair).send({});
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('CLIENT_HEADER_REQUIRED');
});

test('sign-out ends the session on the server and clears the cookie', async () => {
    const pair = cookiePair(await adminLogin());
    const out = await request(app).post('/api/auth/logout').set('Cookie', pair).set(CLIENT).send({});
    expect(out.status).toBe(200);
    expect(sessionCookie(out)).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/i);
    expect((await me(pair)).status).toBe(401);
});

test('sign-out without a session still answers 200 (nothing to end)', async () => {
    expect((await request(app).post('/api/auth/logout').set(CLIENT).send({})).status).toBe(200);
});

test('signing in again replaces the old session (no session fixation)', async () => {
    const first = cookiePair(await adminLogin());
    const second = await request(app).post('/login').set('Cookie', first).set(CLIENT)
        .send({ username: process.env.ADMIN_EMAIL, password: process.env.TEST_ADMIN_PASSWORD, role: 'admin' });
    expect(cookiePair(second)).not.toBe(first);
    expect((await me(first)).status).toBe(401);
    expect((await me(cookiePair(second))).status).toBe(200);
});

test('30 minutes without use ends the session; use keeps it going', async () => {
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    const pair = cookiePair(await adminLogin());
    clock.mockReturnValue(start + 29 * 60 * 1000);
    expect((await me(pair)).status).toBe(200);
    clock.mockReturnValue(start + 58 * 60 * 1000); // 29 minutes after the last use
    expect((await me(pair)).status).toBe(200);
    clock.mockReturnValue(start + 88 * 60 * 1000 + 1000); // just over 30 minutes after the last use
    expect((await me(pair)).status).toBe(401);
});

test('8 hours ends the session even when it is used all the time', async () => {
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    const pair = cookiePair(await adminLogin());
    for (let minutes = 20; minutes < 8 * 60; minutes += 20) {
        clock.mockReturnValue(start + minutes * 60 * 1000);
        expect((await me(pair)).status).toBe(200);
    }
    clock.mockReturnValue(start + 8 * 60 * 60 * 1000 + 1000);
    expect((await me(pair)).status).toBe(401);
});

test('a session ID in a URL is not accepted', async () => {
    const pair = cookiePair(await adminLogin());
    const id = pair.split('=')[1];
    const res = await request(app).get(`/api/internships/test-1/letter?token=${encodeURIComponent(id)}`);
    expect(res.status).toBe(401);
});

test('live updates (Socket.IO) accept the cookie, and stop after sign-out', async () => {
    const pair = cookiePair(await adminLogin());
    const attempt = () => new Promise((resolve) => {
        const socket = connect(url, { extraHeaders: { Cookie: pair }, transports: ['polling'], reconnection: false, timeout: 5000 });
        socket.on('connect', () => { socket.close(); resolve('connected'); });
        socket.on('connect_error', (err) => { socket.close(); resolve(err.message); });
    });
    expect(await attempt()).toBe('connected');
    await request(app).post('/api/auth/logout').set('Cookie', pair).set(CLIENT).send({});
    expect(await attempt()).toBe('AUTH_REQUIRED');
});
