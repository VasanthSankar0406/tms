// An in-memory stand-in for a mysql2 pool, for tests that must not touch a database.
// Like a real pool, the pool object itself cannot hold a transaction: beginTransaction /
// commit / rollback on it fail. Connections from getConnection() can, and every call is
// recorded in `events` as [connectionName, action, sql?] so tests can see where it ran.
'use strict';

function makeConnection(name, events, respond, canHoldTransaction, onTransaction) {
    const run = (sql, params) => {
        events.push([name, 'query', String(sql).replace(/\s+/g, ' ').trim()]);
        return respond(String(sql), params || [], name); // returns [rows, fields]
    };
    const tx = (action) => {
        events.push([name, action]);
        if (!canHoldTransaction) throw new Error(`${action} called on the shared pool`);
        if (onTransaction) onTransaction(name, action);
    };
    const later = (cb, fn) => setImmediate(() => {
        let out;
        try { out = fn(); } catch (error) { return cb(error); }
        return cb(null, out);
    });
    const promiseApi = {
        query: async (sql, params) => run(sql, params),
        execute: async (sql, params) => run(sql, params),
        beginTransaction: async () => tx('begin'),
        commit: async () => tx('commit'),
        rollback: async () => tx('rollback')
    };
    return {
        name,
        promise: () => promiseApi,
        query(sql, params, cb) {
            if (typeof params === 'function') { cb = params; params = []; }
            later((err, out) => cb(err, err ? undefined : out[0]), () => run(sql, params));
        },
        beginTransaction(cb) { later(cb, () => tx('begin')); },
        commit(cb) { later(cb, () => tx('commit')); },
        rollback(cb) { later(() => cb(), () => tx('rollback')); }
    };
}

/**
 * respond(sql, params, connectionName) returns the [rows] (or [result]) a query should give;
 * for promise-style queries it may return a Promise (e.g. to imitate a row lock).
 * onTransaction(connectionName, 'begin' | 'commit' | 'rollback') is called for pooled connections.
 */
function fakePool(respond = () => [[]], { onTransaction } = {}) {
    const events = [];
    let count = 0;
    const pool = makeConnection('pool', events, respond, false, null);
    pool.getConnection = (cb) => {
        const connection = makeConnection(`conn-${++count}`, events, respond, true, onTransaction);
        connection.release = () => events.push([connection.name, 'release']);
        connection.destroy = () => events.push([connection.name, 'destroy']);
        setImmediate(() => cb(null, connection));
    };
    return { pool, events };
}

module.exports = { fakePool };
