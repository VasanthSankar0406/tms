// Finding F19: opening the fee page (GET /api/bus-fees) and the washing page (GET
// /api/bus-washing) saved records, so a read changed data, and the fee read could overwrite a
// payment recorded at the same moment (it saved a copy of the fee record read before the
// payment). Now both GETs only read; the records are brought up to date by explicit POST
// refresh routes, which lock each record they change. Invented students and buses only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { feeDatabase } = require('./helpers/feeDatabase');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const admin = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const get = (path) => request(app).get(path).set('Authorization', `Bearer ${admin}`);
const post = (path, body = {}) => request(app).post(path).set('Authorization', `Bearer ${admin}`).send(body);
const VEHICLES = [{ vehicleid: 'TEST-BUS-01', registrationno: 'TEST-REG-1', routeid: 'TEST-R1', routename: 'Test Route' }];
const vehicles = (q) => (/^SELECT v\.vehicleid, v\.registrationno, v\.routeid, r\.routename FROM vehicle v LEFT JOIN route r/.test(q) ? [VEHICLES] : undefined);

describe('bus fees', () => {
    const students = { travellers: [{ id: 1, name: 'Test Student', rollno: 'TEST-S01', routeid: 'TEST-R1' }], routeFees: { 'TEST-R1': 12000 } };

    test('opening the fee list saves nothing, and still shows the fee each student owes', async () => {
        const db = feeDatabase(app, students);
        const res = await get('/api/bus-fees');
        expect(res.status).toBe(200);
        expect(res.body.fees).toEqual([expect.objectContaining({ rollno: 'TEST-S01', total_fee: 12000, status: 'Pending' })]);
        expect(db.count('bus_fee')).toBe(0);
    });

    test('a changed route fee is shown but not saved by the read', async () => {
        const db = feeDatabase(app, { ...students, fees: [{ rollno: 'TEST-S01', routeid: 'TEST-R1', total_fee: 10000 }] });
        const res = await get('/api/bus-fees');
        expect(res.body.fees[0]).toMatchObject({ total_fee: 12000, pending_amount: 12000 });
        expect(db.fee()).toMatchObject({ total_fee: 10000 });
    });

    test('the refresh POST saves the missing fee records', async () => {
        const db = feeDatabase(app, students);
        const res = await post('/api/bus-fees/refresh-roster');
        expect(res.status).toBe(200);
        expect(db.fee('TEST-S01')).toMatchObject({ total_fee: 12000, paid_amount: 0, status: 'Pending' });
        const list = await get('/api/bus-fees');
        expect(list.body.fees[0].id).toEqual(expect.any(Number));
    });

    test('a refresh at the same moment as a payment does not lose the payment', async () => {
        const db = feeDatabase(app, { ...students, fees: [{ rollno: 'TEST-S01', routeid: 'TEST-R1', total_fee: 10000 }] });
        const [refresh, payment] = await Promise.all([
            post('/api/bus-fees/refresh-roster'),
            post('/api/bus-fees/pay', { id: db.feeId, amount: 4000, payment_mode: 'Cash', request_id: `test-${Date.now()}` })
        ]);
        expect(refresh.status).toBe(200);
        expect(payment.status).toBe(200);
        expect(db.fee()).toMatchObject({ total_fee: 12000, paid_amount: 4000, pending_amount: 8000, status: 'Partial' });
    });
});

describe('bus washing', () => {
    test('opening the washing list saves nothing, and still shows each bus', async () => {
        const db = feeDatabase(app, { more: vehicles });
        const res = await get('/api/bus-washing');
        expect(res.status).toBe(200);
        expect(res.body.schedules).toEqual([expect.objectContaining({ vehicleid: 'TEST-BUS-01', status: 'Scheduled' })]);
        expect(db.count('bus_washing')).toBe(0);
    });

    test('a completed wash shows the next one, but the read does not save it', async () => {
        const db = feeDatabase(app, { more: vehicles });
        await post('/api/bus-washing/refresh');
        const key = 'wash-cycle-TEST-BUS-01';
        expect(db.record('bus_washing', key)).toMatchObject({ status: 'Scheduled' });
        // Mark it completed directly in the store, as the update route would.
        const { id } = (await get('/api/bus-washing')).body.schedules[0];
        const completed = { ...db.record('bus_washing', key), status: 'Completed', completed_at: '2026-12-01T09:00:00.000Z' };
        await app.locals.connection.promise().query('UPDATE app_records SET payload = ? WHERE id = ? AND record_type = ?', [JSON.stringify(completed), id, 'bus_washing']);
        const res = await get('/api/bus-washing');
        expect(res.body.schedules[0]).toMatchObject({ status: 'Scheduled', scheduled_date: '2026-12-31' });
        expect(db.record('bus_washing', key)).toMatchObject({ status: 'Completed' });
        await post('/api/bus-washing/refresh');
        expect(db.record('bus_washing', key)).toMatchObject({ status: 'Scheduled', scheduled_date: '2026-12-31', last_completed_at: '2026-12-01T09:00:00.000Z' });
    });

    test('the refresh POST saves the missing washing records', async () => {
        const db = feeDatabase(app, { more: vehicles });
        const res = await post('/api/bus-washing/refresh');
        expect(res.status).toBe(200);
        expect(db.count('bus_washing')).toBe(1);
    });
});
