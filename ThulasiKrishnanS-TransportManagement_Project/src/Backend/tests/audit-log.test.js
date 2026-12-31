// Finding F14: an activity log. Every successful change and every sign-in attempt is written
// to the audit_log table (migrations/002_audit_log.sql): who, role, action, record, changed
// field names (not their values: they may be personal data), outcome, address, time.
// GPS location updates are not logged (every few seconds). A failed log write is reported,
// never silently dropped. The server refuses to start without the table. Invented data only.
'use strict';
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken } = require('../authToken');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
afterEach(() => jest.restoreAllMocks());

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const AUDIT_INSERT = /^INSERT INTO audit_log \(actor, role, action, record_key, fields, outcome, client_address\) VALUES \(\?, \?, \?, \?, \?, \?, \?\)$/;

let audit;
function useDatabase({ failAudit = false } = {}) {
    audit = [];
    const { pool } = fakePool((sql, params) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (/^INSERT INTO audit_log/.test(q)) {
            expect(q).toMatch(AUDIT_INSERT);
            if (failAudit) throw new Error('test: audit table unavailable');
            audit.push(params);
            return [{ affectedRows: 1, insertId: audit.length }];
        }
        if (/^INSERT INTO route/.test(q)) return [{ affectedRows: 1 }];
        return [[]];
    });
    app.locals.connection = pool;
}
const settle = () => new Promise((r) => setTimeout(r, 30));
const ROUTE = { routeId: 'TEST-R9', routeName: 'Test Route Nine', city: 'Test City', totalStages: 5, totalDistance: 12 };

test('a successful change is logged with who, what and which fields, not the values', async () => {
    useDatabase();
    const res = await request(app).post('/addRoute').set('Authorization', `Bearer ${adminToken}`).send(ROUTE);
    expect(res.status).toBe(200);
    await settle();
    expect(audit).toHaveLength(1);
    const [actor, role, action, recordKey, fields, outcome] = audit[0];
    expect({ actor, role, action, outcome }).toEqual({ actor: 'admin@example.test', role: 'admin', action: 'POST /addRoute', outcome: 200 });
    expect(JSON.parse(fields)).toEqual(Object.keys(ROUTE));
    expect(recordKey).toBeNull();
    expect(JSON.stringify(audit[0])).not.toContain('Test Route Nine');
});

test('the record is named from the address of the change', async () => {
    useDatabase();
    await request(app).delete('/deleteRoute/TEST-R9').set('Authorization', `Bearer ${adminToken}`);
    await settle();
    const entry = audit.find((a) => a[2] === 'DELETE /deleteRoute/:routeid');
    expect(entry).toBeDefined();
    expect(JSON.parse(entry[3])).toEqual({ routeid: 'TEST-R9' });
});

test('a refused change and a read are not logged', async () => {
    useDatabase();
    await request(app).post('/addRoute').set('Authorization', `Bearer ${adminToken}`).send({ ...ROUTE, totalStages: -1 });
    await request(app).get('/api/health');
    await settle();
    expect(audit).toEqual([]);
});

test('sign-in attempts are logged, succeeded or not, without the password', async () => {
    useDatabase();
    await request(app).post('/login').send({ username: process.env.ADMIN_EMAIL, password: 'wrong-password-x', role: 'admin' });
    await request(app).post('/login').send({ username: process.env.ADMIN_EMAIL, password: process.env.TEST_ADMIN_PASSWORD, role: 'admin' });
    await settle();
    const logins = audit.filter((a) => a[2] === 'POST /login');
    expect(logins.map((a) => [a[0], a[1], a[5]])).toEqual([[process.env.ADMIN_EMAIL, 'admin', 401], [process.env.ADMIN_EMAIL, 'admin', 200]]);
    const all = JSON.stringify(audit);
    expect(all).not.toContain('wrong-password-x');
    expect(all).not.toContain(process.env.TEST_ADMIN_PASSWORD);
    expect(all).not.toContain('"password"');
});

