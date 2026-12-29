// Finding F2 / section 6 test 2: wrong role is refused on every restricted route.
// Route list read from the live router, so new routes are covered automatically.
'use strict';
const request = require('supertest');
const { loadApp, listRoutes, samplePath } = require('./helpers/app');
const { issueToken, isPublicRoute } = require('../authToken');
const { POLICY, rolesFor } = require('../accessPolicy');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const driverToken = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;
const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;

const unique = (list) => [...new Map(list.map((r) => [`${r.method} ${r.path}`, r])).values()];
const routes = unique(listRoutes(app));
const isPublic = (r) => isPublicRoute({ method: r.method, path: samplePath(r.path) });
const restricted = routes.filter((r) => !isPublic(r));
const key = (r) => `${r.method} ${r.path}`;
// The policy refuses with this exact body; a route's own record check (e.g. 'only your own data') is a different answer.
const refusedByPolicy = (res) => res.status === 403 && res.body && res.body.message === 'You do not have access to this.';

test('every non-public route has a policy entry, and every entry is a real route', () => {
    const missing = restricted.filter((r) => !POLICY.has(key(r))).map(key);
    const stale = [...POLICY.keys()].filter((k) => !routes.some((r) => key(r) === k));
    expect(missing).toEqual([]);
    expect(stale).toEqual([]);
});

test('each route resolves to its own policy entry (no overlapping patterns)', () => {
    const wrong = restricted.filter((r) => rolesFor(r.method, samplePath(r.path)) !== POLICY.get(key(r))).map(key);
    expect(wrong).toEqual([]);
});

const adminOnly = restricted.filter((r) => POLICY.get(key(r)) && !POLICY.get(key(r)).includes('driver'));
const driverAllowed = restricted.filter((r) => POLICY.get(key(r)) && POLICY.get(key(r)).includes('driver'));

test('there are admin-only and driver routes to check', () => {
    expect(adminOnly.length).toBeGreaterThan(100);
    expect(driverAllowed.length).toBeGreaterThan(20);
});

test.each(adminOnly.map((r) => [r.method, r.path]))('driver -> %s %s is refused with 403', async (method, path) => {
    const res = await request(app)[method.toLowerCase()](samplePath(path)).set('Authorization', `Bearer ${driverToken}`);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ success: false, message: 'You do not have access to this.' });
});

test.each(driverAllowed.map((r) => [r.method, r.path]))('driver -> %s %s is not refused by role', async (method, path) => {
    const res = await request(app)[method.toLowerCase()](samplePath(path)).set('Authorization', `Bearer ${driverToken}`);
    expect(refusedByPolicy(res)).toBe(false);
});

const adminAllowed = restricted.filter((r) => POLICY.get(key(r)) && POLICY.get(key(r)).includes('admin'));
const driverOnly = restricted.filter((r) => POLICY.get(key(r)) && !POLICY.get(key(r)).includes('admin'));

test.each(adminAllowed.map((r) => [r.method, r.path]))('admin -> %s %s is not refused by role', async (method, path) => {
    const res = await request(app)[method.toLowerCase()](samplePath(path)).set('Authorization', `Bearer ${adminToken}`);
    expect(refusedByPolicy(res)).toBe(false);
});

// Driver-only routes (e.g. a driver changing their own password, finding F3) refuse the admin.
test('driver-only routes are exactly the expected ones', () => {
    expect(driverOnly.map(key)).toEqual(['POST /api/auth/change-password']);
});
test.each(driverOnly.map((r) => [r.method, r.path]))('admin -> %s %s is refused with 403', async (method, path) => {
    const res = await request(app)[method.toLowerCase()](samplePath(path)).set('Authorization', `Bearer ${adminToken}`);
    expect(refusedByPolicy(res)).toBe(true);
});

test('an unknown route is refused for a signed-in user (default deny)', async () => {
    const res = await request(app).get('/api/not-a-real-route').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(403);
});

test('a signed-in user can still read the public privacy notice', async () => {
    const res = await request(app).get('/api/privacy/notice').set('Authorization', `Bearer ${driverToken}`);
    expect(res.status).not.toBe(403);
});
