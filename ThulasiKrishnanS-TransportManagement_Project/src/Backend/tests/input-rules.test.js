// Finding F13: data-changing routes checked only that fields were present. Now each route's
// fields are checked for type, length, range, format and allowed values (inputRules.js), and
// realistic form values still pass. Invented data only.
'use strict';
const request = require('supertest');
const { loadApp, listRoutes, samplePath } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');
const { RULES } = require('../inputRules');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
beforeEach(() => { app.locals.connection = fakePool(() => [[]]).pool; });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const MULTIPART = new Set(['POST /addDriver', 'PUT /updateDriver/:staffcode', 'PUT /api/driver/:vehicleid']);

// Routes that change data and check their input themselves (or take none), with the reason.
const OWN_CHECKS = new Map([
    ['POST /login', 'routes/auth.js'], ['POST /api/auth/logout', 'takes no input'],
    ['POST /api/drivers/:staffcode/password', 'takes no input'], ['POST /api/auth/change-password', 'driverCredentials.js'],
    ['POST /addTraveller', 'checked after normalising the record (travellerProblem)'],
    ['PUT /updateTraveller/:rollno', 'checked after normalising the record (travellerProblem)'],
    ['POST /importTravellers', 'each row checked after normalising (travellerProblem)'],
    ['PUT /approveLeaveRequest/:id', 'routes/route.js (F9)'],
    ['PUT /api/maintenance/:id', 'fieldRules.js (F20)'], ['PUT /api/breakdown-history/:id', 'fieldRules.js (F20)'],
    ['PUT /api/bus-washing/:id', 'fieldRules.js (F20)'],
    ['POST /api/bus-fees/pay', 'routes/feesAndFleet.js (F17)'], ['POST /api/bus-fees/reconcile-paid-list', 'routes/feesAndFleet.js (F18)'],
    ['POST /api/bus-fees/bulk-import', 'routes/feesAndFleet.js (F18)'], ['POST /api/bus-fees/send-reminder', 'routes/feesAndFleet.js'],
    ['POST /api/emergency-alerts', 'routes/emergencyRoute.js'], ['PUT /api/emergency-alerts/:id/status', 'routes/emergencyRoute.js'],
    ['PUT /api/delay-monitoring/notification/:id/read', 'takes no input'],
    ['POST /api/delay-monitoring/simulate-step', 'development only (F29)'],
    ['POST /api/internships', 'routes/internships.js'], ['PUT /api/internships/:id', 'routes/internships.js'],
    ['PUT /api/privacy/settings', 'routes/privacy.js'], ['POST /api/privacy/consent/me', 'routes/privacy.js'],
    ['PUT /api/privacy/consents/:kind/:id', 'routes/privacy.js'], ['POST /api/privacy/requests', 'routes/privacy.js'],
    ['PUT /api/privacy/requests/:id', 'routes/privacy.js'], ['POST /api/privacy/breaches', 'routes/privacy.js'],
    ['PUT /api/privacy/breaches/:id', 'routes/privacy.js']
]);

test('every data-changing route has input rules or is listed with its own checks', () => {
    const missing = listRoutes(app)
        .filter((r) => !['GET', 'DELETE'].includes(r.method))
        .map((r) => `${r.method} ${r.path}`)
        .filter((k) => !RULES[k] && !OWN_CHECKS.has(k));
    expect(missing).toEqual([]);
});

const call = (key, body) => {
    const [method, path] = key.split(' ');
    let r = request(app)[method.toLowerCase()](samplePath(path)).set('Authorization', `Bearer ${adminToken}`);
    if (MULTIPART.has(key)) {
        for (const [k, v] of Object.entries(body)) r = r.field(k, typeof v === 'string' ? v : JSON.stringify(v));
        return r;
    }
    return r.send(body);
};

// Any field given an object instead of a value is refused, naming the field.
const fieldCases = Object.entries(RULES).filter(([key]) => !MULTIPART.has(key))
    .flatMap(([key, rules]) => Object.keys(rules).map((field) => [key, field]));