// S17: downloads of personal data are reads, but are recorded: who downloaded whose data.
test('a personal-data export and a letter download are logged with who and whose record', async () => {
    audit = [];
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(50, 32)]);
    app.locals.connection = fakePool((sql, params) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (/^INSERT INTO audit_log/.test(q)) { audit.push(params); return [{ affectedRows: 1 }]; }
        if (/FROM traveller WHERE rollno = \?/.test(q)) return [[{ rollno: params[0], name: 'Test Student' }]];
        if (/FROM app_records WHERE id = \? AND record_type = \?/.test(q)) return [[{ id: 7, record_key: 'intern-test', payload: JSON.stringify({ rollno: 'TEST-S01', letter_id: 5 }) }]];
        if (/FROM internship_letter WHERE id = \?/.test(q)) return [[{ id: 5, file_name: 'letter.pdf', mime_type: 'application/pdf', file_size: PDF.length, data: PDF }]];
        return [[]];
    }).pool;
    expect((await request(app).get('/api/privacy/export/traveller/TEST-S01').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/internships/7/letter').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
    await settle();
    expect(audit.map((e) => [e[0], e[2], e[3], e[5]])).toEqual([
        ['admin@example.test', 'GET /api/privacy/export/:kind/:id', JSON.stringify({ kind: 'traveller', id: 'TEST-S01' }), 200],
        ['admin@example.test', 'GET /api/internships/:id/letter', JSON.stringify({ id: '7' }), 200]
    ]);
});

test('a refused export is not logged as a download', async () => {
    useDatabase();
    const driverToken = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver', vehicleId: 'TEST-BUS-01' }).token;
    await request(app).get('/api/privacy/export/traveller/TEST-S01').set('Authorization', `Bearer ${driverToken}`);
    await settle();
    expect(audit).toEqual([]);
});

test('GPS location updates are not logged', async () => {
    useDatabase();
    await request(app).post('/api/updateDeviceLocation').send({ imei: 'TEST-IMEI-1', latitude: 9.1, longitude: 77.8 });
    await settle();
    expect(audit).toEqual([]);
});

test('a failed log write is reported in the server log, naming the action', async () => {
    useDatabase({ failAudit: true });
    const errors = [];
    jest.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.join(' ')));
    const res = await request(app).post('/addRoute').set('Authorization', `Bearer ${adminToken}`).send(ROUTE);
    expect(res.status).toBe(200);
    await settle();
    expect(errors.join('\n')).toMatch(/\[audit\].*POST \/addRoute/);
});

test('the numbered database script creates the table, and its undo script drops it', () => {
    const dir = path.join(__dirname, '..', 'migrations');
    const up = fs.readFileSync(path.join(dir, '002_audit_log.sql'), 'utf8');
    const down = fs.readFileSync(path.join(dir, '002_audit_log.down.sql'), 'utf8');
    expect(up).toMatch(/CREATE TABLE audit_log/);
    for (const column of ['actor', 'role', 'action', 'record_key', 'fields', 'outcome', 'client_address', 'at']) expect(up).toMatch(new RegExp(`\\b${column}\\b`));
    expect(down).toMatch(/DROP TABLE audit_log/);
});

test('start() refuses to run when the audit_log table is missing, and says which script to run', async () => {
    const errors = [];
    let exitCode;
    const exit = jest.spyOn(process, 'exit').mockImplementation((code) => { exitCode = code; });
    jest.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.join(' ')));
    jest.spyOn(console, 'log').mockImplementation(() => {});
    let listened = false;
    // start() also refuses without a database user (F7); src/Backend/.env.test may not exist yet.
    const savedUser = process.env.DB_USER;
    process.env.DB_USER = savedUser || 'tms_test_user';
    await new Promise((resolve) => {
        jest.isolateModules(() => {
            const { pool } = fakePool((sql) => {
                if (/FROM audit_log/.test(sql)) { const e = new Error("Table 'tms_test.audit_log' doesn't exist"); e.code = 'ER_NO_SUCH_TABLE'; throw e; }
                return [[]];
            });
            jest.doMock('mysql2', () => ({ ...jest.requireActual('mysql2'), createPool: () => pool }));
            const fresh = require('../server');
            fresh.server.listen = () => { listened = true; };
            fresh.start();
            setTimeout(() => { fresh.io.close(); resolve(); }, 300);
        });
    });
    process.env.DB_USER = savedUser;
    expect(exit).toHaveBeenCalled();
    expect(exitCode).toBe(1);
    expect(listened).toBe(false);
    expect(errors.join('\n')).toMatch(/migrations\/002_audit_log\.sql/);
});
