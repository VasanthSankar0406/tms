// Finding F17 / owner decision Q3 (2026-12-29): fee payments are recorded in this app by an
// admin, through a ledger. A payment must be a whole positive amount no larger than the
// pending balance, be recorded once even if submitted twice (request_id), never lose
// another payment made at the same time, and keep every payment as its own entry with who
// recorded it. Invented students only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const driverToken = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;

const pause = () => new Promise((r) => setImmediate(r));
const dup = () => Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' });

/**
 * In-memory app_records with InnoDB-like behaviour that matters here:
 * unique (record_type, record_key); SELECT ... FOR UPDATE holds a row lock until commit/rollback;
 * uncommitted inserts/updates are invisible to others and undone on rollback.
 */
function feeDatabase() {
    let nextId = 100;
    const rows = new Map(); // id -> { id, type, key, payload }
    const put = (type, key, payload) => { const id = nextId++; rows.set(id, { id, type, key, payload: JSON.stringify(payload) }); return id; };
    const feeId = put('bus_fee', 'TEST-S01', { rollno: 'TEST-S01', student_name: 'Test Student', total_fee: 10000, paid_amount: 0, pending_amount: 10000, status: 'Pending' });
    const otherFeeId = put('bus_fee', 'TEST-S02', { rollno: 'TEST-S02', student_name: 'Test Student Two', total_fee: 8000, paid_amount: 0, pending_amount: 8000, status: 'Pending' });

    const locks = new Map(); // row id -> owner connection
    const waiters = [];
    const pending = new Map(); // connection -> list of undo functions
    const undo = (conn, fn) => { if (!pending.has(conn)) pending.set(conn, []); pending.get(conn).push(fn); };
    const releaseLocks = (conn) => {
        for (const [id, owner] of locks) if (owner === conn) locks.delete(id);
        waiters.splice(0).forEach((w) => w());
    };
    const lock = async (id, conn) => {
        while (locks.has(id) && locks.get(id) !== conn) await new Promise((r) => waiters.push(r));
        locks.set(id, conn);
    };
    const onTransaction = (conn, action) => {
        if (action === 'rollback') (pending.get(conn) || []).reverse().forEach((fn) => fn());
        if (action === 'commit' || action === 'rollback') { pending.delete(conn); releaseLocks(conn); }
    };
    const row = (r) => r && { id: r.id, record_key: r.key, payload: r.payload };

    const respond = async (sql, params, conn) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        await pause();
        let m;
        if ((m = /^SELECT id, record_key, payload FROM app_records WHERE id = \? AND record_type = \? LIMIT 1( FOR UPDATE)?$/.exec(q))) {
            const r = rows.get(Number(params[0]));
            if (m[1] && r) await lock(r.id, conn);
            return [r && r.type === params[1] ? [row(r)] : []];
        }
        if (/^SELECT id, record_key, payload FROM app_records WHERE record_type = \? AND record_key = \? LIMIT 1$/.test(q)) {
            const r = [...rows.values()].find((x) => x.type === params[0] && x.key === String(params[1]));
            return [r ? [row(r)] : []];
        }
        if (/^INSERT INTO app_records \(record_type, record_key, payload\) VALUES \(\?, \?, \?\)$/.test(q)) {
            if ([...rows.values()].some((x) => x.type === params[0] && x.key === String(params[1]))) throw dup();
            const id = put(params[0], params[1], JSON.parse(params[2]));
            undo(conn, () => rows.delete(id));
            return [{ affectedRows: 1, insertId: id }];
        }
        if (/^INSERT INTO app_records \(record_type, record_key, payload\) VALUES \(\?, \?, \?\) ON DUPLICATE KEY UPDATE/.test(q)) {
            const existing = [...rows.values()].find((x) => x.type === params[0] && x.key === String(params[1]));
            if (existing) existing.payload = params[2]; else put(params[0], params[1], JSON.parse(params[2]));
            return [{ affectedRows: 1 }];
        }
        if ((m = /^UPDATE app_records SET payload = \? WHERE id = \? AND record_type = \?$/.exec(q))) {
            const r = rows.get(Number(params[1]));
            if (!r || r.type !== params[2]) return [{ affectedRows: 0 }];
            const before = r.payload;
            r.payload = params[0];
            undo(conn, () => { r.payload = before; });
            return [{ affectedRows: 1 }];
        }
        throw new Error(`fee test database: unexpected query: ${q}`);
    };
    const { pool } = fakePool(respond, { onTransaction });
    app.locals.connection = pool;
    const fee = (id = feeId) => JSON.parse(rows.get(id).payload);
    const payments = () => [...rows.values()].filter((x) => x.type === 'bus_fee_payment').map((x) => ({ key: x.key, ...JSON.parse(x.payload) }));
    return { feeId, otherFeeId, fee, payments };
}

let seq = 0;
const newRequestId = () => `test-request-${Date.now()}-${++seq}`;
const pay = (body, token = adminToken) => request(app).post('/api/bus-fees/pay').set('Authorization', `Bearer ${token}`).send(body);

