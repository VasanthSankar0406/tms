// Express 4 does not catch a failure in an async route handler, so the request never gets an
// answer (found with the privacy breach dates, F13). asyncErrors.js passes such failures to
// the error handler: the request gets a 500 JSON answer and the failure is logged.
'use strict';
const express = require('express');
const request = require('supertest');
require('../asyncErrors');

afterEach(() => jest.restoreAllMocks());

function appWith(handler) {
    const app = express();
    const router = express.Router();
    router.get('/x', handler);
    app.use(router);
    app.use((err, req, res, next) => res.status(500).json({ success: false, message: 'handled', error: err.message })); // eslint-disable-line no-unused-vars
    return app;
}

test('a failing async handler gets an answer instead of hanging', async () => {
    const res = await request(appWith(async () => { throw new Error('test: async failure'); })).get('/x').timeout(3000);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, message: 'handled', error: 'test: async failure' });
});

test('a normal async handler is unchanged', async () => {
    const res = await request(appWith(async (req, res) => { res.json({ ok: true }); })).get('/x');
    expect(res.body).toEqual({ ok: true });
});

test('the real app loads it', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
    expect(source).toMatch(/require\('\.\/asyncErrors'\)/);
});
