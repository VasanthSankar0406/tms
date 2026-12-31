// Lists every HTTP route the backend really registers, with file:line.
// It loads the real server.js and routers, but replaces the MySQL driver and the
// mailer with stubs, so nothing connects to a database or sends anything, and the
// HTTP server never starts listening.
//
// Usage (from the project folder):
//   node security-audit/tools/list-routes.js            -> prints JSON
//   node security-audit/tools/list-routes.js --csv FILE -> writes the route CSV skeleton
'use strict';
const path = require('path');
const fs = require('fs');
const Module = require('module');

const backendDir = path.resolve(__dirname, '../../src/Backend');
const backendRequire = Module.createRequire(path.join(backendDir, 'server.js'));

// --- stubs -----------------------------------------------------------------
const fakeConnection = () => {
    const c = {
        connect() { /* never calls back: server never listens */ },
        query() { throw new Error('stub: no database in route listing'); },
        on() {},
        end() {},
    };
    c.promise = () => ({ query: async () => { throw new Error('stub'); } });
    return c;
};
const mysqlStub = { createConnection: fakeConnection, createPool: fakeConnection };
const mailerStub = { createTransport: () => ({ sendMail: async () => { throw new Error('stub'); } }) };
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'mysql2' || request === 'mysql' || request === 'mysql2/promise') return mysqlStub;
    if (request === 'nodemailer') return mailerStub;
    return origLoad.apply(this, arguments);
};
process.exit = (code) => { throw new Error(`server tried to exit (${code})`); };

// --- mark role-check middleware ---------------------------------------------
const authToken = backendRequire('./authToken');
const origRequireRole = authToken.requireRole;
authToken.requireRole = (...roles) => {
    const fn = origRequireRole(...roles);
    fn.__roles = roles;
    return fn;
};

// --- record every route registration -----------------------------------------
const express = backendRequire('express');
const RouterProto = express.Router;
const routes = [];
const projectRoot = path.resolve(__dirname, '../..');
const callerLocation = () => {
    const lines = String(new Error().stack).split('\n').slice(1);
    for (const l of lines) {
        const m = l.match(/\(?([A-Za-z]:[^():]+|\/[^():]+):(\d+):\d+\)?\s*$/);
        if (!m) continue;
        const file = m[1];
        if (file.includes('node_modules') || file === __filename || file.startsWith('node:')) continue;
        return `${path.relative(projectRoot, file).replace(/\\/g, '/')}:${m[2]}`;
    }
    return 'unknown';
};
const origRoute = RouterProto.route;
RouterProto.route = function (p) {
    const route = origRoute.call(this, p);
    const where = callerLocation();
    const router = this;
    const methodNames = ['get', 'post', 'put', 'patch', 'delete', 'all', 'options', 'head'];
    for (const m of methodNames) {
        const orig = route[m];
        route[m] = function (...handlers) {
            const flat = handlers.flat(Infinity);
            const roles = flat.filter((h) => h && h.__roles).flatMap((h) => h.__roles);
            routes.push({ method: m.toUpperCase(), path: p, where, router, handlers: flat.length, roles });
            return orig.apply(this, handlers);
        };
    }
    return route;
};

// --- load the real server ---------------------------------------------------------
let app;
const origCreateServer = require('http').createServer;
require('http').createServer = (a) => { app = a; return origCreateServer(a); };
backendRequire('./server.js');

// Mount prefixes: find which router object is mounted where on the app.
const mountOf = new Map();
for (const layer of app._router.stack) {
    if (layer.name === 'router' && layer.handle) {
        const prefix = layer.regexp && layer.regexp.fast_slash ? '' : String(layer.regexp);
        mountOf.set(layer.handle, prefix);
    }
}

const { PUBLIC_ROUTES } = (() => {
    const src = fs.readFileSync(path.join(backendDir, 'authToken.js'), 'utf8');
    const block = src.slice(src.indexOf('const PUBLIC_ROUTES'), src.indexOf('];', src.indexOf('const PUBLIC_ROUTES')) + 2);
    // eslint-disable-next-line no-new-func
    return { PUBLIC_ROUTES: new Function(`${block}; return PUBLIC_ROUTES;`)() };
})();

const out = routes.map((r) => {
    const prefix = r.router === app._router ? '' : (mountOf.has(r.router) ? mountOf.get(r.router) : '?');
    const full = `${prefix}${r.path}`;
    const samplePath = String(full).replace(/:[A-Za-z_]+/g, 'x');
    const isPublic = PUBLIC_ROUTES.some((pr) => pr.method === r.method && pr.path.test(samplePath));
    return { method: r.method, path: full, where: r.where, public: isPublic, roles: r.roles.join('|') };
});

module.exports = { routes: out, backendDir, backendRequire };

if (require.main === module) {
    const csvIdx = process.argv.indexOf('--csv');
    if (csvIdx > -1) {
        const file = process.argv[csvIdx + 1];
        const header = 'method,path,file:line,public or signed-in,roles allowed,how records are limited,fields accepted,fields returned,personal data,rate limit,activity log,test name,result';
        const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows = out.map((r) => [r.method, r.path, r.where, r.public ? 'public' : 'signed-in',
            r.roles || 'any signed-in (no role check)', '', '', '', '', '', '', '', ''].map(q).join(','));
        fs.writeFileSync(file, [header, ...rows].join('\n') + '\n');
        console.log(`routes registered: ${out.length}; rows written: ${rows.length}`);
    } else {
        console.log(JSON.stringify(out, null, 2));
    }
    process.nextTick(() => process.kill(process.pid));
}
