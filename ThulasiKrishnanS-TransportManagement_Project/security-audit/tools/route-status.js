// Phase 5: writes 02-routes.csv again, for the code as it is now. Each route's columns come
// from the modules that really decide them (accessPolicy.js, driverScope.js, inputRules.js,
// rateLimit.js, auditLog.js, authToken.js PUBLIC_ROUTES), not from notes. "Fields returned"
// and "personal data" are carried over from the Phase 2 reading (02-routes.csv before this
// run), with the findings that changed them.
//
// Loads the backend through list-routes.js (database and mailer stubbed, nothing listens).
// NODE_ENV=test is set so settings.js does not read src/Backend/.env.
//
// Usage (from the project folder): node security-audit/tools/route-status.js
'use strict';
process.env.NODE_ENV = 'test';
const fs = require('fs');
const path = require('path');

const csvFile = path.join(__dirname, '..', '02-routes.csv');
const parseCsv = (text) => text.trim().split(/\r?\n/).map((line) => {
    const cells = []; let cur = ''; let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') quoted = false; else cur += ch;
        } else if (ch === '"') quoted = true; else if (ch === ',') { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur);
    return cells;
});
const before = parseCsv(fs.readFileSync(csvFile, 'utf8'));
const header = before[0];
const col = (name) => header.indexOf(name);
const oldRows = new Map(before.slice(1).map((r) => [`${r[0]} ${r[1]}`, r]));

const { routes, backendDir, backendRequire } = require('./list-routes');
const { rolesFor } = backendRequire('./accessPolicy');
const { DRIVER_SCOPE } = backendRequire('./driverScope');
const { RULES } = backendRequire('./inputRules');
const { ROUTE_LIMITS, GENERAL_LIMIT } = backendRequire('./rateLimit');

