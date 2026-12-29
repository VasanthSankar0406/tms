// Finding F29 / owner decision Q7 (2026-12-29): the trip simulator
// (POST /api/delay-monitoring/simulate-step) moves a bus along its route for testing.
// It must be refused unless the server setting ENABLE_TRIP_SIMULATOR=true is on.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); delete process.env.ENABLE_TRIP_SIMULATOR; });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const driverToken = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;
const ME = { staffcode: 'TEST-D01', vehicleid: 'TEST-BUS-01', routeid: 'TEST-R1' };
const TRIP = { trip_id: 'TEST-TRIP-MINE', vehicle_id: ME.vehicleid, driver_id: ME.staffcode, route_id: ME.routeid, status: 'active' };

function useDatabase() {
    const writes = [];
    const { pool } = fakePool((sql, params) => {
        if (/FROM driver d LEFT JOIN vehicle v/.test(sql)) return [[ME]];
        if (/FROM bus_trips WHERE trip_id = \?/.test(sql)) return [[TRIP]];
        if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) { writes.push(sql); return [{ affectedRows: 1, insertId: 1 }]; }
        return [[]];
    });
    app.locals.connection = pool;
    return writes;
}
const simulate = (token) => request(app).post('/api/delay-monitoring/simulate-step')
    .set('Authorization', `Bearer ${token}`).send({ trip_id: TRIP.trip_id, latitude: 9.1, longitude: 77.1 });
const OFF = { success: false, message: 'The trip simulator is turned off on this server.' };

describe('with the setting off (default)', () => {
    beforeEach(() => { process.env.ENABLE_TRIP_SIMULATOR = ''; });
    test.each([['driver', driverToken], ['admin', adminToken]])('%s is refused and nothing is written', async (_who, token) => {
        const writes = useDatabase();
        const res = await simulate(token);
        expect(res.status).toBe(404);
        expect(res.body).toEqual(OFF);
        expect(writes).toEqual([]);
    });
    test('any value other than "true" keeps it off', async () => {
        process.env.ENABLE_TRIP_SIMULATOR = '1';
        useDatabase();
        expect((await simulate(adminToken)).body).toEqual(OFF);
    });
});

describe('with ENABLE_TRIP_SIMULATOR=true (development only)', () => {
    beforeEach(() => { process.env.ENABLE_TRIP_SIMULATOR = 'true'; });
    test('a driver can simulate their own trip', async () => {
        useDatabase();
        const res = await simulate(driverToken);
        expect(res.body).not.toEqual(OFF);
        expect(res.status).not.toBe(403);
    });
});
