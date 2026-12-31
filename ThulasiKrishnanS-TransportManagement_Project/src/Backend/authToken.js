// Sign-in sessions and password checks (DPDP "reasonable security safeguards").
// Uses only Node's built-in crypto — no extra packages.
//
// Sessions (finding F5, owner approved 2026-12-29):
//   - kept on the server; the browser only holds a random session ID in an HttpOnly, Secure,
//     SameSite=Strict cookie, so page scripts cannot read it;
//   - end after 30 minutes without use, after 8 hours in all, and at sign-out;
//   - are kept in this server process's memory: a restart signs everyone out, and running more
//     than one backend process would need a shared session store.
//   Requests that change data and rely on the cookie must carry the X-TMS-Client header
//   (cross-site request forgery: another site cannot add that header to a request).
//   Scripts and tests may send the session ID as "Authorization: Bearer <id>" instead.
//
// .env settings:
//   ADMIN_EMAIL           admin login email
//   ADMIN_PASSWORD_HASH   scrypt hash from `node scripts/hash_password.js` (preferred), or
//   ADMIN_PASSWORD        plain password (accepted, but a hash is safer)
//   Drivers: each has their own password, created by the admin (driverCredentials.js).
//   AUTH_TOKEN_SECRET and AUTH_TOKEN_HOURS are no longer used.

const crypto = require('crypto');

const SESSION_COOKIE = 'tms_session';
const CLIENT_HEADER = 'x-tms-client';
const IDLE_MS = 30 * 60 * 1000;
const MAX_MS = 8 * 60 * 60 * 1000;
const sessions = new Map(); // session ID -> { user, created, lastUsed }

const isLive = (entry, now) => now - entry.lastUsed <= IDLE_MS && now - entry.created <= MAX_MS;

function sweep(now) {
    for (const [id, entry] of sessions) if (!isLive(entry, now)) sessions.delete(id);
}

/**
 * Start a session for a signed-in user. Returns { token, expiresAt }: token is the session ID
 * (put it only in the cookie), expiresAt the latest moment it can last (8 hours).
 */
function issueToken({ sub, role, name, vehicleId, mustChangePassword }) {
    const now = Date.now();
    sweep(now);
    const id = crypto.randomBytes(32).toString('base64url');
    const user = {
        sub: String(sub),
        role,
        name: name || null,
        vehicleId: vehicleId ? String(vehicleId) : null,
        // A driver signed in with a temporary password may only change it (accessPolicy.js).
        ...(mustChangePassword ? { mustChangePassword: true } : {})
    };
    sessions.set(id, { user, created: now, lastUsed: now });
    return { token: id, expiresAt: new Date(now + MAX_MS).toISOString() };
}

/** The user of a live session (and mark it used), or null. */
function verifyToken(id) {
    if (!id || typeof id !== 'string') return null;
    const entry = sessions.get(id);
    if (!entry) return null;
    const now = Date.now();
    if (!isLive(entry, now)) {
        sessions.delete(id);
        return null;
    }
    entry.lastUsed = now;
    return { ...entry.user, sid: id, expiresAt: new Date(Math.min(now + IDLE_MS, entry.created + MAX_MS)).toISOString() };
}

// Told about sessions ended on purpose (server.js closes their live-update connections).
const endedListeners = [];
const onSessionsEnded = (fn) => endedListeners.push(fn);
function ended(ids) {
    if (ids.length) endedListeners.forEach((fn) => fn(ids));
}

/** End one session. */
function endSession(id) {
    if (id && sessions.delete(id)) ended([id]);
}

/** End the sessions of one user that match `which` (default: all of them). */
function endSessionsWhere(role, sub, which = () => true) {
    const ids = [];
    for (const [id, entry] of sessions) {
        if (entry.user.role === role && entry.user.sub === String(sub) && which(entry.user, id)) {
            sessions.delete(id);
            ids.push(id);
        }
    }
    ended(ids);
}

/** End every session of one user (e.g. after their password is set or changed). */
function endUserSessions(role, sub) {
    endSessionsWhere(role, sub);
}

/** A driver moved to another bus (or none): sessions made for the old bus end (finding F41). */
function endDriverSessionsNotOnBus(staffcode, vehicleId) {
    const bus = vehicleId ? String(vehicleId) : null;
    endSessionsWhere('driver', staffcode, (user) => user.vehicleId !== bus);
}

/** Read the session ID from a Cookie header. */
function sessionIdFromCookie(cookieHeader) {
    for (const part of String(cookieHeader || '').split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return part.slice(i + 1).trim() || null;
    }
    return null;
}

const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };

/** Put a new session in the response cookie. The ID is not sent anywhere else. */
function setSessionCookie(res, id) {
    res.cookie(SESSION_COOKIE, id, { ...COOKIE_OPTIONS, maxAge: MAX_MS });
    res.set('Cache-Control', 'no-store');
}

