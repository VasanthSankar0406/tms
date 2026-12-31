// Finding F13 (body size): JSON bodies are limited to 100 KB, except the import routes that
// send spreadsheet rows (10 MB). Bad or oversized bodies get a short JSON answer, never an
// HTML error page with a stack trace.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
beforeEach(() => { app.locals.connection = fakePool(() => [[]]).pool; });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const post = (path, body) => request(app).post(path).set('Authorization', `Bearer ${adminToken}`).set('Content-Type', 'application/json').send(body);
const padded = (bytes) => JSON.stringify({ remarks: 'x'.repeat(bytes) });

test('an ordinary route refuses a body over 100 KB with a short JSON answer', async () => {
    const res = await post('/api/bus-washing', padded(150 * 1024));
    expect(res.status).toBe(413);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toEqual({ success: false, message: 'The request is too large.', code: 'TOO_LARGE' });
});

test('an ordinary route still takes a normal body', async () => {
    const res = await post('/api/bus-washing', padded(50 * 1024));
    expect(res.status).not.toBe(413);
});

test.each(['/importTravellers', '/api/bus-fees/reconcile-paid-list', '/api/bus-fees/bulk-import'])(
    '%s takes a large import (2 MB)', async (path) => {
        const res = await post(path, padded(2 * 1024 * 1024));
        expect(res.status).not.toBe(413);
    }
);

test('malformed JSON gets a short JSON answer, no stack trace', async () => {
    const res = await post('/api/bus-washing', '{"broken": ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, message: 'The request could not be read.', code: 'BAD_REQUEST' });
    expect(res.text).not.toMatch(/at .*\.js:\d+/);
});
