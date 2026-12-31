// Finding F37: security headers on every response, an Origin check on requests that change
// data, and rate limits on costly routes. No outside script on the driver page.
'use strict';
const crypto = require('crypto');
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');
const { securityHeaders } = require('../securityHeaders');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
afterEach(() => jest.restoreAllMocks());

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const otherAdmin = issueToken({ sub: 'other-admin@example.test', role: 'admin', name: 'other-admin@example.test' }).token;

describe('headers', () => {
    test('API answers carry the security headers, also when refused', async () => {
        for (const res of [await request(app).get('/api/health'), await request(app).get('/api/vehicle/test-1')]) {
            expect(res.headers['x-content-type-options']).toBe('nosniff');
            expect(res.headers['x-frame-options']).toBe('DENY');
            expect(res.headers['content-security-policy']).toMatch(/default-src 'none'/);
            expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
            expect(res.headers['referrer-policy']).toBe('no-referrer');
            expect(res.headers['cache-control']).toMatch(/no-store/);
            expect(res.headers['x-powered-by']).toBeUndefined();
        }
    });

    test('the internship letter may be shown inside the app, and nowhere else', async () => {
        const res = await request(app).get('/api/internships/test-1/letter');
        expect(res.headers['x-frame-options']).toBeUndefined();
        expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'self' http:\/\/localhost:3000/);
        expect(res.headers['content-security-policy']).not.toMatch(/\*/);
        expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    test('HSTS is sent on HTTPS requests', () => {
        const headers = {};
        const res = { setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, removeHeader: () => {} };
        securityHeaders({ secure: true, path: '/api/health' }, res, () => {});
        expect(headers['strict-transport-security']).toMatch(/max-age=\d{7,}/);
        const plain = {};
        securityHeaders({ secure: false, path: '/api/health' }, { setHeader: (k, v) => { plain[k.toLowerCase()] = v; }, removeHeader: () => {} }, () => {});
        expect(plain['strict-transport-security']).toBeUndefined();
    });

    test('the driver page runs only its own scripts: no outside script, inline script allowed by hash', async () => {
        const res = await request(app).get('/driver-app');
        expect(res.status).toBe(200);
        expect(res.text).not.toMatch(/<script[^>]+src="https?:\/\//);
        expect(res.text).toMatch(/<script src="\/socket\.io\/socket\.io\.min\.js"><\/script>/);
        const csp = res.headers['content-security-policy'];
        expect(csp).toMatch(/script-src 'self' 'sha256-/);
        expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
        expect(csp).toMatch(/frame-ancestors 'none'/);
        const inline = [...res.text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
        expect(inline.length).toBe(1);
        const hash = crypto.createHash('sha256').update(inline[0]).digest('base64');
        expect(csp).toContain(`'sha256-${hash}'`);
    });

    test('the Socket.IO client file is served by this server', async () => {
        const res = await request(server).get('/socket.io/socket.io.min.js'); // answered by Socket.IO, before Express
        expect(res.status).toBe(200);
    });
});

describe('Origin check on changes', () => {
    const login = (origin) => {
        const r = request(app).post('/login').send({ username: 'x', password: 'y', role: 'admin' });
        return origin ? r.set('Origin', origin) : r;
    };
    test('a change sent from another site is refused', async () => {
        const res = await login('https://evil.example');
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('ORIGIN_REFUSED');
    });
    test('the app\'s own sites, the server itself, and clients without Origin (GPS devices) are let through', async () => {
        for (const origin of ['http://localhost:3000', null]) expect((await login(origin)).status).toBe(401);
        const self = await request(app).post('/login').set('Host', 'tms.example.test:5000').set('Origin', 'http://tms.example.test:5000')
            .send({ username: 'x', password: 'y', role: 'admin' });
        expect(self.status).toBe(401);
    });
    test('reading is not affected', async () => {
        expect((await request(app).get('/api/health').set('Origin', 'https://evil.example')).status).toBe(200);
    });
});

describe('rate limits', () => {
    beforeEach(() => {
        const { pool } = fakePool(() => [[]]);
        app.locals.connection = pool;
    });

    test('a costly route (fee import) allows 10 a minute per user, then 429; another user is not affected', async () => {
        const start = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(start);
        const imp = (token) => request(app).post('/api/bus-fees/bulk-import').set('Authorization', `Bearer ${token}`).send({});
        for (let i = 0; i < 10; i++) expect((await imp(adminToken)).status).not.toBe(429);
        const limited = await imp(adminToken);
        expect(limited.status).toBe(429);
        expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
        expect((await imp(otherAdmin)).status).not.toBe(429);
        Date.now.mockReturnValue(start + 61 * 1000);
        expect((await imp(adminToken)).status).not.toBe(429);
    });

    test('GPS devices (no sign-in) are limited per address', async () => {
        const send = () => request(app).post('/api/updateDeviceLocation').send({});
        let last;
        for (let i = 0; i < 121; i++) last = await send();
        expect(last.status).toBe(429);
    });
});