const auditSrc = fs.readFileSync(path.join(backendDir, 'auditLog.js'), 'utf8');
const NOT_LOGGED = new Set([...auditSrc.slice(auditSrc.indexOf('const NOT_LOGGED'), auditSrc.indexOf(']);', auditSrc.indexOf('const NOT_LOGGED'))).matchAll(/'([A-Z]+ [^']+)'/g)].map((m) => m[1]));
const LOGGED_READS = new Set([...auditSrc.slice(auditSrc.indexOf('const LOGGED_READS'), auditSrc.indexOf(']);', auditSrc.indexOf('const LOGGED_READS'))).matchAll(/'([A-Z]+ [^']+)'/g)].map((m) => m[1]));
const inputTest = fs.readFileSync(path.join(backendDir, 'tests', 'input-rules.test.js'), 'utf8');
const ownBlock = inputTest.slice(inputTest.indexOf('const OWN_CHECKS'), inputTest.indexOf(']);', inputTest.indexOf('const OWN_CHECKS')));
const OWN_CHECKS = new Map([...ownBlock.matchAll(/\['([A-Z]+ [^']+)',\s*'([^']+)'\]/g)].map((m) => [m[1], m[2]]));

const testsDir = path.join(backendDir, 'tests');
const testFiles = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.js')).map((f) => [f, fs.readFileSync(path.join(testsDir, f), 'utf8')]);
const ROUTE_WIDE = ['auth-required.test.js (no sign-in)', 'role-policy.test.js (wrong role)'];

// Answers changed by the fixes (the rest are as read in Phase 2).
const RETURNED_NOW = {
    'POST /login': ['role, expiry, admin email or driver staff code + bus, mustChangePassword (driver); the session id only in the HttpOnly cookie, no token in the body (F5)', 'yes (email / staff code)'],
    'POST /api/auth/logout': ['success only; clears the cookie', 'no'],
    'GET /api/auth/me': ['id, role, name, vehicle, expiry, mustChangePassword', 'yes (name)'],
    'POST /api/auth/change-password': ['success only; new session cookie', 'no'],
    'POST /api/drivers/:staffcode/password': ['the temporary password once, to the admin who set it (F3)', 'yes (temporary password, shown once)'],
    'POST /api/bus-fees/refresh-roster': ['count saved', 'no'],
    'POST /api/bus-washing/refresh': ['count saved', 'no']
};
const sample = (p) => p.replace(/:[A-Za-z_]+/g, 'x');
const scopeText = (rule) => {
    if (!rule) return 'driver: NO SCOPE RULE';
    if (rule.none) return `driver: not limited by id (${rule.none})`;
    const parts = [];
    for (const where of ['params', 'body', 'query']) {
        for (const [field, kind] of Object.entries(rule[where] || {})) parts.push(`${where}.${field} = own ${kind}`);
    }
    return `driver: ${parts.join('; ')}`;
};

const rows = routes.map((r) => {
    const key = `${r.method} ${r.path}`;
    const old = oldRows.get(key) || [];
    const roles = r.public ? null : rolesFor(r.method, sample(r.path));
    const access = r.public ? 'public (reason: authToken.js PUBLIC_ROUTES)' : (roles ? roles.join(', ') : 'NONE: refused for every role (default deny)');
    let records;
    if (r.public) records = old[col('how records are limited')] || 'n/a';
    else if (!roles) records = 'n/a (refused)';
    else if (roles.includes('driver')) records = scopeText(DRIVER_SCOPE.get(key)) + (roles.includes('admin') ? '; admin: all records (one office role)' : '');
    else records = 'admin only: all records (one office role)';
    const rule = RULES[key];
    const fields = rule ? (Object.keys(rule).length ? `checked: ${Object.keys(rule).join(', ')}` : 'no input (none accepted)')
        : OWN_CHECKS.has(key) ? (/\.js\b/.test(OWN_CHECKS.get(key)) ? `checked in ${OWN_CHECKS.get(key)}` : OWN_CHECKS.get(key))
            : r.method === 'GET' ? 'none (read; path/query ids only)'
                : r.method === 'DELETE' ? 'none (path ids only; checkInput refuses path parts over 100 characters)' : 'NO RULE';
    const limit = ROUTE_LIMITS.find(([m, re]) => m === r.method && re.test(sample(r.path)));
    const rate = limit ? `${limit[2]}/min` : `${GENERAL_LIMIT}/min (general)`;
    const log = key === 'POST /login' ? 'yes: every attempt (field names only)'
        : NOT_LOGGED.has(key) ? 'no (frequent GPS or simulator step; F14 limits)'
            : LOGGED_READS.has(key) ? 'yes: every successful download (who, whose record)'
                : r.method === 'GET' ? 'no (read)' : 'yes: on success (field names only)';
    const prefix = sample(r.path).split('/x')[0];
    const specific = prefix.length > 6 ? testFiles.filter(([, src]) => src.includes(prefix)).map(([f]) => f) : [];
    const tests = [...ROUTE_WIDE, ...specific.filter((f) => !/^(auth-required|role-policy)\./.test(f))].join('; ');
    const findings = (old[col('result')] || '').replace(/^read in full;?\s*/, '');
    const problems = [access.startsWith('NONE') && 'no role', records.includes('NO SCOPE') && 'no scope rule', fields === 'NO RULE' && 'no input rule'].filter(Boolean);
    const result = problems.length ? `CHECK: ${problems.join(', ')}` : `checked (Phase 5)${findings ? `; findings ${findings}` : ''}`;
    return [r.method, r.path, r.where, r.public ? 'public' : 'signed-in', access, records, fields,
        (RETURNED_NOW[key] || [])[0] || old[col('fields returned')] || 'not in Phase 2 list (new route)', (RETURNED_NOW[key] || [])[1] || old[col('personal data')] || 'see route', rate, log, tests, result];
});

const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
fs.writeFileSync(csvFile, [header.join(','), ...rows.map((r) => r.map(q).join(','))].join('\n') + '\n');
const count = (test) => rows.filter(test).length;
console.log(JSON.stringify({
    registered: routes.length, rows: rows.length,
    public: count((r) => r[3] === 'public'),
    adminOnly: count((r) => r[4] === 'admin'), adminAndDriver: count((r) => r[4] === 'admin, driver'), driverOnly: count((r) => r[4] === 'driver'),
    refusedForAll: count((r) => r[4].startsWith('NONE')),
    needsCheck: rows.filter((r) => r[12].startsWith('CHECK')).map((r) => `${r[0]} ${r[1]}: ${r[12]}`),
    newSincePhase2: rows.filter((r) => !oldRows.has(`${r[0]} ${r[1]}`)).map((r) => `${r[0]} ${r[1]}`),
    goneSincePhase2: [...oldRows.keys()].filter((k) => !rows.some((r) => `${r[0]} ${r[1]}` === k))
}, null, 2));
process.nextTick(() => process.kill(process.pid));
