// Sites the app's own pages are served from. Used by CORS, by the Origin check on changes,
// and for where the internship letter may be shown in a frame (finding F37).
// The plain-http LAN addresses cannot keep the Secure session cookie (finding F5); use HTTPS there.
'use strict';

const ALLOWED_ORIGINS = [
    'http://localhost:3000', 'http://localhost:3001', 'https://localhost:3000', 'https://localhost:3001',
    'http://127.0.0.1:3000', 'http://127.0.0.1:3001', 'https://127.0.0.1:3000', 'https://127.0.0.1:3001',
    'http://10.13.14.129:3000', 'http://10.13.14.129:5000', 'https://10.13.14.129:3000', 'https://10.13.14.129:5000',
    'http://10.204.6.129:3000', 'http://10.204.6.129:5000', 'https://10.204.6.129:3000', 'https://10.204.6.129:5000'
];

module.exports = { ALLOWED_ORIGINS };
