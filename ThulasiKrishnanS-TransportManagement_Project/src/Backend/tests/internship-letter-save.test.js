// Finding F34 (second part): the internship letter was saved first and the entries after it,
// with no transaction, so if saving an entry failed the letter stayed with no entry pointing to
// it. Now the letter and its entries (or the edited entry) are saved in one transaction.
// The test database undoes a transaction's writes on rollback. Invented students only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
afterEach(() => jest.restoreAllMocks());

const admin = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 32)]);
const STUDENTS = ['TEST-S01', 'TEST-S02'].map((rollno, i) => ({ id: i + 1, rollno, name: `Test Student ${i + 1}`, role: 'Student', stafftype: null, year: '2', branch: 'TEST', routeid: 'TEST-R1', routename: 'Test Route', busno: 'TEST-BUS-01' }));

function letterDatabase({ failRecordWrite = 0, records = [] } = {}) {
    const db = { letters: [], records: records.map((r) => ({ ...r })) };
    const undo = new Map();
    let nextLetter = 1; let nextRecord = 100; let writes = 0;
    const later = (conn, fn) => { if (conn === 'pool') return; if (!undo.has(conn)) undo.set(conn, []); undo.get(conn).push(fn); };
    const onTransaction = (conn, action) => {
        if (action === 'rollback') (undo.get(conn) || []).reverse().forEach((fn) => fn());
        if (action !== 'begin') undo.delete(conn);
    };
    const { pool } = fakePool((sql, params, conn) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (/^INSERT INTO audit_log /.test(q)) return [{ affectedRows: 1 }];
        if (/^CREATE TABLE IF NOT EXISTS internship_letter/.test(q)) return [{}];
        if (/FROM traveller t/.test(q)) return [STUDENTS.filter((s) => params.flat().map(String).includes(s.rollno))];
        if (/^INSERT INTO internship_letter /.test(q)) {
            const row = { id: nextLetter++, file_name: params[0] };
            db.letters.push(row); later(conn, () => { db.letters = db.letters.filter((l) => l !== row); });
            return [{ insertId: row.id, affectedRows: 1 }];
        }
        if (/^DELETE FROM internship_letter WHERE id = \?$/.test(q)) {
            const before = db.letters; db.letters = db.letters.filter((l) => l.id !== Number(params[0]));
            later(conn, () => { db.letters = before; });
            return [{ affectedRows: 1 }];
        }
        if (/^SELECT id, record_key, payload FROM app_records WHERE record_type = \? ORDER BY id DESC$/.test(q)) {
            return [db.records.filter((r) => r.record_type === params[0]).map((r) => ({ id: r.id, record_key: r.record_key, payload: r.payload }))];
        }
        if (/^SELECT id, record_key, payload FROM app_records WHERE record_type = \? AND record_key = \? LIMIT 1$/.test(q)) {
            return [db.records.filter((r) => r.record_type === params[0] && r.record_key === params[1]).map((r) => ({ id: r.id, record_key: r.record_key, payload: r.payload }))];
        }
        if (/^SELECT id, record_key, payload FROM app_records WHERE id = \? AND record_type = \? LIMIT 1$/.test(q)) {
            return [db.records.filter((r) => r.id === Number(params[0]) && r.record_type === params[1]).map((r) => ({ id: r.id, record_key: r.record_key, payload: r.payload }))];
        }
        if (/^INSERT INTO app_records /.test(q) || /^UPDATE app_records SET payload/.test(q)) {
            writes += 1;
            if (writes === failRecordWrite) throw new Error('test: record write failed');
            if (/^INSERT/.test(q)) {
                const row = { id: nextRecord++, record_type: params[0], record_key: params[1], payload: params[2] };
                db.records.push(row); later(conn, () => { db.records = db.records.filter((r) => r !== row); });
            } else {
                const row = db.records.find((r) => r.id === Number(params[1]));
                const before = row.payload; row.payload = params[0]; later(conn, () => { row.payload = before; });
            }
            return [{ affectedRows: 1 }];
        }
        throw new Error(`letter test database: unexpected query: ${q}`);
    }, { onTransaction });
    app.locals.connection = pool;
    return db;
}

const FORM = { type: 'Internship', company: 'Test Company', location_type: 'Off-campus', city: 'Test City', from_date: '2027-01-10', to_date: '2027-01-20', seat_action: 'pause', remarks: '' };

test('a group entry whose second record fails to save keeps neither the letter nor the first entry', async () => {
    const db = letterDatabase({ failRecordWrite: 2 });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(app).post('/api/internships').set('Authorization', `Bearer ${admin}`)
        .field('data', JSON.stringify({ ...FORM, rollnos: ['TEST-S01', 'TEST-S02'] }))
        .attach('letter', PDF, { filename: 'letter.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(500);
    expect(db.letters).toEqual([]);
    expect(db.records).toEqual([]);
});

test('a group entry that saves keeps one letter for both students', async () => {
    const db = letterDatabase();
    const res = await request(app).post('/api/internships').set('Authorization', `Bearer ${admin}`)
        .field('data', JSON.stringify({ ...FORM, rollnos: ['TEST-S01', 'TEST-S02'] }))
        .attach('letter', PDF, { filename: 'letter.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(200);
    expect(db.letters).toHaveLength(1);
    expect(db.records).toHaveLength(2);
});

test('an edit with a new letter that fails to save keeps the old letter and drops the new one', async () => {
    const existing = { id: 7, record_type: 'student_internship', record_key: 'intern-old', payload: JSON.stringify({ rollno: 'TEST-S01', name: 'Test Student 1', ...FORM, letter_id: 1, letter_name: 'old.pdf' }) };
    const db = letterDatabase({ failRecordWrite: 1, records: [existing] });
    db.letters.push({ id: 1, file_name: 'old.pdf' });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(app).put('/api/internships/7').set('Authorization', `Bearer ${admin}`)
        .field('data', JSON.stringify(FORM))
        .attach('letter', PDF, { filename: 'new.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(500);
    expect(db.letters.map((l) => l.file_name)).toEqual(['old.pdf']);
    expect(JSON.parse(db.records[0].payload).letter_name).toBe('old.pdf');
});
