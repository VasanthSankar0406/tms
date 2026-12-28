// Loads the real Express app for tests and lists every route it registers.
'use strict';

/** A connection that fails the test if any route touches the database. */
const noDatabase = () => {
    const fail = () => { throw new Error('This request reached the database'); };
    return { query: fail, promise: () => ({ query: fail, beginTransaction: fail }), beginTransaction: fail };
};

function loadApp({ connection } = {}) {
    const { app, server, io } = require('../../server');
    app.locals.connection = connection || noDatabase();
    return { app, server, io };
}

/** Every route registered on the app (method, path), read from the live router. */
function listRoutes(app) {
    const out = [];
    for (const layer of app._router.stack) {
        if (layer.route) {
            for (const m of Object.keys(layer.route.methods)) out.push({ method: m.toUpperCase(), path: layer.route.path });
        } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
            for (const inner of layer.handle.stack) {
                if (!inner.route) continue;
                for (const m of Object.keys(inner.route.methods)) out.push({ method: m.toUpperCase(), path: inner.route.path });
            }
        }
    }
    return out;
}

/** Turn '/api/x/:id' into a concrete path. */
const samplePath = (p) => String(p).replace(/:[A-Za-z_]+/g, 'test-1');

module.exports = { loadApp, listRoutes, samplePath, noDatabase };
