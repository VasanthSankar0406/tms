// Login tokens and password checks (DPDP "reasonable security safeguards").
// Uses only Node's built-in crypto — no extra packages.
//
// .env settings:
//   AUTH_TOKEN_SECRET     long random string used to sign tokens (generate one with
//                         `node scripts/hash_password.js --secret`). If missing, a random secret is
//                         used for this run only, so everyone is logged out when the server restarts.
//   AUTH_TOKEN_HOURS      token lifetime in hours (default 12)
//   ADMIN_EMAIL           admin login email
//   ADMIN_PASSWORD_HASH   scrypt hash from `node scripts/hash_password.js` (preferred), or
//   ADMIN_PASSWORD        plain password (accepted, but a hash is safer)
//   Drivers: each has their own password, created by the admin (driverCredentials.js).
//   The former shared DRIVER_PASSWORD / DRIVER_PASSWORD_HASH settings are no longer used.

const crypto = require('crypto');

let secret = process.env.AUTH_TOKEN_SECRET;
if (!secret || secret.length < 32) {
    secret = crypto.randomBytes(48).toString('hex');
    console.warn('[auth] AUTH_TOKEN_SECRET is not set (or shorter than 32 chars). Using a temporary secret: ' +
        'all users will be logged out when the server restarts. Set AUTH_TOKEN_SECRET in .env.');
}

const TOKEN_HOURS = Math.max(1, Number(process.env.AUTH_TOKEN_HOURS) || 12);

const b64url = (input) => Buffer.from(input).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

/** Create a signed token: base64url(payload).signature */
function issueToken({ sub, role, name, vehicleId, mustChangePassword }) {
    const payload = {
        sub: String(sub),
        role,
        name: name || null,
        vehicleId: vehicleId ? String(vehicleId) : null,
        // A driver signed in with a temporary password may only change it (accessPolicy.js).
        ...(mustChangePassword ? { mustChangePassword: true } : {}),
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + TOKEN_HOURS * 3600
    };
    const body = b64url(JSON.stringify(payload));
    return { token: `${body}.${sign(body)}`, expiresAt: new Date(payload.exp * 1000).toISOString() };
}

/** Return the payload of a valid, unexpired token, or null. */
function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const [body, signature] = token.split('.');
    if (!body || !signature) return null;
    const expected = sign(body);
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
        const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
        return payload;
    } catch (_) {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Passwords: "scrypt$<salt hex>$<hash hex>"
// ---------------------------------------------------------------------------
function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(String(password), salt, 64);
    return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function safeEqualStrings(a, b) {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

/**
 * Check a password against a stored scrypt hash (preferred) or a plain value from .env.
 * Returns false when neither is configured.
 */
function checkPassword(password, { hash, plain }) {
    if (!password) return false;
    if (hash) {
        const [scheme, saltHex, hashHex] = String(hash).split('$');
        if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
        const expected = Buffer.from(hashHex, 'hex');
        const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length);
        return crypto.timingSafeEqual(actual, expected);
    }
    if (plain) return safeEqualStrings(String(password).trim(), String(plain).trim());
    return false;
}

// ---------------------------------------------------------------------------
// Brute-force protection: 5 failed logins per username+IP lock it for 15 minutes
// ---------------------------------------------------------------------------
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map();

const failureKey = (req, username) => `${req.ip}|${String(username || '').trim().toLowerCase()}`;

function loginLockedFor(req, username) {
    const entry = failures.get(failureKey(req, username));
    if (!entry || entry.count < MAX_FAILURES) return 0;
    const remaining = entry.first + LOCK_MS - Date.now();
    if (remaining <= 0) {
        failures.delete(failureKey(req, username));
        return 0;
    }
    return remaining;
}

function recordLoginFailure(req, username) {
    const key = failureKey(req, username);
    const entry = failures.get(key);
    if (!entry || entry.first + LOCK_MS < Date.now()) failures.set(key, { count: 1, first: Date.now() });
    else entry.count += 1;
}

function clearLoginFailures(req, username) {
    failures.delete(failureKey(req, username));
}

// ---------------------------------------------------------------------------
// Express middleware
// ---------------------------------------------------------------------------

// Routes that work without logging in
const PUBLIC_ROUTES = [
    { method: 'POST', path: /^\/login\/?$/ },
    { method: 'GET', path: /^\/api\/health\/?$/ },
    // GPS hardware cannot log in
    { method: 'POST', path: /^\/api\/registerDevice\/?$/ },
    { method: 'POST', path: /^\/api\/updateDeviceLocation\/?$/ },
    // Driver tracking page served by the backend itself
    { method: 'GET', path: /^\/driver-app\/?$/ },
    // Privacy notice and privacy contact must be readable before login (DPDP)
    { method: 'GET', path: /^\/api\/privacy\/notice\/?$/ }
];

// GET routes that browsers open directly (iframe / img / new tab) — token may come as ?token=
const QUERY_TOKEN_ROUTES = [/^\/api\/internships\/[^/]+\/letter\/?$/];

function tokenFrom(req) {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) return header.slice(7).trim();
    if (req.method === 'GET' && QUERY_TOKEN_ROUTES.some((re) => re.test(req.path)) && typeof req.query.token === 'string') {
        return req.query.token;
    }
    return null;
}

const isPublicRoute = (req) => PUBLIC_ROUTES.some((r) => r.method === req.method && r.path.test(req.path));

/** Require a valid login token on every route except PUBLIC_ROUTES. Sets req.user. */
function requireAuth(req, res, next) {
    if (req.method === 'OPTIONS') return next();
    const user = verifyToken(tokenFrom(req));
    if (user) {
        req.user = user;
        return next();
    }
    if (isPublicRoute(req)) return next();
    return res.status(401).json({ success: false, message: 'Please log in again.', code: 'AUTH_REQUIRED' });
}

/** Allow only the given roles (use after requireAuth). */
const requireRole = (...roles) => (req, res, next) => {
    if (req.user && roles.includes(req.user.role)) return next();
    return res.status(403).json({ success: false, message: 'You do not have access to this.' });
};

module.exports = {
    issueToken,
    verifyToken,
    hashPassword,
    checkPassword,
    loginLockedFor,
    recordLoginFailure,
    clearLoginFailures,
    requireAuth,
    requireRole,
    isPublicRoute
};
