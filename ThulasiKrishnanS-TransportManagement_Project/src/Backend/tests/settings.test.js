// Finding F7: settings must be loaded before any module reads them, and the server must refuse
// to start (naming what is missing) instead of falling back to built-in values (database user
// "root" with no password, or a random sign-in secret that signs everyone out at each restart).
'use strict';
const fs = require('fs');
const path = require('path');

test('server.js loads settings before it loads any of its own modules', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const loadAt = source.indexOf("require('./settings').loadSettings()");
    const firstLocal = source.search(/require\(['"]\.\.?\/(?!settings['"])/);
    expect(loadAt).toBeGreaterThanOrEqual(0);
    expect(loadAt).toBeLessThan(firstLocal);
    expect(source).not.toMatch(/process\.env\.DB_(USER|PASSWORD|NAME|HOST)\s*\|\|/);
});

describe('start() refuses to run without required settings', () => {
    const REQUIRED = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'AUTH_TOKEN_SECRET', 'ADMIN_EMAIL'];
    let saved;
    beforeEach(() => { saved = { ...process.env }; });
    afterEach(() => { process.env = saved; });

    const startWith = (changes) => {
        Object.assign(process.env, changes);
        for (const [k, v] of Object.entries(changes)) if (v === undefined) delete process.env[k];
        const createPool = jest.fn(() => ({ getConnection: (cb) => cb(new Error('test: no database')) }));
        const exit = jest.spyOn(process, 'exit').mockImplementation(() => {});
        const errors = [];
        const err = jest.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.join(' ')));
        jest.isolateModules(() => {
            jest.doMock('mysql2', () => ({ ...jest.requireActual('mysql2'), createPool }));
            const { start, io } = require('../server');
            start();
            io.close();
        });
        const exitCode = exit.mock.calls[0] && exit.mock.calls[0][0];
        exit.mockRestore();
        err.mockRestore();
        return { createPool, exitCode, errors: errors.join('\n') };
    };

    test.each(REQUIRED)('missing %s: no database connection is opened, the setting is named, exit code 1', (name) => {
        const { createPool, exitCode, errors } = startWith({ DB_HOST: 'localhost', DB_USER: 'test', DB_PASSWORD: '', DB_NAME: 'tms_test', [name]: undefined });
        expect(createPool).not.toHaveBeenCalled();
        expect(exitCode).toBe(1);
        expect(errors).toContain(name);
    });

    test('a sign-in secret shorter than 32 characters is refused', () => {
        const { createPool, exitCode, errors } = startWith({ DB_HOST: 'localhost', DB_USER: 'test', DB_PASSWORD: '', DB_NAME: 'tms_test', AUTH_TOKEN_SECRET: 'too-short' });
        expect(createPool).not.toHaveBeenCalled();
        expect(exitCode).toBe(1);
        expect(errors).toContain('AUTH_TOKEN_SECRET');
    });

    test('no admin password setting at all is refused', () => {
        const { createPool, errors } = startWith({ DB_HOST: 'localhost', DB_USER: 'test', DB_PASSWORD: '', DB_NAME: 'tms_test', ADMIN_PASSWORD: '', ADMIN_PASSWORD_HASH: undefined });
        expect(createPool).not.toHaveBeenCalled();
        expect(errors).toContain('ADMIN_PASSWORD_HASH');
    });

    test('with all settings present it connects with exactly those settings', () => {
        const { createPool } = startWith({ DB_HOST: 'localhost', DB_USER: 'test', DB_PASSWORD: '', DB_NAME: 'tms_test', DB_PORT: '3307' });
        expect(createPool).toHaveBeenCalledTimes(1);
        expect(createPool.mock.calls[0][0]).toMatchObject({ host: 'localhost', user: 'test', password: '', database: 'tms_test', port: 3307 });
    });
});
