// Findings F8, F22, F29, F32, F33 (section 6 test 3: a user cannot read or change
// another person's record by changing an ID). A signed-in driver may only use their own
// staff code, their own bus (as recorded now in the driver table, not as remembered in
// the token) and trips of their own bus. Admins are not limited by these checks.
'use strict';
jest.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: async () => { throw new Error('test: no mail'); } }) }));
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');
const { POLICY } = require('../accessPolicy');
const { DRIVER_SCOPE } = require('../driverScope');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

// Invented people and buses only.
const ME = { staffcode: 'TEST-D01', vehicleid: 'TEST-BUS-01', routeid: 'TEST-R1' };
const OTHER = { staffcode: 'TEST-D02', vehicleid: 'TEST-BUS-02', routeid: 'TEST-R2' };
const TRIPS = {
    'TEST-TRIP-MINE': { trip_id: 'TEST-TRIP-MINE', vehicle_id: ME.vehicleid, driver_id: ME.staffcode, status: 'active', route_id: ME.routeid },
    'TEST-TRIP-OTHER': { trip_id: 'TEST-TRIP-OTHER', vehicle_id: OTHER.vehicleid, driver_id: OTHER.staffcode, status: 'active', route_id: OTHER.routeid }
};

// The token still says TEST-BUS-01 even in the "moved" test, where the table says otherwise.
const driverToken = issueToken({ sub: ME.staffcode, role: 'driver', name: 'Test Driver One', vehicleId: ME.vehicleid }).token;
const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;

let current; // { pool, events, writes }
function useDatabase({ driverRow = ME } = {}) {
    const writes = [];
    const { pool, events } = fakePool((sql, params) => {
        if (/FROM driver d\s+LEFT JOIN vehicle v ON v\.vehicleid = d\.vehicleid\s+WHERE d\.staffcode = \? LIMIT 1/.test(sql)) {
            return [driverRow && params[0] === driverRow.staffcode ? [driverRow] : []];
        }
        if (/SELECT trip_id, vehicle_id, driver_id FROM bus_trips WHERE trip_id = \?/.test(sql)) {
            return [TRIPS[params[0]] ? [TRIPS[params[0]]] : []];
        }
        // The activity log entry (auditLog.js, F14) is checked in tests/audit-log.test.js, not counted here.
        if (/^\s*INSERT INTO audit_log/.test(sql)) return [{ affectedRows: 1, insertId: 1 }];
        if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) { writes.push({ sql, params }); return [{ affectedRows: 1, insertId: 1 }]; }
        return [[]];
    });
    app.locals.connection = pool;
    current = { pool, events, writes };
    return current;
}

const SCOPE_MESSAGE = 'You can only use your own records.';
const refusedByScope = (res) => res.status === 403 && res.body && res.body.message === SCOPE_MESSAGE;
const send = (token, method, path, body) => {
    const r = request(app)[method.toLowerCase()](path).set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
};

// [method, path for another person's record, path for the driver's own record, body (other), body (own)]
const CASES = [
    ['GET', `/api/driver/${OTHER.vehicleid}`, `/api/driver/${ME.vehicleid}`],
    ['PUT', `/api/driver/${OTHER.vehicleid}`, `/api/driver/${ME.vehicleid}`, { staffname: 'X', mobileno: '0000000000' }, { staffname: 'X', mobileno: '0000000000' }],
    ['GET', `/api/vehicle/${OTHER.vehicleid}`, `/api/vehicle/${ME.vehicleid}`],
    ['GET', `/getDriverLeaveRequests/${OTHER.staffcode}`, `/getDriverLeaveRequests/${ME.staffcode}`],
    ['GET', `/getDriverQueriesByStaffcode/${OTHER.staffcode}`, `/getDriverQueriesByStaffcode/${ME.staffcode}`],
    ['GET', `/api/trip/active/${OTHER.vehicleid}`, `/api/trip/active/${ME.vehicleid}`],
    ['GET', `/api/trip/active/${OTHER.staffcode}`, `/api/trip/active/${ME.staffcode}`],
    ['GET', `/api/emergency-alerts/driver/${OTHER.staffcode}`, `/api/emergency-alerts/driver/${ME.staffcode}`],
    ['GET', `/api/driver-assigned-trip/${OTHER.vehicleid}`, `/api/driver-assigned-trip/${ME.vehicleid}`],
    ['GET', '/api/delay-monitoring/trip/TEST-TRIP-OTHER', '/api/delay-monitoring/trip/TEST-TRIP-MINE'],
    ['POST', '/submitLeaveRequest', '/submitLeaveRequest',
        { staffcode: OTHER.staffcode, reason: 'test', leaveDate: '2027-01-05' }, { staffcode: ME.staffcode, reason: 'test', leaveDate: '2027-01-05' }],
    ['POST', '/submitDriverQuery', '/submitDriverQuery', { staffcode: OTHER.staffcode, queryText: 'test' }, { staffcode: ME.staffcode, queryText: 'test' }],
    ['POST', '/submitStudentCount', '/submitStudentCount',
        { vehicleid: OTHER.vehicleid, attendance_date: '2027-01-05', student_count: 3, marked_by: ME.staffcode },
        { vehicleid: ME.vehicleid, attendance_date: '2027-01-05', student_count: 3, marked_by: ME.staffcode }],
    ['POST', '/submitStudentCount', '/submitStudentCount',
        { vehicleid: ME.vehicleid, attendance_date: '2027-01-05', student_count: 3, marked_by: OTHER.staffcode },
        { vehicleid: ME.vehicleid, attendance_date: '2027-01-05', student_count: 3, marked_by: ME.staffcode }],
    ['POST', '/api/trip/start', '/api/trip/start', { vehicle_id: OTHER.vehicleid, driver_id: ME.staffcode }, { vehicle_id: ME.vehicleid, driver_id: ME.staffcode }],
    ['POST', '/api/trip/start', '/api/trip/start', { vehicle_id: ME.vehicleid, driver_id: OTHER.staffcode }, { vehicle_id: ME.vehicleid, driver_id: ME.staffcode }],
    ['POST', '/api/trip/end', '/api/trip/end', { trip_id: 'TEST-TRIP-OTHER' }, { trip_id: 'TEST-TRIP-MINE' }],
    ['POST', '/api/trip/gps-update', '/api/trip/gps-update',
        { trip_id: 'TEST-TRIP-OTHER', vehicle_id: ME.vehicleid, latitude: 9.1, longitude: 77.1 }, { trip_id: 'TEST-TRIP-MINE', vehicle_id: ME.vehicleid, latitude: 9.1, longitude: 77.1 }],
    ['POST', '/api/trip/gps-update', '/api/trip/gps-update',
        { trip_id: null, vehicle_id: OTHER.vehicleid, latitude: 9.1, longitude: 77.1 }, { trip_id: null, vehicle_id: ME.vehicleid, latitude: 9.1, longitude: 77.1 }],
    ['POST', '/api/delay-monitoring/simulate-step', '/api/delay-monitoring/simulate-step', { trip_id: 'TEST-TRIP-OTHER' }, { trip_id: 'TEST-TRIP-MINE' }],
    ['GET', `/api/internships/on-duty?routeid=${OTHER.routeid}`, `/api/internships/on-duty?routeid=${ME.routeid}`]
];

