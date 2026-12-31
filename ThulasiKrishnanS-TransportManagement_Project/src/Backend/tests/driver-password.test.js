// Finding F3 / owner decision Q2 (2026-12-29): drivers have no IMS accounts, so each driver gets
// their own password. The admin creates a one-time temporary password; the driver must change it
// at first sign-in before anything else works. The old shared driver password no longer works.
// Only scrypt hashes are stored. Invented drivers only.
'use strict';
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const { fakePool } = require('./helpers/fakePool');
const { issueToken, verifyToken } = require('../authToken');
// Since finding F5 the session ID is only in the HttpOnly cookie, never in the response body.
const sessionId = (res) => {
    const c = (res.headers['set-cookie'] || []).find((v) => v.startsWith('tms_session='));
    return c ? c.split(';')[0].slice('tms_session='.length) : undefined;
};

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const DRIVERS = [
    { staffcode: 'TEST-D01', staffname: 'Test Driver One', vehicleid: 'TEST-BUS-01', routeid: 'TEST-R1' },
    { staffcode: 'TEST-D02', staffname: 'Test Driver Two', vehicleid: 'TEST-BUS-02', routeid: 'TEST-R2' }
];

function useDatabase() {
    const records = new Map(); // `${type}|${key}` -> { id, payload }
    let nextId = 1;
    const { pool } = fakePool((sql, params) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (/^SELECT staffcode, staffname, vehicleid FROM driver WHERE staffcode = \?$/.test(q)) {
            return [DRIVERS.filter((d) => d.staffcode === String(params[0]))];
        }
        if (/FROM driver d LEFT JOIN vehicle v ON v\.vehicleid = d\.vehicleid WHERE d\.staffcode = \? LIMIT 1/.test(q)) {
            return [DRIVERS.filter((d) => d.staffcode === String(params[0]))];
        }
        if (/^INSERT INTO app_records \(record_type, record_key, payload\) VALUES \(\?, \?, \?\) ON DUPLICATE KEY UPDATE/.test(q)) {
            const k = `${params[0]}|${params[1]}`;
            const existing = records.get(k);
            records.set(k, { id: existing ? existing.id : nextId++, payload: params[2] });
            return [{ affectedRows: 1 }];
        }
        if (/^SELECT id, record_key, payload FROM app_records WHERE record_type = \? AND record_key = \? LIMIT 1( FOR UPDATE)?$/.test(q)) {
            const r = records.get(`${params[0]}|${params[1]}`);
            return [r ? [{ id: r.id, record_key: params[1], payload: r.payload }] : []];
        }
        if (/^SELECT \* FROM vehicle WHERE vehicleid = \?$/.test(q)) return [[{ vehicleid: params[0] }]];
        return [[]];
    });
    app.locals.connection = pool;
    return { credential: (staffcode) => { const r = records.get(`driver_credential|${staffcode}`); return r && JSON.parse(r.payload); } };
}

const login = (username, password) => request(app).post('/login').send({ username, password, role: 'driver' });
const setPassword = (staffcode, token = adminToken) => request(app).post(`/api/drivers/${staffcode}/password`).set('Authorization', `Bearer ${token}`).send({});
const changePassword = (token, current_password, new_password) => request(app).post('/api/auth/change-password')
    .set('Authorization', `Bearer ${token}`).send({ current_password, new_password });
const NEW_PASSWORD = 'test-new-password-1';

test('the old shared driver password no longer signs anyone in', async () => {
    useDatabase();
    const res = await login('TEST-D01', process.env.TEST_DRIVER_PASSWORD);
    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
    expect(sessionId(res)).toBeUndefined();
});

test('an admin creates a one-time temporary password; only a hash is stored', async () => {
    const db = useDatabase();
    const res = await setPassword('TEST-D01');
    expect(res.status).toBe(200);
    expect(typeof res.body.temporaryPassword).toBe('string');
    expect(res.body.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    const stored = db.credential('TEST-D01');
    expect(stored.hash).toMatch(/^scrypt\$/);
    expect(stored.must_change).toBe(true);
    expect(stored.set_by).toBe('admin@example.test');
    expect(JSON.stringify(stored)).not.toContain(res.body.temporaryPassword);
});

test('with the temporary password a driver can only change their password', async () => {
    useDatabase();
    const temp = (await setPassword('TEST-D01')).body.temporaryPassword;
    const res = await login('TEST-D01', temp);
    expect(res.status).toBe(200);
    expect(res.body.mustChangePassword).toBe(true);
    expect(verifyToken(sessionId(res)).mustChangePassword).toBe(true);
    const blocked = await request(app).get('/api/vehicle/TEST-BUS-01').set('Authorization', `Bearer ${sessionId(res)}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${sessionId(res)}`);
    expect(me.status).toBe(200);
});

test('changing the password: checks, then a normal session; the temporary password stops working', async () => {
    useDatabase();
    const temp = (await setPassword('TEST-D01')).body.temporaryPassword;
    const first = sessionId(await login('TEST-D01', temp));
    const wrong = await changePassword(first, 'wrong-password-x', NEW_PASSWORD);
    expect(wrong.status).toBe(400); // not 401: the app would sign the driver out
    expect(wrong.body.message).toBe('The current password is not correct.');
    expect((await changePassword(first, temp, 'short')).status).toBe(400);
    expect((await changePassword(first, temp, temp)).status).toBe(400);
    expect((await changePassword(first, temp, 'TEST-D01-and-more')).status).toBe(400);
    const ok = await changePassword(first, temp, NEW_PASSWORD);
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeUndefined();
    expect(verifyToken(sessionId(ok)).mustChangePassword).toBeFalsy();
    const works = await request(app).get('/api/vehicle/TEST-BUS-01').set('Authorization', `Bearer ${sessionId(ok)}`);
    expect(works.status).toBe(200);
    expect(verifyToken(first)).toBeNull(); // the temporary-password session has ended
    expect((await login('TEST-D01', temp)).status).toBe(401);
    const again = await login('TEST-D01', NEW_PASSWORD);
    expect(again.status).toBe(200);
    expect(again.body.mustChangePassword).toBe(false);
});

test("one driver's password does not sign in another driver", async () => {
    useDatabase();
    const temp = (await setPassword('TEST-D01')).body.temporaryPassword;
    expect((await login('TEST-D02', temp)).status).toBe(401);
});

test('only an admin can create driver passwords, and only for existing drivers', async () => {
    useDatabase();
    const driverToken = issueToken({ sub: 'TEST-D01', role: 'driver', name: 'Test Driver One', vehicleId: 'TEST-BUS-01' }).token;
    expect((await setPassword('TEST-D02', driverToken)).status).toBe(403);
    expect((await setPassword('TEST-D99')).status).toBe(404);
});

test('an admin cannot use the driver password change', async () => {
    useDatabase();
    expect((await changePassword(adminToken, 'x', NEW_PASSWORD)).status).toBe(403);
});

test('a new temporary password ends every session the driver had', async () => {
    useDatabase();
    const temp = (await setPassword('TEST-D01')).body.temporaryPassword;
    const id = sessionId(await changePassword(sessionId(await login('TEST-D01', temp)), temp, NEW_PASSWORD));
    const other = sessionId(await login('TEST-D01', NEW_PASSWORD));
    expect(verifyToken(id)).not.toBeNull();
    expect((await setPassword('TEST-D01')).status).toBe(200);
    expect(verifyToken(id)).toBeNull();
    expect(verifyToken(other)).toBeNull();
});
