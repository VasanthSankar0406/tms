// Finding F18 / owner decisions (2026-12-29):
//  - paid-list upload (reconcile-paid-list): only students in the file change; each gets a ledger
//    payment for the increase in their paid-to-date amount; students not in the file are untouched;
//  - bulk import: total fee always from the route fee setting; paid amounts go through the ledger;
//    unknown roll numbers are refused;
//  - both: any row with a problem rejects the whole file (listed), nothing is half-saved; a resent
//    upload is not counted twice. Invented students only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { feeDatabase } = require('./helpers/feeDatabase');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;

// Imports are limited to 10 a minute per user (rateLimit.js, finding F37). Each test here runs
// as if a minute after the previous one, as real uploads would be.
const realNow = Date.now.bind(Date);
let minutesLater = 0;
beforeEach(() => { minutesLater += 1; jest.spyOn(Date, 'now').mockImplementation(() => realNow() + minutesLater * 61 * 1000); });
afterEach(() => jest.restoreAllMocks());
const driverToken = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;

const setup = () => feeDatabase(app, {
    travellers: [
        { id: 1, name: 'Test Student One', rollno: 'TEST-S01', routeid: 'TEST-R1' },
        { id: 2, name: 'Test Student Two', rollno: 'TEST-S02', routeid: 'TEST-R1' },
        { id: 3, name: 'Test Student Three', rollno: 'TEST-S03', routeid: 'TEST-R2' },
        { id: 4, name: 'Test Student Four', rollno: 'TEST-S04', routeid: 'TEST-R3' } // route without a fee
    ],
    routeFees: { 'TEST-R1': 10000, 'TEST-R2': 8000 },
    fees: [
        { rollno: 'TEST-S01', routeid: 'TEST-R1', total_fee: 10000, paid_amount: 4000 },
        { rollno: 'TEST-S02', routeid: 'TEST-R1', total_fee: 10000, paid_amount: 3000 }
    ]
});

let seq = 0;
const newRequestId = () => `test-upload-${Date.now()}-${++seq}`;
const upload = (path, body, token = adminToken) => request(app).post(path).set('Authorization', `Bearer ${token}`).send(body);
const PAID_LIST = '/api/bus-fees/reconcile-paid-list';
const IMPORT = '/api/bus-fees/bulk-import';

