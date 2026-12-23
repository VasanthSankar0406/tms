const express = require('express');
const router = express.Router();
const {
    issueToken,
    checkPassword,
    loginLockedFor,
    recordLoginFailure,
    clearLoginFailures
} = require('../authToken');

// Credentials come only from .env (never from source code):
//   ADMIN_EMAIL + ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD)
//   DRIVER_PASSWORD_HASH (or DRIVER_PASSWORD) — shared by drivers until per-driver passwords exist
router.post('/login', (req, res) => {
    const { username, password, role } = req.body || {};

    if (!username || !password || !role) {
        return res.status(400).json({ success: false, message: 'All fields are required' });
    }

    const lockedMs = loginLockedFor(req, username);
    if (lockedMs) {
        return res.status(429).json({
            success: false,
            message: `Too many failed attempts. Try again in ${Math.ceil(lockedMs / 60000)} minute(s).`
        });
    }

    // Admin login
    if (role === 'admin') {
        const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
        const passwordConfig = { hash: process.env.ADMIN_PASSWORD_HASH, plain: process.env.ADMIN_PASSWORD };

        if (!adminEmail || (!passwordConfig.hash && !passwordConfig.plain)) {
            console.error('[auth] Admin login is not configured: set ADMIN_EMAIL and ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD) in .env');
            return res.status(503).json({ success: false, message: 'Admin login is not configured on the server.' });
        }

        const emailOk = String(username).trim().toLowerCase() === adminEmail;
        const passwordOk = checkPassword(password, passwordConfig);

        if (emailOk && passwordOk) {
            clearLoginFailures(req, username);
            const { token, expiresAt } = issueToken({ sub: adminEmail, role: 'admin', name: adminEmail });
            return res.json({
                success: true,
                message: 'Admin login successful',
                token,
                expiresAt,
                adminInfo: { email: adminEmail }
            });
        }

        recordLoginFailure(req, username);
        return res.status(401).json({ success: false, message: 'Invalid admin credentials' });
    }

    // Driver login
    if (role === 'driver') {
        const passwordConfig = { hash: process.env.DRIVER_PASSWORD_HASH, plain: process.env.DRIVER_PASSWORD };
        if (!passwordConfig.hash && !passwordConfig.plain) {
            console.error('[auth] Driver login is not configured: set DRIVER_PASSWORD_HASH (or DRIVER_PASSWORD) in .env');
            return res.status(503).json({ success: false, message: 'Driver login is not configured on the server.' });
        }

        const connection = req.app.locals.connection;
        connection.query('SELECT staffcode, staffname, vehicleid FROM driver WHERE staffcode = ?', [String(username).trim()], (err, results) => {
            if (err) {
                console.error('Driver login database error:', err.message);
                return res.status(500).json({ success: false, message: 'Database error' });
            }

            if (results && results.length > 0 && checkPassword(password, passwordConfig)) {
                clearLoginFailures(req, username);
                const driver = results[0];
                const { token, expiresAt } = issueToken({
                    sub: driver.staffcode,
                    role: 'driver',
                    name: driver.staffname,
                    vehicleId: driver.vehicleid
                });
                return res.json({
                    success: true,
                    message: 'Driver login successful',
                    token,
                    expiresAt,
                    driverInfo: { staffcode: driver.staffcode, vehicleId: driver.vehicleid || null }
                });
            }

            recordLoginFailure(req, username);
            return res.status(401).json({ success: false, message: 'Invalid driver credentials' });
        });
        return undefined;
    }

    return res.status(400).json({ success: false, message: 'Unknown role' });
});

// Who am I? (used by the frontend to check a stored token is still valid)
router.get('/api/auth/me', (req, res) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Please log in again.' });
    const { sub, role, name, vehicleId, exp } = req.user;
    res.json({ success: true, user: { id: sub, role, name, vehicleId, expiresAt: new Date(exp * 1000).toISOString() } });
});

module.exports = router;
