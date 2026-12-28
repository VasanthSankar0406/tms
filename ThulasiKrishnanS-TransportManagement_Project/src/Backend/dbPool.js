// Database pool for the backend (finding F23). (The older db.js is not used by server.js.)
//
// The app uses one connection *pool*. Plain queries (`pool.query`, `pool.promise().query`)
// take any free connection. A transaction must run on ONE connection taken from the pool,
// so other requests' queries cannot fall inside it: use withTransaction() (or getConnection()
// and release it yourself). A pool has no beginTransaction(), so a transaction opened on the
// pool itself fails loudly instead of silently mixing requests.
const mysql = require('mysql2');

function createDatabase(settings) {
    return mysql.createPool({
        ...settings,
        waitForConnections: true,
        connectionLimit: Math.max(1, Number(process.env.DB_POOL_SIZE) || 10),
        queueLimit: 0
    });
}

/** Take one connection from the pool (callback-style PoolConnection, so `.promise()` works). */
function getConnection(pool) {
    return new Promise((resolve, reject) => {
        pool.getConnection((err, connection) => (err ? reject(err) : resolve(connection)));
    });
}

/**
 * Run work(connection) inside a transaction on one pooled connection.
 * Commits if work resolves; rolls back and rethrows if it throws. The connection is always
 * given back; if the rollback itself fails the connection is destroyed instead of reused,
 * because its transaction state is unknown.
 */
async function withTransaction(pool, work) {
    const connection = await getConnection(pool);
    let reusable = true;
    try {
        await connection.promise().beginTransaction();
        const result = await work(connection);
        await connection.promise().commit();
        return result;
    } catch (error) {
        try {
            await connection.promise().rollback();
        } catch (rollbackError) {
            reusable = false;
            console.error('[db] Rollback failed; closing that connection:', rollbackError.message);
        }
        throw error;
    } finally {
        if (reusable) connection.release();
        else connection.destroy();
    }
}

module.exports = { createDatabase, getConnection, withTransaction };
