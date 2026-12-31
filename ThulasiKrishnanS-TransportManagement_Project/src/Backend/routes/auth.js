const express = require('express');
const router = express.Router();
const {
    issueToken,
    endSession,
    endUserSessions,
    sessionIdFromCookie,
    setSessionCookie,
    clearSessionCookie,
    checkPassword,
    loginLockedFor,
    recordLoginFailure,
    clearLoginFailures
} = require('../authToken');
const { checkDriverPassword, setTemporaryPassword, newPasswordProblem, changePassword } = require('../driverCredentials');

/** Start a new session in the cookie, ending any session this browser already had (no session fixation). */
function startSession(req, res, user) {
    endSession(sessionIdFromCookie(req.headers.cookie));
    const { token, expiresAt } = issueToken(user);
    setSessionCookie(res, token);
    return expiresAt;
}

// Credentials come only from .env (never from source code):
//   ADMIN_EMAIL + ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD)
//   Drivers: their own password, created by the admin (driverCredentials.js)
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
            const expiresAt = startSession(req, res, { sub: adminEmail, role: 'admin', name: adminEmail });
            return res.json({
                success: true,
                message: 'Admin login successful',
                role: 'admin',
                expiresAt,
                adminInfo: { email: adminEmail }
            });
        }

        recordLoginFailure(req, username);
        return res.status(401).json({ success: false, message: 'Invalid admin credentials' });
    }

    // Driver login: each driver's own password (driverCredentials.js, finding F3).
    if (role === 'driver') {
        const staffcode = String(username).trim();
        const refuse = () => {
            recordLoginFailure(req, username);
            return res.status(401).json({
                success: false,
                message: 'Invalid driver credentials. If you have not been given your own password yet, please ask the transport office.'
            });
        };
        (async () => {
            const connection = req.app.locals.connection;
            const [results] = await connection.promise().query('SELECT staffcode, staffname, vehicleid FROM driver WHERE staffcode = ?', [staffcode]);
            const driver = results && results[0];
            // The password is checked even for an unknown staff code, so both take the same time.
            const { ok, credential } = await checkDriverPassword(connection, driver ? driver.staffcode : staffcode, password);
            if (!driver || !ok) return refuse();
            clearLoginFailures(req, username);
            const mustChangePassword = Boolean(credential.must_change);
            const expiresAt = startSession(req, res, {
                sub: driver.staffcode,
                role: 'driver',
                name: driver.staffname,
                vehicleId: driver.vehicleid,
                mustChangePassword
            });
            return res.json({
                success: true,
                message: mustChangePassword ? 'Please choose your own password.' : 'Driver login successful',
                role: 'driver',
                expiresAt,
                mustChangePassword,
                driverInfo: { staffcode: driver.staffcode, vehicleId: driver.vehicleid || null }
            });
        })().catch((err) => {
            console.error('Driver login database error:', err.message);
            res.status(500).json({ success: false, message: 'Database error' });
        });
        return undefined;
    }

    return res.status(400).json({ success: false, message: 'Unknown role' });
});

// Sign-out: ends the session on the server and clears the cookie. Works without a session too.
router.post('/api/auth/logout', (req, res) => {
    if (req.user) endSession(req.user.sid);
    endSession(sessionIdFromCookie(req.headers.cookie));
    clearSessionCookie(res);
    res.json({ success: true, message: 'Signed out.' });
});

// Who am I? (used by the frontend to check the session is still valid)
router.get('/api/auth/me', (req, res) => {
    if (!req.user) return res.status(401).json({ success: false, message: 'Please log in again.' });
    const { sub, role, name, vehicleId, expiresAt, mustChangePassword } = req.user;
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, user: { id: sub, role, name, vehicleId, expiresAt, mustChangePassword: Boolean(mustChangePassword) } });
});

// Admin creates a one-time temporary password for a driver (admin only, see accessPolicy.js).
// It is shown once; the driver must change it at first sign-in.
router.post('/api/drivers/:staffcode/password', async (req, res) => {
    try {
        const connection = req.app.locals.connection;
        const [rows] = await connection.promise().query('SELECT staffcode, staffname, vehicleid FROM driver WHERE staffcode = ?', [String(req.params.staffcode)]);
        if (!rows.length) return res.status(404).json({ success: false, message: 'Driver not found' });
        const temporaryPassword = await setTemporaryPassword(connection, rows[0].staffcode, req.user.sub);
        // The driver's existing sessions end: they sign in again with the new password.
        endUserSessions('driver', rows[0].staffcode);
        res.set('Cache-Control', 'no-store');
        return res.json({
            success: true,
            message: 'Temporary password created. Give it to the driver privately; they must change it when they sign in.',
            staffcode: rows[0].staffcode,
            temporaryPassword
        });
    } catch (err) {
        console.error('Set driver password error:', err.message);
        return res.status(500).json({ success: false, message: 'Database error' });
    }
});

// A signed-in driver changes their own password (driver only, see accessPolicy.js).
router.post('/api/auth/change-password', async (req, res) => {
    const { current_password, new_password } = req.body || {};
    const staffcode = String(req.user.sub);
    const lockedMs = loginLockedFor(req, staffcode);
    if (lockedMs) {
        return res.status(429).json({ success: false, message: `Too many failed attempts. Try again in ${Math.ceil(lockedMs / 60000)} minute(s).` });
    }
    try {
        const connection = req.app.locals.connection;
        const { ok, credential } = await checkDriverPassword(connection, staffcode, current_password);
        if (!ok) {
            recordLoginFailure(req, staffcode);
            // 400, not 401: the session is valid, and the app signs people out on any 401.
            return res.status(400).json({ success: false, message: 'The current password is not correct.' });
        }
        const problem = newPasswordProblem(staffcode, current_password, new_password);
        if (problem) return res.status(400).json({ success: false, message: problem });
        await changePassword(connection, staffcode, new_password, credential);
        clearLoginFailures(req, staffcode);
        // Every session of this driver ends, including this one; a new session goes in the cookie.
        endUserSessions('driver', staffcode);
        const { token, expiresAt } = issueToken({ sub: staffcode, role: 'driver', name: req.user.name, vehicleId: req.user.vehicleId });
        setSessionCookie(res, token);
        return res.json({ success: true, message: 'Password changed.', role: 'driver', expiresAt });
    } catch (err) {
        console.error('Change password error:', err.message);
        return res.status(500).json({ success: false, message: 'Database error' });
    }
});

module.exports = router;
