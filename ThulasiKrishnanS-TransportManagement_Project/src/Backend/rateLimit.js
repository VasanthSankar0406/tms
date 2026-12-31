// Request limits (finding F37). Counted per signed-in user, or per address for requests
// without sign-in (GPS devices), in fixed one-minute windows, in this server's memory.
// Behind a proxy every client has the proxy's address until 'trust proxy' is set (finding F35).
'use strict';

const WINDOW_MS = 60 * 1000;
const MAX_KEYS = 50000;

// Costly routes and their limit per minute. Everything else: GENERAL_LIMIT.
const ROUTE_LIMITS = [
    ['POST', /^\/importTravellers\/?$/, 10],
    ['POST', /^\/api\/bus-fees\/(bulk-import|reconcile-paid-list)\/?$/, 10],
    ['POST', /^\/api\/bus-fees\/send-reminder\/?$/, 5],
    ['POST', /^\/api\/dispatch-notifications\/?$/, 5],
    ['POST', /^\/api\/drivers\/[^/]+\/password\/?$/, 20],
    ['POST', /^\/api\/emergency-alerts\/?$/, 10],
    ['POST', /^\/api\/registerDevice\/?$/, 10],
    ['POST', /^\/api\/(updateDeviceLocation|trip\/gps-update)\/?$/, 120],
    ['GET', /^\/api\/privacy\/export\//, 20]
];
const GENERAL_LIMIT = 600;

const counters = new Map(); // `${rule}|${who}` -> { start, count }

function limitFor(req) {
    const index = ROUTE_LIMITS.findIndex(([method, re]) => method === req.method && re.test(req.path));
    return index >= 0 ? { rule: `r${index}`, max: ROUTE_LIMITS[index][2] } : { rule: 'all', max: GENERAL_LIMIT };
}

function sweep(now) {
    for (const [key, entry] of counters) if (now - entry.start >= WINDOW_MS) counters.delete(key);
}

/** Use after requireAuth, so signed-in users are counted by who they are. */
function rateLimit(req, res, next) {
    if (req.method === 'OPTIONS') return next();
    const now = Date.now();
    const { rule, max } = limitFor(req);
    const who = req.user ? `${req.user.role}:${req.user.sub}` : `ip:${req.ip}`;
    const key = `${rule}|${who}`;
    let entry = counters.get(key);
    if (!entry || now - entry.start >= WINDOW_MS) {
        if (counters.size >= MAX_KEYS) sweep(now);
        entry = { start: now, count: 0 };
        counters.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.start + WINDOW_MS - now) / 1000))));
        return res.status(429).json({ success: false, message: 'Too many requests. Please wait a minute and try again.', code: 'RATE_LIMITED' });
    }
    return next();
}

module.exports = { rateLimit, ROUTE_LIMITS, GENERAL_LIMIT };
