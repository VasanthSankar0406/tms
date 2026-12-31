// Security headers and the Origin check on changes (finding F37). No extra packages.
'use strict';
const { ALLOWED_ORIGINS } = require('./allowedOrigins');

// Opened by the app inside a frame (InternshipPlacement.js), so it may be framed by the app's own sites.
const FRAMEABLE = [/^\/api\/internships\/[^/]+\/letter\/?$/];

/** Headers for every response. Pages served by this server may replace the Content-Security-Policy. */
function securityHeaders(req, res, next) {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    // Answers hold personal data: browsers and proxies must not keep copies.
    res.setHeader('Cache-Control', 'no-store');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (FRAMEABLE.some((re) => re.test(req.path))) {
        res.setHeader('Content-Security-Policy', `frame-ancestors 'self' ${ALLOWED_ORIGINS.join(' ')}`);
    } else {
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    }
    return next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * A request that changes data and says it comes from a web page must come from one of the
 * app's own sites, or from this server's own pages. Requests without Origin (GPS devices,
 * scripts) carry no browser cookie risk and pass; sign-in is still checked after this.
 */
function checkOrigin(req, res, next) {
    const origin = req.headers.origin;
    if (SAFE_METHODS.has(req.method) || !origin) return next();
    const own = `${req.protocol}://${req.get('host')}`;
    if (origin === own || ALLOWED_ORIGINS.includes(origin)) return next();
    return res.status(403).json({ success: false, message: 'Request refused: it did not come from this application.', code: 'ORIGIN_REFUSED' });
}

module.exports = { securityHeaders, checkOrigin };
