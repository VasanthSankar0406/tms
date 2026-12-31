// Section 6, test 1: every non-public route refuses a request without sign-in,
// before touching the database. The route list is read from the live router,
// so a route added later is covered automatically.
'use strict';
const request = require('supertest');
const { loadApp, listRoutes, samplePath } = require('./helpers/app');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

// Routes that are public on purpose, with the reason (S7).
const PUBLIC = new Map([
    ['POST /login', 'sign-in itself'],
    ['POST /api/auth/logout', 'sign-out ends only the caller\'s own session, also after it expired (finding F5)'],
    ['GET /api/health', 'health check for the server operator'],
    ['GET /api/privacy/notice', 'privacy notice must be readable before sign-in (DPDP)'],
    ['GET /driver-app', 'static driver page; it signs in through POST /login'],
    ['POST /api/registerDevice', 'GPS hardware (finding F4: needs its own device check)'],
    ['POST /api/updateDeviceLocation', 'GPS hardware (finding F4: needs its own device check)'],
]);

const routes = listRoutes(app);

test('the router has routes to check', () => {
    expect(routes.length).toBeGreaterThan(100);
});

test('only the intended routes are public', async () => {
    const open = [];
    for (const r of routes) {
        const res = await request(app)[r.method.toLowerCase()](samplePath(r.path));
        if (res.status !== 401) open.push(`${r.method} ${r.path}`);
    }
    expect(open.sort()).toEqual([...PUBLIC.keys()].filter((k) => routes.some((r) => `${r.method} ${r.path}` === k)).sort());
});

test.each(routes.filter((r) => !PUBLIC.has(`${r.method} ${r.path}`)).map((r) => [r.method, r.path]))(
    '%s %s without sign-in -> 401, no data',
    async (method, path) => {
        const res = await request(app)[method.toLowerCase()](samplePath(path));
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ success: false, message: 'Please log in again.', code: 'AUTH_REQUIRED' });
    }
);

test('a forged or expired token is refused', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', 'Bearer eyJzdWIiOiJ4In0.forged');
    expect(res.status).toBe(401);
});
