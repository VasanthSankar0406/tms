// Finding F21: the seat plan of a bus was read, changed in memory and saved with no lock, so
// two admins allocating at the same moment could overwrite each other's work. Now each change
// locks the plan (SELECT ... FOR UPDATE) inside a transaction. The seat screen reads named
// traveller columns, not SELECT *. Invented passengers only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { feeDatabase } = require('./helpers/feeDatabase');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminA = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const adminB = issueToken({ sub: 'admin2@example.test', role: 'admin', name: 'admin2@example.test' }).token;
const VEHICLE = { vehicleid: 'TEST-BUS-01', registrationno: 'TEST-REG', vehicletype: 'A/C', seatcapacity: 4, routeid: 'TEST-R1', routename: 'Test Route' };
const PASSENGERS = [1, 2, 3].map((id) => ({
    id, name: `Test Student ${id}`, rollno: `TEST-S0${id}`, role: 'Student', branch: 'TEST', year: '1',
    stage_name: 'Test Stop', point: null, phoneno: '9000000000', routeid: 'TEST-R1', secret_note: 'NOT-FOR-SEAT-SCREEN'
}));

function useDatabase() {
    return feeDatabase(app, {
        more: (q, params) => {
            if (/FROM vehicle v LEFT JOIN route r ON r\.routeid = v\.routeid LEFT JOIN driver d ON d\.vehicleid = v\.vehicleid WHERE v\.vehicleid = \? LIMIT 1/.test(q)) {
                return [String(params[0]) === VEHICLE.vehicleid ? [{ ...VEHICLE }] : []];
            }
            let m;
            if ((m = /^SELECT (.+) FROM traveller WHERE (id|routeid) = \?( ORDER BY name)?( LIMIT 1)?$/.exec(q))) {
                const rows = PASSENGERS.filter((p) => String(p[m[2]]) === String(params[0]));
                if (m[1].trim() === '*') return [rows.map((p) => ({ ...p }))];
                const cols = m[1].split(',').map((c) => c.trim());
                return [rows.map((p) => Object.fromEntries(cols.map((c) => [c, p[c]])))];
            }
            if (/^SELECT .* FROM internship/i.test(q) || /internship/i.test(q)) return [[]];
            return undefined;
        }
    });
}
const allocate = (token, seat_no, traveller_id) => request(app).post('/api/bus-seating/allocate')
    .set('Authorization', `Bearer ${token}`).send({ vehicleid: VEHICLE.vehicleid, seat_no, traveller_id });
const seatOf = (db, no) => db.record('bus_seating', VEHICLE.vehicleid).seats.find((s) => s.seat_no === no);

test('two admins allocating different seats at the same moment: both are kept', async () => {
    const db = useDatabase();
    const [a, b] = await Promise.all([allocate(adminA, 'R1', 1), allocate(adminB, 'R2', 2)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(seatOf(db, 'R1').traveller_id).toBe(1);
    expect(seatOf(db, 'R2').traveller_id).toBe(2);
});

test('two admins giving the same seat to different passengers at once: one wins, the other is told', async () => {
    const db = useDatabase();
    const results = await Promise.all([allocate(adminA, 'R1', 1), allocate(adminB, 'R1', 2)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results.find((r) => r.status === 200) === results[0] ? 1 : 2;
    expect(seatOf(db, 'R1').traveller_id).toBe(winner);
});

test('the same passenger put in two seats at once ends up in exactly one', async () => {
    const db = useDatabase();
    await Promise.all([allocate(adminA, 'R1', 3), allocate(adminB, 'R2', 3)]);
    const seats = db.record('bus_seating', VEHICLE.vehicleid).seats.filter((s) => s.traveller_id === 3);
    expect(seats).toHaveLength(1);
});

test('freeing a seat and auto-allocating at the same moment does not lose either change', async () => {
    const db = useDatabase();
    await allocate(adminA, 'R1', 1);
    const [freed, auto] = await Promise.all([
        request(app).post('/api/bus-seating/deallocate').set('Authorization', `Bearer ${adminA}`).send({ vehicleid: VEHICLE.vehicleid, seat_no: 'R1' }),
        request(app).post('/api/bus-seating/auto-allocate').set('Authorization', `Bearer ${adminB}`).send({ vehicleid: VEHICLE.vehicleid })
    ]);
    expect([freed.status, auto.status]).toEqual([200, 200]);
    const seated = db.record('bus_seating', VEHICLE.vehicleid).seats.filter((s) => s.is_occupied).map((s) => s.traveller_id).sort();
    // Whatever the order, passengers 2 and 3 were auto-allocated and nobody is in two seats.
    expect(seated).toEqual(expect.arrayContaining([2, 3]));
    expect(new Set(seated).size).toBe(seated.length);
});

test('the seat screen gets named traveller columns only', async () => {
    useDatabase();
    const res = await request(app).get(`/api/bus-seating/${VEHICLE.vehicleid}`).set('Authorization', `Bearer ${adminA}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('NOT-FOR-SEAT-SCREEN');
});
