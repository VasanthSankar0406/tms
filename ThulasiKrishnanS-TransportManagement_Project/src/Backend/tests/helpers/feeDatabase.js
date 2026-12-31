// In-memory stand-in for the tables the fee routes use (app_records, traveller), with the
// InnoDB behaviour that matters for money: unique (record_type, record_key); SELECT ... FOR
// UPDATE holds a row lock until commit/rollback; a rollback undoes that transaction's writes.
// Invented students only.
'use strict';
const { fakePool } = require('./fakePool');

const pause = () => new Promise((r) => setImmediate(r));
const dup = () => Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' });

/**
 * fees: [{ rollno, total_fee, paid_amount }] stored as bus_fee records.
 * travellers: [{ id, name, rollno, routeid }] rows of the traveller table.
 * routeFees: { routeid: fee } stored as bus_route_fee records.
 * more(sql, params): answers for other tables (return undefined for "not mine").
 */
function feeDatabase(app, { fees = [], travellers = [], routeFees = {}, more = null } = {}) {
    let nextId = 100;
    const rows = new Map(); // id -> { id, type, key, payload }
    const put = (type, key, payload) => { const id = nextId++; rows.set(id, { id, type, key: String(key), payload: JSON.stringify(payload) }); return id; };
    const ids = {};
    for (const f of fees) {
        ids[f.rollno] = put('bus_fee', f.rollno, {
            rollno: f.rollno, student_name: f.student_name || `Test ${f.rollno}`, routeid: f.routeid || null, total_fee: f.total_fee,
            paid_amount: f.paid_amount || 0, pending_amount: f.total_fee - (f.paid_amount || 0), status: 'Pending'
        });
    }
    for (const [routeid, fee] of Object.entries(routeFees)) put('bus_route_fee', routeid, { routeid, fee_amount: fee });

    const locks = new Map();
    const waiters = [];
    const pending = new Map();
    const undo = (conn, fn) => { if (!pending.has(conn)) pending.set(conn, []); pending.get(conn).push(fn); };
    const lock = async (id, conn) => {
        if (conn === 'pool') return;
        while (locks.has(id) && locks.get(id) !== conn) await new Promise((r) => waiters.push(r));
        locks.set(id, conn);
    };
    const onTransaction = (conn, action) => {
        if (action === 'rollback') (pending.get(conn) || []).reverse().forEach((fn) => fn());
        if (action === 'commit' || action === 'rollback') {
            pending.delete(conn);
            for (const [id, owner] of locks) if (owner === conn) locks.delete(id);
            waiters.splice(0).forEach((w) => w());
        }
    };
    const out = (r) => r && { id: r.id, record_key: r.key, payload: r.payload };
    const byTypeKey = (type, key) => [...rows.values()].find((x) => x.type === type && x.key.toLowerCase() === String(key).toLowerCase());

    const respond = async (sql, params, conn) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        await pause();
        let m;
        if ((m = /^SELECT id, record_key, payload FROM app_records WHERE id = \? AND record_type = \? LIMIT 1( FOR UPDATE)?$/.exec(q))) {
            const r = rows.get(Number(params[0]));
            if (m[1] && r) await lock(r.id, conn);
            return [r && r.type === params[1] ? [out(r)] : []];
        }
        if ((m = /^SELECT id, record_key, payload FROM app_records WHERE record_type = \? AND record_key = \? LIMIT 1( FOR UPDATE)?$/.exec(q))) {
            const r = byTypeKey(params[0], params[1]);
            if (m[1] && r) await lock(r.id, conn);
            return [r ? [out(r)] : []];
        }
        if (/^SELECT id, record_key, payload FROM app_records WHERE record_type = \? ORDER BY id DESC$/.test(q)) {
            return [[...rows.values()].filter((x) => x.type === params[0]).sort((a, b) => b.id - a.id).map(out)];
        }
        if (/^INSERT INTO app_records \(record_type, record_key, payload\) VALUES \(\?, \?, \?\)$/.test(q)) {
            if (byTypeKey(params[0], params[1])) throw dup();
            const id = put(params[0], params[1], JSON.parse(params[2]));
            undo(conn, () => rows.delete(id));
            return [{ affectedRows: 1, insertId: id }];
        }
        if (/^INSERT INTO app_records \(record_type, record_key, payload\) VALUES \(\?, \?, \?\) ON DUPLICATE KEY UPDATE/.test(q)) {
            const existing = byTypeKey(params[0], params[1]);
            if (existing) {
                const before = existing.payload;
                existing.payload = params[2];
                undo(conn, () => { existing.payload = before; });
            } else {
                const id = put(params[0], params[1], JSON.parse(params[2]));
                undo(conn, () => rows.delete(id));
            }
            return [{ affectedRows: 1 }];
        }
        if (/^UPDATE app_records SET payload = \? WHERE id = \? AND record_type = \?$/.test(q)) {
            const r = rows.get(Number(params[1]));
            if (!r || r.type !== params[2]) return [{ affectedRows: 0 }];
            const before = r.payload;
            r.payload = params[0];
            undo(conn, () => { r.payload = before; });
            return [{ affectedRows: 1 }];
        }
        if (/FROM traveller t LEFT JOIN route r ON r\.routeid = t\.routeid/.test(q)) {
            return [travellers.map((t) => ({ traveller_id: t.id, student_name: t.name, rollno: t.rollno, role: 'Student', routeid: t.routeid, routename: `Route ${t.routeid}` }))];
        }
        if (/^SELECT \* FROM traveller WHERE rollno = \? LIMIT 1$/.test(q)) {
            const t = travellers.find((x) => x.rollno.toLowerCase() === String(params[0]).toLowerCase());
            return [t ? [{ ...t }] : []];
        }
        // Activity log entries (auditLog.js, F14) are checked in tests/audit-log.test.js.
        if (/^INSERT INTO audit_log /.test(q)) return [{ affectedRows: 1, insertId: 1 }];
        if (more) {
            const answer = more(q, params, conn);
            if (answer !== undefined) return answer;
        }
        throw new Error(`fee test database: unexpected query: ${q}`);
    };
    const { pool } = fakePool(respond, { onTransaction });
    app.locals.connection = pool;

    const record = (type, key) => { const r = byTypeKey(type, key); return r && JSON.parse(r.payload); };
    return {
        ids,
        feeId: fees[0] && ids[fees[0].rollno],
        otherFeeId: fees[1] && ids[fees[1].rollno],
        fee: (idOrRoll = fees[0] && fees[0].rollno) => (typeof idOrRoll === 'number' ? JSON.parse(rows.get(idOrRoll).payload) : record('bus_fee', idOrRoll)),
        payments: () => [...rows.values()].filter((x) => x.type === 'bus_fee_payment').map((x) => ({ key: x.key, ...JSON.parse(x.payload) })),
        count: (type) => [...rows.values()].filter((x) => x.type === type).length,
        record
    };
}

module.exports = { feeDatabase };
