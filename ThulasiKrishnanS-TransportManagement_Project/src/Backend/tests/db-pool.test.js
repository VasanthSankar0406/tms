// Finding F23: one shared MySQL connection, with transactions opened on it.
// A transaction on a shared connection also swallows other requests' queries (they
// commit or roll back with it). The app must use a pool, and run each transaction on
// one connection taken from the pool and given back afterwards.
'use strict';
// No test may send mail.
jest.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: async () => { throw new Error('test: no mail'); } }) }));
const express = require('express');
const request = require('supertest');
const { fakePool } = require('./helpers/fakePool');
const { loadApp } = require('./helpers/app');
const { issueToken } = require('../authToken');
const { withTransaction } = require('../dbPool');

const adminToken = issueToken({ sub: 'admin@example.test', role: 'admin', name: 'admin@example.test' }).token;
const actions = (events, name) => events.filter((e) => e[0] === name).map((e) => e[1]);
const ranOn = (events, pattern) => events.filter((e) => e[1] === 'query' && pattern.test(e[2])).map((e) => e[0]);

describe('withTransaction', () => {
    test('commits on one pooled connection and gives it back', async () => {
        const { pool, events } = fakePool(() => [{ affectedRows: 1 }]);
        const result = await withTransaction(pool, async (conn) => {
            await conn.promise().query('UPDATE t SET a = 1');
            return 'done';
        });
        expect(result).toBe('done');
        expect(actions(events, 'conn-1')).toEqual(['begin', 'query', 'commit', 'release']);
        expect(actions(events, 'pool')).toEqual([]);
    });

    test('rolls back, gives the connection back and rethrows when the work fails', async () => {
        const { pool, events } = fakePool(() => { throw new Error('test failure'); });
        await expect(withTransaction(pool, (conn) => conn.promise().query('UPDATE t SET a = 1'))).rejects.toThrow('test failure');
        expect(actions(events, 'conn-1')).toEqual(['begin', 'query', 'rollback', 'release']);
    });

    test('closes the connection instead of reusing it when the rollback also fails', async () => {
        const { pool, events } = fakePool();
        const original = pool.getConnection;
        pool.getConnection = (cb) => original((err, conn) => {
            const api = conn.promise();
            api.rollback = async () => { throw new Error('rollback failed'); };
            conn.promise = () => api;
            cb(err, conn);
        });
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        await expect(withTransaction(pool, async () => { throw new Error('work failed'); })).rejects.toThrow('work failed');
        spy.mockRestore();
        expect(actions(events, 'conn-1')).toEqual(['begin', 'destroy']);
    });
});

describe('server start-up uses a pool', () => {
    test('start() creates a mysql2 pool, not a single connection', () => {
        const createPool = jest.fn(() => ({ getConnection: (cb) => cb(new Error('test: no database')) }));
        const createConnection = jest.fn(() => { throw new Error('createConnection must not be used'); });
        const exit = jest.spyOn(process, 'exit').mockImplementation(() => {});
        const err = jest.spyOn(console, 'error').mockImplementation(() => {});
        jest.isolateModules(() => {
            jest.doMock('mysql2', () => ({ ...jest.requireActual('mysql2'), createPool, createConnection }));
            const { start, io } = require('../server');
            start();
            io.close();
        });
        exit.mockRestore();
        err.mockRestore();
        expect(createConnection).not.toHaveBeenCalled();
        expect(createPool).toHaveBeenCalledTimes(1);
        expect(createPool.mock.calls[0][0]).toMatchObject({ database: 'tms_test' });
    });
});

