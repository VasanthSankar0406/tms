// Finding F35: sign-in failure limits per account (from any address), per address (any
// account) and per address+account, in bounded memory; the client address is read from the
// proxy only when TRUST_PROXY names that proxy. Invented accounts only.
'use strict';
process.env.TRUST_PROXY = 'loopback'; // tests reach the app from 127.0.0.1, as a local proxy would
const request = require('supertest');
const { loadApp } = require('./helpers/app');
const authToken = require('../authToken');
const { requiredSettingsProblems } = require('../settings');

const { app, server, io } = loadApp();
afterAll(() => { io.close(); server.close(); });
afterEach(() => jest.restoreAllMocks());

let clock = Date.now();
beforeEach(() => {
    clock += 60 * 60 * 1000; // every test starts with no recent failures
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
});

let seq = 0;
const address = () => `198.51.100.${(seq++ % 250) + 1}`; // documentation range, invented
const adminLogin = (from, password = 'wrong-password') => request(app).post('/login').set('X-Forwarded-For', from)
    .send({ username: process.env.ADMIN_EMAIL, password, role: 'admin' });
const login = (from, username) => request(app).post('/login').set('X-Forwarded-For', from)
    .send({ username, password: 'wrong-password', role: 'admin' });

test('5 failures from one address lock that account there, even for the right password', async () => {
    const from = address();
    for (let i = 0; i < 5; i++) expect((await adminLogin(from)).status).toBe(401);
    expect((await adminLogin(from, process.env.TEST_ADMIN_PASSWORD)).status).toBe(429);
    expect((await adminLogin(address(), process.env.TEST_ADMIN_PASSWORD)).status).toBe(200); // another address
});

test('20 failures for one account, spread over many addresses, lock the account', async () => {
    for (let i = 0; i < 20; i++) expect((await adminLogin(address())).status).toBe(401);
    const res = await adminLogin(address(), process.env.TEST_ADMIN_PASSWORD);
    expect(res.status).toBe(429);
    clock += 15 * 60 * 1000 + 1000;
    expect((await adminLogin(address(), process.env.TEST_ADMIN_PASSWORD)).status).toBe(200);
});

test('50 failures from one address, over many accounts, lock that address', async () => {
    const from = address();
    for (let i = 0; i < 50; i++) expect((await login(from, `nobody-${i}@example.test`)).status).toBe(401);
    expect((await adminLogin(from, process.env.TEST_ADMIN_PASSWORD)).status).toBe(429);
});

test('the answer is the same whether the account exists or not', async () => {
    const known = await adminLogin(address());
    const unknown = await login(address(), 'nobody@example.test');
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
});

test('the failure table stays bounded', () => {
    const req = (ip) => ({ ip });
    for (let i = 0; i < 25000; i++) authToken.recordLoginFailure(req(`203.0.113.${i % 250}`), `flood-${i}`);
    expect(authToken.loginFailureEntries()).toBeLessThanOrEqual(20000);
});

test('TRUST_PROXY=true (believe every forwarded address) is refused at start', () => {
    const saved = process.env.TRUST_PROXY;
    try {
        for (const bad of ['true', '*']) {
            process.env.TRUST_PROXY = bad;
            expect(requiredSettingsProblems().join(' ')).toMatch(/TRUST_PROXY/);
        }
        process.env.TRUST_PROXY = 'loopback';
        expect(requiredSettingsProblems().join(' ')).not.toMatch(/TRUST_PROXY/);
    } finally { process.env.TRUST_PROXY = saved; }
});

test('without TRUST_PROXY a forwarded address is not believed', () => {
    const saved = process.env.TRUST_PROXY;
    delete process.env.TRUST_PROXY;
    try {
        jest.isolateModules(() => {
            const fresh = require('../server');
            expect(fresh.app.get('trust proxy')).toBe(false);
            fresh.io.close();
        });
    } finally { process.env.TRUST_PROXY = saved; }
    expect(app.get('trust proxy')).toBe('loopback');
});