describe('paid-list upload', () => {
    test('only students in the file change; the others keep their payments', async () => {
        const db = setup();
        const res = await upload(PAID_LIST, { request_id: newRequestId(), records: [{ rollno: 'TEST-S01', status: 'Paid' }] });
        expect(res.status).toBe(200);
        expect(db.fee('TEST-S01')).toMatchObject({ paid_amount: 10000, pending_amount: 0, status: 'Paid' });
        expect(db.fee('TEST-S02')).toMatchObject({ paid_amount: 3000 });
    });

    test('the increase is recorded as a ledger payment with who uploaded it', async () => {
        const db = setup();
        await upload(PAID_LIST, { request_id: newRequestId(), records: [{ rollno: 'TEST-S02', status: 'Partial', paid_amount: '5000', payment_mode: 'Cash', receipt_no: 'EXT-1' }] });
        const [entry] = db.payments();
        expect(entry).toMatchObject({ rollno: 'TEST-S02', amount: 2000, payment_mode: 'Cash', recorded_by: 'admin@example.test', source: 'paid-list', external_receipt_no: 'EXT-1', balance_before: 7000, balance_after: 5000 });
        expect(db.fee('TEST-S02')).toMatchObject({ paid_amount: 5000, pending_amount: 5000, status: 'Partial' });
    });

    test('a file amount lower than what is already recorded changes nothing for that student', async () => {
        const db = setup();
        const res = await upload(PAID_LIST, { request_id: newRequestId(), records: [{ rollno: 'TEST-S01', status: 'Partial', paid_amount: 1000 }] });
        expect(res.status).toBe(200);
        expect(res.body.unchanged).toBe(1);
        expect(db.fee('TEST-S01').paid_amount).toBe(4000);
        expect(db.payments()).toEqual([]);
    });

    test('a student without a fee record yet gets one from the route fee', async () => {
        const db = setup();
        const res = await upload(PAID_LIST, { request_id: newRequestId(), records: [{ rollno: 'TEST-S03', status: 'Paid' }] });
        expect(res.status).toBe(200);
        expect(db.fee('TEST-S03')).toMatchObject({ total_fee: 8000, paid_amount: 8000 });
    });

    test('any row with a problem rejects the whole file, lists the problems, and saves nothing', async () => {
        const db = setup();
        const res = await upload(PAID_LIST, {
            request_id: newRequestId(),
            records: [
                { rollno: 'TEST-S01', status: 'Paid' },                       // valid
                { rollno: 'TEST-X99', status: 'Paid' },                       // unknown student
                { rollno: 'TEST-S02', status: 'Partial', paid_amount: 10001 }, // more than the fee
                { rollno: 'TEST-S02', status: 'Partial' },                    // partial without amount
                { rollno: 'TEST-S03', status: 'Paid', payment_mode: 'Bitcoin' },
                { rollno: 'TEST-S03', status: 'Partial', paid_amount: '99.5' },
                { rollno: 'TEST-S04', status: 'Paid' }                        // no route fee
            ]
        });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('The file has 6 problem(s); nothing was saved.');
        expect(res.body.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6, 7]);
        expect(db.fee('TEST-S01').paid_amount).toBe(4000);
        expect(db.payments()).toEqual([]);
    });

    test('the same upload sent twice is counted once', async () => {
        const db = setup();
        const body = { request_id: newRequestId(), records: [{ rollno: 'TEST-S01', status: 'Paid' }, { rollno: 'TEST-S02', status: 'Partial', paid_amount: 6000 }] };
        await upload(PAID_LIST, body);
        const again = await upload(PAID_LIST, body);
        expect(again.status).toBe(200);
        expect(db.payments()).toHaveLength(2);
        expect(db.fee('TEST-S01').paid_amount).toBe(10000);
        expect(db.fee('TEST-S02').paid_amount).toBe(6000);
    });

    test('a missing request ID, an empty list or more than 5000 rows is refused', async () => {
        const db = setup();
        expect((await upload(PAID_LIST, { records: [{ rollno: 'TEST-S01', status: 'Paid' }] })).status).toBe(400);
        expect((await upload(PAID_LIST, { request_id: newRequestId(), records: [] })).status).toBe(400);
        const many = Array.from({ length: 5001 }, () => ({ rollno: 'TEST-S01', status: 'Paid' }));
        expect((await upload(PAID_LIST, { request_id: newRequestId(), records: many })).status).toBe(400);
        expect(db.payments()).toEqual([]);
    });

    test('a driver cannot upload a paid list', async () => {
        const db = setup();
        const res = await upload(PAID_LIST, { request_id: newRequestId(), records: [{ rollno: 'TEST-S01', status: 'Paid' }] }, driverToken);
        expect(res.status).toBe(403);
        expect(db.fee('TEST-S01').paid_amount).toBe(4000);
    });
});

describe('bulk import', () => {
    test('the total fee comes from the route fee, not the file; the payment goes through the ledger', async () => {
        const db = setup();
        const res = await upload(IMPORT, { request_id: newRequestId(), records: [{ rollno: 'TEST-S03', total_fee: 1, paid_amount: 8000 }] });
        expect(res.status).toBe(200);
        expect(db.fee('TEST-S03')).toMatchObject({ total_fee: 8000, paid_amount: 8000, pending_amount: 0 });
        expect(db.payments()).toEqual([expect.objectContaining({ rollno: 'TEST-S03', amount: 8000, source: 'bulk-import' })]);
    });

    test('an unknown roll number is refused and nothing is added', async () => {
        const db = setup();
        const res = await upload(IMPORT, { request_id: newRequestId(), records: [{ rollno: 'TEST-X99', student_name: 'Nobody', paid_amount: 100 }] });
        expect(res.status).toBe(400);
        expect(db.count('bus_fee')).toBe(2);
        expect(db.payments()).toEqual([]);
    });
});
