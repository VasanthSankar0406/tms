// Finding F36: some routes sent the database's own error text to the browser (table names,
// columns, server details). Now the browser gets a fixed message and the detail goes to the
// server log only. Messages the route writes itself for the person (e.g. "Route was not found")
// are still shown.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
afterEach(() => jest.restoreAllMocks());

const admin = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const SECRET = 'Unknown column tms_internal.secret_col in field list at 10.0.0.99';
const useDatabase = (respond) => { app.locals.connection = fakePool(respond).pool; };
const failing = () => { throw Object.assign(new Error(SECRET), { code: 'ER_BAD_FIELD_ERROR', sqlMessage: SECRET }); };

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));

describe('PUT /api/bus-route-fees/:routeid', () => {
    const put = (body) => request(app).put('/api/bus-route-fees/TEST-R1').set('Authorization', `Bearer ${admin}`).send(body);

    test('a database failure answers with a fixed message, not the database text', async () => {
        useDatabase(failing);
        const res = await put({ fee_amount: 1000 });
        expect(res.status).toBe(500);
        expect(JSON.stringify(res.body)).not.toContain('secret_col');
        expect(JSON.stringify(res.body)).not.toContain('10.0.0.99');
    });

    test('a route that does not exist is still explained to the person', async () => {
        useDatabase((sql) => (/FROM route WHERE routeid/.test(sql) ? [[]] : [[]]));
        const res = await put({ fee_amount: 1000 });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Route was not found');
    });
});

test('privacy export: a part that cannot be read is marked, without the database text', async () => {
    useDatabase((sql) => (/app_records/.test(sql) ? [[]] : failing()));
    const res = await request(app).get('/api/privacy/export/driver/TEST-D01').set('Authorization', `Bearer ${admin}`);
    expect(res.status).toBe(200);
    expect(res.body.queries).toEqual({ unavailable: expect.any(String) });
    expect(JSON.stringify(res.body)).not.toContain('secret_col');
});
