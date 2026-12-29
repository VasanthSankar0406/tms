// Runs before every test file, before any application module is loaded.
// Every setting the app reads is set here, so the real .env is never used by tests:
// dotenv does not overwrite a variable that already exists, even an empty one.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Local test database settings come from src/Backend/.env.test (ignored by Git).
const testEnvFile = path.join(__dirname, '..', '.env.test');
const fileValues = fs.existsSync(testEnvFile) ? require('dotenv').parse(fs.readFileSync(testEnvFile)) : {};

const set = (key, value) => { process.env[key] = value; };

set('NODE_ENV', 'test');
set('DB_HOST', fileValues.TEST_DB_HOST || '127.0.0.1');
set('DB_PORT', fileValues.TEST_DB_PORT || '3306');
set('DB_USER', fileValues.TEST_DB_USER || '');
set('DB_PASSWORD', fileValues.TEST_DB_PASSWORD || '');
set('DB_NAME', 'tms_test'); // never anything else

// Invented, test-only sign-in settings (random each run).
set('AUTH_TOKEN_SECRET', crypto.randomBytes(48).toString('hex'));
set('AUTH_TOKEN_HOURS', '12');
set('ADMIN_EMAIL', 'admin@example.test');
set('TEST_ADMIN_PASSWORD', `admin-${crypto.randomBytes(8).toString('hex')}`);
set('TEST_DRIVER_PASSWORD', `driver-${crypto.randomBytes(8).toString('hex')}`);
const hash = (pw) => {
    const salt = crypto.randomBytes(16);
    return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
};
set('ADMIN_PASSWORD_HASH', hash(process.env.TEST_ADMIN_PASSWORD));
set('DRIVER_PASSWORD_HASH', hash(process.env.TEST_DRIVER_PASSWORD));
set('ADMIN_PASSWORD', '');
set('DRIVER_PASSWORD', '');

// No real email or SMS from tests.
set('EMAIL_USER', '');
set('EMAIL_PASS', '');
set('FAST2SMS_API_KEY', '');

// The trip simulator is off unless a test turns it on (owner decision Q7).
set('ENABLE_TRIP_SIMULATOR', '');
