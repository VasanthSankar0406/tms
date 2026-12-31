// Server settings (finding F7).
// loadSettings() must run before any other module of this app is loaded, because some modules
// (authToken.js, for example) read their settings once, when they are loaded.
// requiredSettingsProblems() lists what is missing; start() refuses to run if anything is,
// instead of falling back to built-in values such as database user "root" with no password.
'use strict';
const fs = require('fs');
const path = require('path');

function loadSettings() {
    // Tests set every value themselves (tests/setup-env.js) and must never read the real .env.
    if (process.env.NODE_ENV === 'test') return;
    const backendEnv = path.join(__dirname, '.env');
    const rootEnv = path.resolve(__dirname, '../../.env');
    if (fs.existsSync(backendEnv)) {
        require('dotenv').config({ path: backendEnv });
    } else if (fs.existsSync(rootEnv)) {
        require('dotenv').config({ path: rootEnv });
    } else {
        require('dotenv').config();
    }
}

const filled = (name) => typeof process.env[name] === 'string' && process.env[name].trim() !== '';

// Returns one line per problem, naming the setting; never includes a setting's value.
function requiredSettingsProblems() {
    const problems = [];
    for (const name of ['DB_HOST', 'DB_USER', 'DB_NAME', 'ADMIN_EMAIL']) {
        if (!filled(name)) problems.push(`${name} is not set`);
    }
    // An empty database password is allowed (some local servers have none), but it must be set on purpose.
    if (process.env.DB_PASSWORD === undefined) problems.push('DB_PASSWORD is not set (set it, even to an empty value)');
    if (!filled('ADMIN_PASSWORD_HASH') && !filled('ADMIN_PASSWORD')) {
        problems.push('ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD) is not set');
    }
    // The proxy in front of this server, whose forwarded client address is believed (finding F35):
    // its address(es) or "loopback". Believing every forwarded address would let anyone pick theirs.
    if (['true', '*'].includes(String(process.env.TRUST_PROXY || '').trim().toLowerCase())) {
        problems.push('TRUST_PROXY must name the proxy (its address or "loopback"), not trust every address');
    }
    if (process.env.DB_PORT !== undefined && process.env.DB_PORT !== '' && !/^\d{1,5}$/.test(process.env.DB_PORT)) {
        problems.push('DB_PORT is not a port number');
    }
    return problems;
}

module.exports = { loadSettings, requiredSettingsProblems };
