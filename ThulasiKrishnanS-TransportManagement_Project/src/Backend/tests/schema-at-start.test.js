// Finding F40: at every start the app created tables, added and changed columns, copied
// traveller columns, rewrote eight sample stops, and upgraded the emergency-alert table on
// first use, so its database account needed CREATE and ALTER rights. Now a person runs the
// numbered scripts in migrations/; the app only checks, at start-up, that what it needs is
// there, and refuses to start (naming the script) if not. It sends no schema statement.
'use strict';
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { fakePool } = require('./helpers/fakePool');

const SCHEMA_CHANGE = /^\s*(CREATE|ALTER|DROP|RENAME|TRUNCATE)\b|^\s*(INSERT INTO stage|UPDATE traveller SET (city|stage_name) = )/i;
afterEach(() => { jest.restoreAllMocks(); jest.resetModules(); jest.dontMock('mysql2'); });

// A database that has (or lacks) the tables and columns the app checks for.
function schemaDatabase({ drop = [] } = {}) {
    const { REQUIRED, BASELINE = {} } = require('../schemaCheck');
    const baselineColumns = Object.keys(BASELINE).map((table) => ({ TABLE_NAME: table, COLUMN_NAME: 'id', COLUMN_TYPE: 'int' }));
    const columns = baselineColumns.concat(Object.entries(REQUIRED).flatMap(([table, spec]) => spec.columns.map((column) => ({
        TABLE_NAME: table, COLUMN_NAME: column,
        COLUMN_TYPE: column === 'status' && table === 'emergency_route_requests' ? "enum('Sent','Acknowledged','Approved','Resolved','Rejected','Pending','Completed')" : 'varchar(50)'
    })))).filter((c) => !drop.includes(`${c.TABLE_NAME}.${c.COLUMN_NAME}`) && !drop.includes(c.TABLE_NAME));
    const indexes = Object.entries(REQUIRED).flatMap(([table, spec]) => (spec.indexes || []).map((name) => ({ TABLE_NAME: table, INDEX_NAME: name })))
        .filter((i) => !drop.includes(`${i.TABLE_NAME}.${i.INDEX_NAME}`) && !drop.includes(i.TABLE_NAME));
    return fakePool((sql) => {
        if (/FROM INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) return [columns];
        if (/FROM INFORMATION_SCHEMA\.STATISTICS/i.test(sql)) return [indexes];
        return [[]];
    });
}

async function startWith(db) {
    const errors = [];
    let exitCode;
    jest.spyOn(process, 'exit').mockImplementation((code) => { exitCode = code; });
    jest.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.join(' ')));
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const savedUser = process.env.DB_USER;
    process.env.DB_USER = savedUser || 'tms_test_user'; // start() needs a database user (F7)
    let listened = false;
    await new Promise((resolve) => {
        jest.isolateModules(() => {
            jest.doMock('mysql2', () => ({ ...jest.requireActual('mysql2'), createPool: () => db.pool }));
            const fresh = require('../server');
            fresh.server.listen = () => { listened = true; };
            fresh.start();
            setTimeout(() => { fresh.io.close(); resolve(); }, 300);
        });
    });
    process.env.DB_USER = savedUser;
    const statements = db.events.filter((e) => e[1] === 'query').map((e) => e[2]);
    return { errors: errors.join('\n'), exitCode, listened, statements };
}

test('with everything in place the app starts, and sends no statement that changes the schema', async () => {
    const out = await startWith(schemaDatabase());
    expect(out.exitCode).toBeUndefined();
    expect(out.listened).toBe(true);
    expect(out.statements.filter((s) => SCHEMA_CHANGE.test(s))).toEqual([]);
});

test.each([
    ['stage.latitude', /stage\.latitude.*003_app_schema\.sql/],
    ['emergency_route_requests', /emergency_route_requests.*003_app_schema\.sql/],
    ['app_records.uq_app_records_type_key', /uq_app_records_type_key.*003_app_schema\.sql/],
    ['audit_log', /audit_log.*002_audit_log\.sql/]
])('when %s is missing the app refuses to start and names the script to run', async (missing, message) => {
    const out = await startWith(schemaDatabase({ drop: [missing] }));
    expect(out.exitCode).toBe(1);
    expect(out.listened).toBe(false);
    expect(out.errors).toMatch(message);
    expect(out.statements.filter((s) => SCHEMA_CHANGE.test(s))).toEqual([]);
});