describe('routes that use a transaction run it on a pooled connection', () => {
    const { app, server, io } = loadApp();
    afterAll(() => { io.close(); server.close(); });

    test('POST /markAttendance', async () => {
        const { pool, events } = fakePool(() => [{ affectedRows: 1 }]);
        app.locals.connection = pool;
        const res = await request(app).post('/markAttendance').set('Authorization', `Bearer ${adminToken}`)
            .send({ markedBy: 'TEST-D01', attendanceData: [{ rollno: 'TEST-S01', status: 'present' }, { rollno: 'TEST-S02', status: 'absent' }] });
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(actions(events, 'conn-1')).toEqual(['begin', 'query', 'query', 'commit', 'release']);
        expect(actions(events, 'pool')).toEqual([]);
    });

    test('POST /markAttendance with two failing rows answers once (F24) and rolls back', async () => {
        const { pool, events } = fakePool(() => { throw new Error('test: invalid status'); });
        app.locals.connection = pool;
        const err = jest.spyOn(console, 'error').mockImplementation(() => {});
        const res = await request(app).post('/markAttendance').set('Authorization', `Bearer ${adminToken}`)
            .send({ markedBy: 'TEST-D01', attendanceData: [{ rollno: 'TEST-S01', status: 'x' }, { rollno: 'TEST-S02', status: 'y' }] });
        await new Promise((r) => setTimeout(r, 20)); // let any second response attempt happen
        err.mockRestore();
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ success: false, message: 'Database error' });
        expect(actions(events, 'conn-1')).toEqual(['begin', 'query', 'rollback', 'release']);
    });

    test('POST /api/breakdown-replacement', async () => {
        const broken = { vehicleid: 'TEST-BUS-01', registrationno: 'TN00TEST1', routeid: 'TEST-R1' };
        const spare = { vehicleid: 'TEST-BUS-02', registrationno: 'TN00TEST2', routeid: null };
        const { pool, events } = fakePool((sql) => {
            if (/FROM vehicle WHERE vehicleid/.test(sql)) return [[broken]];
            if (/FROM vehicle ORDER BY/.test(sql)) return [[broken, spare]];
            if (/SELECT routename/.test(sql)) return [[{ routename: 'Test Route' }]];
            if (/FROM traveller WHERE routeid/.test(sql)) return [[{ name: 'Test Student', rollno: 'TEST-S01', phoneno: null }]];
            if (/record_key = \? LIMIT 1/.test(sql)) return [[{ id: 1, record_key: 'k', payload: '{}' }]];
            if (/^\s*(UPDATE|INSERT)/.test(sql)) return [{ affectedRows: 1 }];
            return [[]];
        });
        app.locals.connection = pool;
        const res = await request(app).post('/api/breakdown-replacement').set('Authorization', `Bearer ${adminToken}`)
            .send({ broken_vehicleid: 'TEST-BUS-01', reason: 'test' });
        expect(res.status).toBe(200);
        expect(ranOn(events, /^(UPDATE|INSERT)/)).toEqual(expect.arrayContaining(['conn-1']));
        expect(ranOn(events, /^(UPDATE|INSERT)/).filter((n) => n !== 'conn-1')).toEqual([]);
        expect(actions(events, 'conn-1')[0]).toBe('begin');
        expect(actions(events, 'conn-1').slice(-2)).toEqual(['commit', 'release']);
        expect(actions(events, 'pool').filter((a) => a !== 'query')).toEqual([]);
    });
});

describe('routes/leave.js approval (not reachable today, see F9) also uses a pooled connection', () => {
    const leaveRoutes = require('../routes/leave');

    test('PUT /approveLeaveRequest/:id', async () => {
        const { pool, events } = fakePool((sql) => {
            if (/^UPDATE leave_requests/.test(sql)) return [{ affectedRows: 1 }];
            if (/FROM leave_requests lr JOIN driver/.test(sql)) return [[{ staffcode: 'TEST-D01', leave_date: '2027-01-05', reason: 'test', staffname: 'Test Driver', email: null }]];
            return [[]];
        });
        const app = express();
        app.use(express.json());
        app.locals.connection = pool;
        app.use(leaveRoutes);
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const res = await request(app).put('/approveLeaveRequest/1').send({ status: 'rejected' });
        await new Promise((r) => setTimeout(r, 20));
        warn.mockRestore();
        expect(res.status).toBe(200);
        expect(actions(events, 'conn-1')).toEqual(['begin', 'query', 'query', 'commit', 'release']);
        expect(actions(events, 'pool')).toEqual([]);
    });
});