test.each(fieldCases)('%s refuses a wrong kind of value in %s', async (key, field) => {
    const res = await call(key, { [field]: { $gt: '' } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_INPUT');
    expect(res.body.message).toContain(field);
});

const SPECIFIC = [
    ['POST /addRoute', { totalStages: -1 }, 'totalStages'],
    ['POST /addRoute', { totalStages: 2.5 }, 'totalStages'],
    ['POST /addRoute', { totalDistance: 'far' }, 'totalDistance'],
    ['POST /addRoute', { routeName: 'x'.repeat(256) }, 'routeName'],
    ['POST /addVehicle', { seatCapacity: 'many' }, 'seatCapacity'],
    ['POST /addVehicle', { registrationDate: '2026-02-30' }, 'registrationDate'],
    ['POST /addVehicle', { purchaseDate: 'yesterday' }, 'purchaseDate'],
    ['POST /addStage', { arrivalTime: '25:00' }, 'arrivalTime'],
    ['POST /addStage', { fee: -5 }, 'fee'],
    ['POST /addStage', { routeId: 'R1; DROP TABLE route' }, 'routeId'],
    ['PUT /updateDriverQueryStatus/:id', { status: 'whatever' }, 'status'],
    ['POST /updateLocation', { latitude: 999 }, 'latitude'],
    ['POST /api/updateDeviceLocation', { longitude: -181 }, 'longitude'],
    ['POST /markAttendance', { attendanceData: [{ rollno: 'TEST-S01', status: 'maybe' }] }, 'status'],
    ['POST /markAttendance', { attendanceData: Array.from({ length: 1001 }, (_, i) => ({ rollno: `S${i}`, status: 'present' })) }, 'attendanceData'],
    ['POST /submitStudentCount', { student_count: 9999 }, 'student_count'],
    ['PUT /api/complaints/:id', { status: 'Closed forever' }, 'status'],
    ['POST /addDriver', { mobileno: 'call me' }, 'mobileno'],
    ['POST /addDriver', { email: 'not-an-email' }, 'email'],
    ['PUT /updateDriver/:staffcode', { staffname: 'x'.repeat(256) }, 'staffname'],
    ['PUT /api/driver/:vehicleid', { pincode: 'ABC' }, 'pincode'],
    ['PUT /updateDriver/:staffcode', { driver_type: 'contractor' }, 'driver_type']
];
test.each(SPECIFIC)('%s refuses %j', async (key, body, field) => {
    const res = await call(key, body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_INPUT');
    expect(res.body.message).toContain(field);
});

// Realistic values from the screens pass the checks (the route may still answer something else).
const VALID = [
    ['POST /addRoute', { routeId: 'R12', routeName: 'Test Route', city: 'Test City', totalStages: '12', totalDistance: '35.5' }],
    ['PUT /updateRoute/:routeid', { routeid: 'R12', routename: 'Test Route', city: 'Test City', totalstages: 12, totaldistance: 35.5 }],
    ['POST /addVehicle', { vehicleId: '12', vehicleType: 'A/C', seatCapacity: '52', registrationNo: 'TN 00 AB 0000', routeId: 'R12', registrationDate: '2024-01-31', purchaseDate: '2023-12-01', vendorId: 'V-1', rcNo: 'RC/001', registrationPlace: 'Test City' }],
    ['PUT /updateVehicle/:vehicleid', { vehicletype: 'Non-A/C', seatcapacity: 40, registrationno: 'TN 00 AB 0001', routeid: 'R12', registrationdate: '2024-01-31T00:00:00.000Z', purchasedate: '', vendorid: 'V-1', rcno: 'RC/2', registrationplace: 'Test City' }],
    ['POST /addPermit', { vehicleId: '12', permitNo: 'P-1', permitType: 'All India', issueDate: '2026-01-01', expiryDate: '2027-01-01', status: 'Expiring Soon' }],
    ['POST /addStage', { stageId: 'S1', stageName: 'Test Stop', city: 'Test City', routeId: 'R12', arrivalTime: '07:45', departureTime: '07:47:30', fee: '15000' }],
    ['POST /markAttendance', { markedBy: 'TEST-D01', attendanceData: [{ rollno: 'TEST-S01', status: 'present' }, { rollno: 'TEST-S02', status: 'absent' }, { rollno: 'TEST-S03', status: 'on_duty' }] }],
    ['POST /api/trip/gps-update', { trip_id: 17, vehicle_id: '12', latitude: 9.15, longitude: 77.85, speed: 0, accuracy: 10, heading: 359.5 }],
    ['PUT /api/complaints/:id', { status: 'In Progress', admin_response: 'Looking into it' }],
    ['POST /api/bus-seating/allocate', { vehicleid: '12', seat_no: 'A1', traveller_id: 7 }],
    ['POST /addDriver', { staffcode: 'TEST-D09', staffname: 'Test Driver', vehicleid: '12', doorno: '1/2A', streetname: 'Test Street', city: 'Test City', state: 'Test State', pincode: '600 000', mobileno: '+91 90000-00000', email: 'test.driver@example.test', driver_type: 'Permanent' }]
];
test.each(VALID)('%s accepts realistic form values', async (key, body) => {
    const res = await call(key, body);
    expect(res.body.code).not.toBe('INVALID_INPUT');
});

test('an ID in the address longer than 100 characters is refused', async () => {
    const res = await request(app).get(`/api/vehicle/${'x'.repeat(101)}`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_INPUT');
});

describe('travellers (checked after the record is read)', () => {
    test.each([
        ['POST /addTraveller', { name: 'Test Student', rollno: 'TEST-S01', phoneno: 'not a phone' }, 'phoneno'],
        ['PUT /updateTraveller/:rollno', { name: 'x'.repeat(256), rollno: 'TEST-S01' }, 'name'],
        ['POST /importTravellers', { travellers: [{ name: 'Test Student', rollno: 'TEST-S01', phoneno: 'x'.repeat(30) }] }, 'phoneno']
    ])('%s refuses %j', async (key, body, field) => {
        const res = await call(key, body);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_INPUT');
        expect(res.body.message).toContain(field);
    });
});

describe('privacy breach dates', () => {
    test.each([
        ['POST /api/privacy/breaches', { title: 'Test breach', description: 'Invented', detected_at: 'not a date' }],
        ['POST /api/privacy/breaches', { title: 'Test breach', description: 'Invented', board_notified_at: '2026-13-45' }]
    ])('%s with an invalid date answers 400 at once (it used to hang)', async (key, body) => {
        const res = await call(key, body).timeout(3000);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_INPUT');
    });

    test('PUT /api/privacy/breaches/:id with an invalid date answers 400', async () => {
        app.locals.connection = fakePool((sql) => (/FROM app_records WHERE id = \?/.test(sql)
            ? [[{ id: 1, record_key: 'breach-test', payload: JSON.stringify({ title: 'T', description: 'D', status: 'Open' }) }]] : [[]])).pool;
        const res = await call('PUT /api/privacy/breaches/:id', { individuals_notified_at: 'soon' }).timeout(3000);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_INPUT');
    });
});