test('an emergency-alert table from the earlier version (old status list) is reported, not changed', async () => {
    const { REQUIRED } = require('../schemaCheck');
    expect(REQUIRED.emergency_route_requests.columns).toContain('status');
    const old = fakePool((sql) => {
        if (/INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) {
            return [Object.entries(REQUIRED).flatMap(([table, spec]) => spec.columns.map((c) => ({ TABLE_NAME: table, COLUMN_NAME: c,
                COLUMN_TYPE: table === 'emergency_route_requests' && c === 'status' ? "enum('Pending','Approved','Rejected','Completed')" : 'varchar(50)' })))];
        }
        if (/INFORMATION_SCHEMA\.STATISTICS/i.test(sql)) return [Object.entries(REQUIRED).flatMap(([t, s]) => (s.indexes || []).map((n) => ({ TABLE_NAME: t, INDEX_NAME: n })))];
        return [[]];
    });
    const out = await startWith(old);
    expect(out.exitCode).toBe(1);
    expect(out.errors).toMatch(/emergency_route_requests\.status.*003_app_schema\.sql/);
});

test('using emergency alerts sends no schema statement', async () => {
    const { loadApp } = require('./helpers/app');
    const { issueToken } = require('../authToken');
    const { app, server, io } = loadApp();
    const db = fakePool(() => [[]]);
    app.locals.connection = db.pool;
    const admin = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
    const res = await request(app).get('/api/emergency-alerts').set('Authorization', `Bearer ${admin}`);
    io.close(); server.close();
    expect(res.status).toBe(200);
    expect(db.events.filter((e) => e[1] === 'query' && SCHEMA_CHANGE.test(e[2]))).toEqual([]);
});

test('migration 003 creates every table and column the start-up check asks for', () => {
    const { REQUIRED } = require('../schemaCheck');
    const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '003_app_schema.sql'), 'utf8');
    for (const [table, spec] of Object.entries(REQUIRED)) {
        if (spec.script !== '003_app_schema.sql') continue;
        for (const column of spec.columns) {
            const created = new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([^;]*\\b${column}\\b`, 's').test(sql);
            const added = new RegExp(`CALL tms_add_column\\('${table}', '${column}'`).test(sql);
            expect([table, column, created || added]).toEqual([table, column, true]);
        }
        for (const index of spec.indexes || []) expect([table, index, sql.includes(index)]).toEqual([table, index, true]);
    }
    expect(sql).not.toMatch(/\bDROP TABLE\b|\bTRUNCATE\b|\bDELETE FROM\b/i);
});

// Found in Phase 5 on the developer's database: the attendance pages answered 500 because the
// table did not exist, and the start-up check did not notice (it only knew migration 003's tables).
const SQL_TABLE = /(?<!KEY )\b(?:FROM|INTO|JOIN|UPDATE)\s+`?([a-z_]+)`?/g;
function tablesTheCodeUses() {
    const root = path.join(__dirname, '..');
    const files = ['routes', 'models'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((n) => n.endsWith('.js')).map((n) => path.join(root, d, n)))
        .concat(fs.readdirSync(root).filter((n) => n.endsWith('.js')).map((n) => path.join(root, n)));
    const used = new Set();
    for (const file of files) for (const m of fs.readFileSync(file, 'utf8').matchAll(SQL_TABLE)) used.add(m[1]);
    return used;
}

test('every table the code reads or writes is checked at start-up', () => {
    const { REQUIRED, BASELINE = {} } = require('../schemaCheck');
    const known = new Set([...Object.keys(REQUIRED), ...Object.keys(BASELINE)]);
    const used = [...tablesTheCodeUses()];
    expect(used).toContain('attendance');
    expect(used.filter((t) => !known.has(t))).toEqual([]);
});

test('without the attendance table the app does not start, and names migration 004', async () => {
    const out = await startWith(schemaDatabase({ drop: ['attendance'] }));
    expect(out.listened).toBe(false);
    expect(out.exitCode).toBe(1);
    expect(out.errors).toMatch(/table attendance is missing \(run migrations\/004_attendance\.sql\)/);
});

test('without a table from the original schema the app does not start, and says where it comes from', async () => {
    const out = await startWith(schemaDatabase({ drop: ['leave_requests'] }));
    expect(out.listened).toBe(false);
    expect(out.errors).toMatch(/table leave_requests is missing/);
});

test('migration 004 creates the attendance table the start-up check asks for, and changes nothing else', () => {
    const { REQUIRED } = require('../schemaCheck');
    const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '004_attendance.sql'), 'utf8');
    expect(REQUIRED.attendance.script).toBe('004_attendance.sql');
    for (const column of REQUIRED.attendance.columns) expect([column, new RegExp(`CREATE TABLE IF NOT EXISTS attendance \\([^;]*\\b${column}\\b`, 's').test(sql)]).toEqual([column, true]);
    for (const index of REQUIRED.attendance.indexes) expect(sql).toContain(index);
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM|ALTER TABLE)\b/i);
});