test('an admin records a payment: balance updated, ledger entry kept with who recorded it and a receipt', async () => {
    const db = feeDatabase();
    const res = await pay({ id: db.feeId, amount: 4000, payment_mode: 'Cash', notes: 'test', request_id: newRequestId() });
    expect(res.status).toBe(200);
    expect(db.fee()).toMatchObject({ paid_amount: 4000, pending_amount: 6000, status: 'Partial' });
    const [entry] = db.payments();
    expect(entry).toMatchObject({ fee_id: db.feeId, rollno: 'TEST-S01', amount: 4000, payment_mode: 'Cash', recorded_by: 'admin@example.test', balance_before: 10000, balance_after: 6000 });
    expect(entry.receipt_no).toMatch(/^REC-\d{4}-\d{6,}$/);
    expect(res.body.receipt_no).toBe(entry.receipt_no);
});

test('every payment is kept as its own entry (history is not overwritten)', async () => {
    const db = feeDatabase();
    await pay({ id: db.feeId, amount: 3000, payment_mode: 'Cash', request_id: newRequestId() });
    await pay({ id: db.feeId, amount: 2000, payment_mode: 'UPI / GPay', request_id: newRequestId() });
    const entries = db.payments();
    expect(entries.map((e) => e.amount)).toEqual([3000, 2000]);
    expect(new Set(entries.map((e) => e.receipt_no)).size).toBe(2);
    expect(db.fee()).toMatchObject({ paid_amount: 5000, pending_amount: 5000 });
});

test('a payment larger than the pending balance is refused and nothing is written', async () => {
    const db = feeDatabase();
    const res = await pay({ id: db.feeId, amount: 10001, payment_mode: 'Cash', request_id: newRequestId() });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The amount is more than the pending balance (10000).');
    expect(db.fee().paid_amount).toBe(0);
    expect(db.payments()).toEqual([]);
});

test.each([
    ['zero', 0], ['negative', -100], ['not whole rupees', 99.5], ['text', 'abc'], ['too large', 10000001],
])('amount %s is refused', async (_name, amount) => {
    const db = feeDatabase();
    const res = await pay({ id: db.feeId, amount, payment_mode: 'Cash', request_id: newRequestId() });
    expect(res.status).toBe(400);
    expect(db.payments()).toEqual([]);
});

test('an unknown payment mode or a missing / malformed request_id is refused', async () => {
    const db = feeDatabase();
    expect((await pay({ id: db.feeId, amount: 100, payment_mode: 'Bitcoin', request_id: newRequestId() })).status).toBe(400);
    expect((await pay({ id: db.feeId, amount: 100, payment_mode: 'Cash' })).status).toBe(400);
    expect((await pay({ id: db.feeId, amount: 100, payment_mode: 'Cash', request_id: 'x' })).status).toBe(400);
    expect(db.payments()).toEqual([]);
});

test('the same request sent twice (double click, retry) is recorded once and gives the same receipt', async () => {
    const db = feeDatabase();
    const body = { id: db.feeId, amount: 4000, payment_mode: 'Cash', request_id: newRequestId() };
    const [a, b] = await Promise.all([pay(body), pay(body)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.receipt_no).toBe(b.body.receipt_no);
    expect(db.payments()).toHaveLength(1);
    expect(db.fee().paid_amount).toBe(4000);
    const again = await pay(body);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(db.fee().paid_amount).toBe(4000);
});

test('a request_id already used for another student is refused', async () => {
    const db = feeDatabase();
    const requestId = newRequestId();
    await pay({ id: db.feeId, amount: 1000, payment_mode: 'Cash', request_id: requestId });
    const res = await pay({ id: db.otherFeeId, amount: 1000, payment_mode: 'Cash', request_id: requestId });
    expect(res.status).toBe(409);
    expect(db.fee(db.otherFeeId).paid_amount).toBe(0);
});

test('two different payments at the same moment are both counted (no lost update)', async () => {
    const db = feeDatabase();
    const [a, b] = await Promise.all([
        pay({ id: db.feeId, amount: 3000, payment_mode: 'Cash', request_id: newRequestId() }),
        pay({ id: db.feeId, amount: 4000, payment_mode: 'Cash', request_id: newRequestId() }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(db.fee()).toMatchObject({ paid_amount: 7000, pending_amount: 3000 });
    expect(db.payments()).toHaveLength(2);
});

test('two payments at the same moment cannot together pay more than is pending', async () => {
    const db = feeDatabase();
    const [a, b] = await Promise.all([
        pay({ id: db.feeId, amount: 6000, payment_mode: 'Cash', request_id: newRequestId() }),
        pay({ id: db.feeId, amount: 6000, payment_mode: 'Cash', request_id: newRequestId() }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    expect(db.fee()).toMatchObject({ paid_amount: 6000, pending_amount: 4000 });
    expect(db.payments()).toHaveLength(1);
});

test('a driver cannot record payments', async () => {
    const db = feeDatabase();
    const res = await pay({ id: db.feeId, amount: 100, payment_mode: 'Cash', request_id: newRequestId() }, driverToken);
    expect(res.status).toBe(403);
    expect(db.payments()).toEqual([]);
});
