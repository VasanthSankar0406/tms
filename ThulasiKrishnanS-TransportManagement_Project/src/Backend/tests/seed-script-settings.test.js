// Finding F7 (rest): the sample-data script scripts/seed_transport_data.js fell back to user
// "root", an empty password and database "tms_db" when settings were missing. Now it refuses
// to run and names the missing setting. Only the settings function is tested: the script itself
// would connect to a database, and loading it here must neither read .env nor connect.
'use strict';
jest.mock('mysql2/promise', () => ({ createConnection: () => { throw new Error('test: the script must not connect when loaded'); } }));
const dotenv = require('dotenv');

test('loading the script reads no .env file and connects to nothing', () => {
    const spy = jest.spyOn(dotenv, 'config');
    const script = require('../scripts/seed_transport_data');
    expect(typeof script.connectionSettings).toBe('function');
    expect(spy).not.toHaveBeenCalled();
});

test('missing database settings are named, with no fallback values', () => {
    const { connectionSettings } = require('../scripts/seed_transport_data');
    expect(() => connectionSettings({})).toThrow(/DB_HOST.*DB_USER.*DB_PASSWORD.*DB_NAME/);
    expect(() => connectionSettings({ DB_HOST: 'localhost', DB_USER: 'tms_test_user', DB_NAME: 'tms_db' })).toThrow(/DB_PASSWORD/);
});

test('given all settings, they are used as given', () => {
    const { connectionSettings } = require('../scripts/seed_transport_data');
    expect(connectionSettings({ DB_HOST: 'db.test', DB_USER: 'tms_test_user', DB_PASSWORD: 'invented', DB_NAME: 'tms_db', DB_PORT: '3307' }))
        .toEqual({ host: 'db.test', user: 'tms_test_user', password: 'invented', database: 'tms_db', port: 3307 });
});