function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS);
    res.set('Cache-Control', 'no-store');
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
// Brute-force protection (finding F35). Failures are counted for 15 minutes:
//   5 per address + account, 20 per account from any address, 50 per address over any accounts.
// When a limit is reached, sign-in is refused there (even with the right password) until the
// window ends. Kept in memory, at most MAX_FAILURE_ENTRIES entries (oldest dropped first); a
// restart clears them. The address is the client's only when TRUST_PROXY names the proxy.
// ---------------------------------------------------------------------------
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const FAILURE_LIMITS = { pair: 5, account: 20, address: 50 };
const MAX_FAILURE_ENTRIES = 20000;
const failures = new Map(); // key -> { count, first }

const accountOf = (username) => String(username || '').trim().toLowerCase();
const failureKeys = (req, username) => [
    ['pair', `p|${req.ip}|${accountOf(username)}`],
    ['account', `a|${accountOf(username)}`],
    ['address', `i|${req.ip}`]
];

function liveEntry(key, now) {
    const entry = failures.get(key);
    if (!entry) return null;
    if (now - entry.first >= FAILURE_WINDOW_MS) {
        failures.delete(key);
        return null;
    }
    return entry;
}

/** Milliseconds until sign-in may be tried again here for this account (0 = now). */
function loginLockedFor(req, username) {
    const now = Date.now();
    let wait = 0;
    for (const [kind, key] of failureKeys(req, username)) {
        const entry = liveEntry(key, now);
        if (entry && entry.count >= FAILURE_LIMITS[kind]) wait = Math.max(wait, entry.first + FAILURE_WINDOW_MS - now);
    }
    return wait;
}

function makeRoom(now) {
    if (failures.size < MAX_FAILURE_ENTRIES) return;
    for (const key of [...failures.keys()]) liveEntry(key, now); // drop expired ones
    while (failures.size >= MAX_FAILURE_ENTRIES) failures.delete(failures.keys().next().value); // then the oldest
}

function recordLoginFailure(req, username) {
    const now = Date.now();
    for (const [, key] of failureKeys(req, username)) {
        const entry = liveEntry(key, now);
        if (entry) entry.count += 1;
        else {
            makeRoom(now);
            failures.set(key, { count: 1, first: now });
        }
    }
}

/** After a successful sign-in: forget this address's failures for the account (not the account-wide count). */
function clearLoginFailures(req, username) {
    failures.delete(failureKeys(req, username)[0][1]);
}

const loginFailureEntries = () => failures.size;

// ---------------------------------------------------------------------------
// Express middleware
// ---------------------------------------------------------------------------

// Routes that work without logging in
const PUBLIC_ROUTES = [
    { method: 'POST', path: /^\/login\/?$/ },
    // Sign-out ends only the caller's own session, and must work even after it has expired
    { method: 'POST', path: /^\/api\/auth\/logout\/?$/ },
    { method: 'GET', path: /^\/api\/health\/?$/ },
    // GPS hardware cannot log in
    { method: 'POST', path: /^\/api\/registerDevice\/?$/ },
    { method: 'POST', path: /^\/api\/updateDeviceLocation\/?$/ },
    // Driver tracking page served by the backend itself
    { method: 'GET', path: /^\/driver-app\/?$/ },
    // Privacy notice and privacy contact must be readable before login (DPDP)
    { method: 'GET', path: /^\/api\/privacy\/notice\/?$/ }
];

/** Where the session ID came from: a Bearer header (scripts, tests) or the cookie (browsers). */
function sessionFrom(req) {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) return { id: header.slice(7).trim(), viaCookie: false };
    const id = sessionIdFromCookie(req.headers.cookie);
    return id ? { id, viaCookie: true } : { id: null, viaCookie: false };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const isPublicRoute = (req) => PUBLIC_ROUTES.some((r) => r.method === req.method && r.path.test(req.path));

/** Require a live session on every route except PUBLIC_ROUTES. Sets req.user. */
function requireAuth(req, res, next) {
    if (req.method === 'OPTIONS') return next();
    const { id, viaCookie } = sessionFrom(req);
    // A change made with the browser's cookie must come from this app's own pages.
    if (viaCookie && !SAFE_METHODS.has(req.method) && req.get(CLIENT_HEADER) !== 'web') {
        return res.status(403).json({ success: false, message: 'Request refused. Please reload the page.', code: 'CLIENT_HEADER_REQUIRED' });
    }
    const user = verifyToken(id);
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
    endSession,
    endUserSessions,
    endDriverSessionsNotOnBus,
    onSessionsEnded,
    sessionIdFromCookie,
    setSessionCookie,
    clearSessionCookie,
    SESSION_COOKIE,
    hashPassword,
    checkPassword,
    loginLockedFor,
    recordLoginFailure,
    clearLoginFailures,
    loginFailureEntries,
    requireAuth,
    requireRole,
    isPublicRoute
};