describe.each(CASES)('%s %s', (method, otherPath, ownPath, otherBody, ownBody) => {
    test('a driver is refused for another driver\'s record, and nothing is written', async () => {
        useDatabase();
        const res = await send(driverToken, method, otherPath, otherBody);
        expect(refusedByScope(res)).toBe(true);
        expect(current.writes).toEqual([]);
    });
    test('a driver can use their own record', async () => {
        useDatabase();
        const res = await send(driverToken, method, ownPath, ownBody);
        expect(refusedByScope(res)).toBe(false);
        expect(res.status).not.toBe(403);
    });
    test('an admin is not limited by the driver check', async () => {
        useDatabase();
        const res = await send(adminToken, method, otherPath, otherBody);
        expect(refusedByScope(res)).toBe(false);
    });
});

describe('identity comes from the session, not the request', () => {
    test('leave request without a staff code is filed for the signed-in driver', async () => {
        useDatabase();
        const res = await send(driverToken, 'POST', '/submitLeaveRequest', { reason: 'test', leaveDate: '2027-01-05' });
        expect(res.status).toBe(200);
        expect(current.writes).toHaveLength(1);
        expect(current.writes[0].params[0]).toBe(ME.staffcode);
    });

    test('driver query without a staff code is filed for the signed-in driver', async () => {
        useDatabase();
        const res = await send(driverToken, 'POST', '/submitDriverQuery', { queryText: 'test' });
        expect(res.status).toBe(200);
        expect(current.writes[0].params[0]).toBe(ME.staffcode);
    });

    test('GPS without trip or bus is recorded for the driver\'s own bus', async () => {
        useDatabase();
        const res = await send(driverToken, 'POST', '/api/trip/gps-update', { latitude: 9.1, longitude: 77.1 });
        expect(refusedByScope(res)).toBe(false);
        const busWrites = current.writes.filter((w) => /bus_location/.test(w.sql));
        expect(busWrites.every((w) => w.params[0] === ME.vehicleid)).toBe(true);
    });

    test('a driver moved to another bus is checked against the bus in the driver table, not the token', async () => {
        useDatabase({ driverRow: { ...ME, vehicleid: 'TEST-BUS-09', routeid: 'TEST-R9' } });
        const old = await send(driverToken, 'GET', `/api/vehicle/${ME.vehicleid}`);
        expect(refusedByScope(old)).toBe(true);
        useDatabase({ driverRow: { ...ME, vehicleid: 'TEST-BUS-09', routeid: 'TEST-R9' } });
        const now = await send(driverToken, 'GET', '/api/vehicle/TEST-BUS-09');
        expect(refusedByScope(now)).toBe(false);
    });

    test('a driver whose record was removed cannot use driver routes', async () => {
        useDatabase({ driverRow: null });
        const res = await send(driverToken, 'GET', `/api/vehicle/${ME.vehicleid}`);
        expect(res.status).toBe(403);
        expect(res.body.message).toBe('Your driver record was not found. Please contact the transport office.');
    });

    test('a trip ID that does not exist is refused for a driver', async () => {
        useDatabase();
        const res = await send(driverToken, 'POST', '/api/trip/end', { trip_id: 'TEST-TRIP-NONE' });
        expect(refusedByScope(res)).toBe(true);
    });
});

test('every route a driver may use has a decided driver check', () => {
    const driverRoutes = [...POLICY.entries()].filter(([, roles]) => roles.includes('driver')).map(([key]) => key);
    const missing = driverRoutes.filter((key) => !DRIVER_SCOPE.has(key));
    const stale = [...DRIVER_SCOPE.keys()].filter((key) => !driverRoutes.includes(key));
    expect(missing).toEqual([]);
    expect(stale).toEqual([]);
});
