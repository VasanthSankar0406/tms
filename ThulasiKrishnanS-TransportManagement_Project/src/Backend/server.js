// Settings first: some modules read them when they are loaded (finding F7).
require('./settings').loadSettings();
const { requiredSettingsProblems } = require('./settings');
// Failures in async route handlers get an answer instead of leaving the request hanging.
require('./asyncErrors');
const express = require('express');
const cors = require('cors');
const { createDatabase } = require('./dbPool');
const http = require('http');
const socketIo = require('socket.io');
const authRoutes = require('./routes/auth');
const routeRoutes = require('./routes/route');
const leaveRoutes = require('./routes/leave');
const trackingRoutes = require('./routes/tracking');
const deviceRoutes = require('./routes/device');
const attendanceRoutes = require('./routes/attendance');
const insuranceRoutes = require('./routes/insurance');


const app = express();
// Client addresses come from the proxy's X-Forwarded-For only when TRUST_PROXY names that
// proxy (finding F35); otherwise forwarded addresses are ignored.
app.set('trust proxy', process.env.TRUST_PROXY ? process.env.TRUST_PROXY.trim() : false);

const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: require('./allowedOrigins').ALLOWED_ORIGINS,
        methods: ['GET', 'POST'],
        credentials: true
    }
});

// Security headers on every response, and changes only from the app's own sites (finding F37).
const { securityHeaders, checkOrigin } = require('./securityHeaders');
const { ALLOWED_ORIGINS } = require('./allowedOrigins');
app.disable('x-powered-by');
app.use(securityHeaders);

// Configure CORS
app.use(cors({
    origin: ALLOWED_ORIGINS,
    credentials: true
}));
app.use(checkOrigin);

// JSON bodies: 100 KB, except the imports that send spreadsheet rows (finding F13).
const LARGE_BODY_ROUTES = [/^\/importTravellers\/?$/, /^\/api\/bus-fees\/(bulk-import|reconcile-paid-list)\/?$/];
const largeJson = express.json({ limit: '10mb' });
const smallJson = express.json({ limit: '100kb' });
app.use((req, res, next) => (LARGE_BODY_ROUTES.some((re) => re.test(req.path)) ? largeJson : smallJson)(req, res, next));

// Activity log of changes and sign-in attempts (auditLog.js, finding F14).
const { auditChanges, requireAuditTable } = require('./auditLog');
app.use(auditChanges);

// Every API route needs a live sign-in session, except login, health, GPS-device and
// privacy-notice routes (see PUBLIC_ROUTES in authToken.js).
const { requireAuth, verifyToken, sessionIdFromCookie, onSessionsEnded } = require('./authToken');
app.use(requireAuth);
// Request limits per user (or per address without sign-in) on costly routes (finding F37).
app.use(require('./rateLimit').rateLimit);
// Every signed-in request must match a route allowed for the user's role (accessPolicy.js).
const { enforceRolePolicy } = require('./accessPolicy');
app.use(enforceRolePolicy);
// A driver may only use their own staff code, bus, route and trips (driverScope.js).
const { scopeDriverRequests } = require('./driverScope');
app.use(scopeDriverRequests);
// Each route's fields checked for type, length, range, format and allowed values (inputRules.js, F13).
app.use(require('./inputRules').checkInput);

const ensureTravellerSchema = async (dbConnection) => {
    const promiseConnection = dbConnection.promise();
    await promiseConnection.query(`
        CREATE TABLE IF NOT EXISTS app_records (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            record_type VARCHAR(80) NOT NULL,
            record_key VARCHAR(190) NOT NULL,
            payload JSON NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_app_records_type_key (record_type, record_key),
            KEY idx_app_records_type_id (record_type, id)
        )
    `);
    const [tableRows] = await promiseConnection.query("SHOW TABLES LIKE 'traveller'");

    if (!Array.isArray(tableRows) || tableRows.length === 0) {
        await promiseConnection.query(`
            CREATE TABLE traveller (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                rollno VARCHAR(50) NOT NULL,
                role VARCHAR(100),
                year VARCHAR(50),
                stafftype VARCHAR(100),
                branch VARCHAR(100),
                phoneno VARCHAR(20),
                city VARCHAR(100),
                place VARCHAR(100),
                stage_name VARCHAR(100),
                point VARCHAR(100),
                routeid VARCHAR(50),
                UNIQUE KEY uk_traveller_rollno (rollno)
            )
        `);
        return;
    }

    const requiredColumns = [
        { name: 'name', definition: "ALTER TABLE traveller ADD COLUMN name VARCHAR(255) NOT NULL DEFAULT ''" },
        { name: 'rollno', definition: "ALTER TABLE traveller ADD COLUMN rollno VARCHAR(50) NOT NULL DEFAULT ''" },
        { name: 'role', definition: "ALTER TABLE traveller ADD COLUMN role VARCHAR(100) NULL" },
        { name: 'year', definition: "ALTER TABLE traveller ADD COLUMN year VARCHAR(50) NULL" },
        { name: 'stafftype', definition: "ALTER TABLE traveller ADD COLUMN stafftype VARCHAR(100) NULL" },
        { name: 'branch', definition: "ALTER TABLE traveller ADD COLUMN branch VARCHAR(100) NULL" },
        { name: 'phoneno', definition: "ALTER TABLE traveller ADD COLUMN phoneno VARCHAR(20) NULL" },
        { name: 'city', definition: "ALTER TABLE traveller ADD COLUMN city VARCHAR(100) NULL" },
        { name: 'place', definition: "ALTER TABLE traveller ADD COLUMN place VARCHAR(100) NULL" },
        { name: 'stage_name', definition: "ALTER TABLE traveller ADD COLUMN stage_name VARCHAR(100) NULL" },
        { name: 'point', definition: "ALTER TABLE traveller ADD COLUMN point VARCHAR(100) NULL" },
        { name: 'routeid', definition: "ALTER TABLE traveller ADD COLUMN routeid VARCHAR(50) NULL" }
    ];

    const [columnRows] = await promiseConnection.query("SHOW COLUMNS FROM traveller");
    const existingColumns = new Set((columnRows || []).map((column) => column.Field));

    for (const column of requiredColumns) {
        if (!existingColumns.has(column.name)) {
            await promiseConnection.query(column.definition);
            existingColumns.add(column.name);
        }
    }

    if (existingColumns.has('place') && existingColumns.has('city')) {
        await promiseConnection.query("UPDATE traveller SET city = place WHERE (city IS NULL OR city = '') AND place IS NOT NULL");
    }

    if (existingColumns.has('point') && existingColumns.has('stage_name')) {
        await promiseConnection.query("UPDATE traveller SET stage_name = point WHERE (stage_name IS NULL OR stage_name = '') AND point IS NOT NULL");
    }

    const [indexRows] = await promiseConnection.query("SHOW INDEX FROM traveller WHERE Key_name = 'uk_traveller_rollno'");
    if (existingColumns.has('rollno') && Array.isArray(indexRows) && indexRows.length === 0) {
        await promiseConnection.query("ALTER TABLE traveller ADD UNIQUE KEY uk_traveller_rollno (rollno)");
    }
};

// Simple authentication middleware for admin routes
const requireAdmin = (req, res, next) => {
    next();
};

// Database pool and HTTP listening happen in start(), so tests can load the app
// without a database (they set app.locals.connection themselves).
// app.locals.connection holds a connection POOL (dbPool.js, finding F23): plain queries
// work as before; transactions must use withTransaction() from dbPool.js.
function start() {
    const problems = requiredSettingsProblems();
    if (problems.length) {
        console.error('Backend will not start. Fix these settings in src/Backend/.env:\n  - ' + problems.join('\n  - '));
        process.exit(1);
        return;
    }
    const pool = createDatabase({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        port: Number(process.env.DB_PORT) || 3306
    });
    app.locals.connection = pool;

    // Check the database is reachable before listening.
    pool.getConnection((err, probe) => {
        if (err) {
            console.error('MySQL connection failed; backend will not start:', err.message);
            process.exit(1);
        } else {
            probe.release();
            console.log('Connected to MySQL database successfully');
            ensureTravellerSchema(pool)
                .then(() => ensureDelayMonitoringSchema(pool))
                .then(() => requireAuditTable(pool))
                .then(() => {
                    console.log('Traveller & Delay Monitoring schemas ready');
                    startHttpServer();
                })
                .catch((e) => {
                    console.error('Schema error; backend will not start:', e.message);
                    process.exit(1);
                });
        }
    });
}

app.locals.io = io;

const busLookupRoutes = require('./routes/busLookup');
const feesAndFleetRoutes = require('./routes/feesAndFleet');
const emergencyRouteRoutes = require('./routes/emergencyRoute');
const delayMonitoringRoutes = require('./routes/delayMonitoring');
const internshipRoutes = require('./routes/internships');
const privacyRoutes = require('./routes/privacy');
const { ensureDelayMonitoringSchema } = require('./models/delayMonitoringSchema');

app.use('/', authRoutes);
app.use('/', routeRoutes);
app.use('/', leaveRoutes);
app.use('/', trackingRoutes);
app.use('/', deviceRoutes);
app.use('/', attendanceRoutes);
app.use('/', insuranceRoutes);
app.use('/', busLookupRoutes);
app.use('/', feesAndFleetRoutes);
app.use('/', emergencyRouteRoutes);
app.use('/', delayMonitoringRoutes);
app.use('/', internshipRoutes);
app.use('/', privacyRoutes);

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', message: 'Backend is running' });
});

// Driver app route - serve the HTML page
app.get('/driver-app', (req, res) => {
    const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Driver App - Transport Management System</title>
        <style>
            .driver-app {
              max-width: 600px;
              margin: 0 auto;
              padding: 20px;
              font-family: Arial, sans-serif;
            }

            .driver-app h2 {
              color: #333;
              text-align: center;
              margin-bottom: 30px;
            }

            .login-section {
              background: #fff3cd;
              padding: 15px;
              border-radius: 8px;
              margin-bottom: 20px;
              border: 1px solid #ffeaa7;
            }

            .bus-id-input {
              width: 100%;
              padding: 10px;
              font-size: 16px;
              border: 1px solid #ccc;
              border-radius: 4px;
              margin-top: 10px;
            }

            .driver-info {
              background-color: #f5f5f5;
              padding: 15px;
              border-radius: 8px;
              margin-bottom: 20px;
            }

            .driver-info p {
              margin: 5px 0;
              font-size: 16px;
            }

            .location-controls {
              text-align: center;
              margin-bottom: 30px;
            }

            .start-btn, .stop-btn {
              padding: 12px 24px;
              font-size: 16px;
              border: none;
              border-radius: 6px;
              cursor: pointer;
              transition: background-color 0.3s;
            }

            .start-btn {
              background-color: #28a745;
              color: white;
            }

            .start-btn:hover:not(:disabled) {
              background-color: #218838;
            }

            .start-btn:disabled {
              background-color: #6c757d;
              cursor: not-allowed;
            }

            .stop-btn {
              background-color: #dc3545;
              color: white;
            }

            .stop-btn:hover {
              background-color: #c82333;
            }

            .location-display {
              background-color: #e9ecef;
              padding: 15px;
              border-radius: 8px;
              margin-bottom: 20px;
            }

            .location-display h3 {
              margin-top: 0;
              color: #495057;
            }

            .location-display p {
              margin: 8px 0;
              font-size: 14px;
            }

            .status {
              text-align: center;
              font-size: 18px;
              font-weight: bold;
              color: #007bff;
            }
        </style>
    </head>
    <body>
        <div class="driver-app">
            <h2>Driver Location Sharing</h2>

            <div class="login-section" id="loginSection">
                <p>Log in with your driver staff code and password to share your bus location:</p>
                <input type="text" id="staffCode" placeholder="Staff code" class="bus-id-input" autocomplete="username" />
                <input type="password" id="driverPassword" placeholder="Password" class="bus-id-input" autocomplete="current-password" />
                <button id="loginBtn" class="start-btn" type="button">Log in</button>
            </div>
            <div class="login-section">
                <p>Your bus:</p>
                <input type="text" id="busId" placeholder="Log in first" class="bus-id-input" readonly />
            </div>

            <div class="location-controls">
                <button id="startBtn" class="start-btn" disabled>
                    Start Sharing Location
                </button>
                <button id="stopBtn" class="stop-btn" style="display: none;">
                    Stop Sharing Location
                </button>
            </div>

            <div id="locationDisplay" class="location-display" style="display: none;">
                <h3>Current Location</h3>
                <p><strong>Latitude:</strong> <span id="latitude">-</span></p>
                <p><strong>Longitude:</strong> <span id="longitude">-</span></p>
                <p><strong>Speed:</strong> <span id="speed">N/A</span></p>
            </div>

            <div class="status">
                <p><strong>Status:</strong> <span id="status">Not Sharing</span></p>
                <p id="errorMsg" style="color: red; display: none;"></p>
            </div>
        </div>

        <script src="/socket.io/socket.io.min.js"></script>
        <script>
            let socket;
            let watchId;
            let isSharing = false;

            // Socket connects only after the driver logs in (the server rejects sockets without a session).
            // The session is in an HttpOnly cookie that this page cannot read (finding F5).
            const serverIP = window.location.hostname;
            const protocol = window.location.protocol === 'https:' ? 'https' : 'http';
            const serverUrl = \`\${protocol}://\${serverIP}:5000\`;

            document.getElementById('loginBtn').addEventListener('click', async () => {
                const staffcode = document.getElementById('staffCode').value.trim();
                const password = document.getElementById('driverPassword').value;
                if (!staffcode || !password) {
                    showError('Enter your staff code and password.');
                    return;
                }
                try {
                    const res = await fetch(\`\${serverUrl}/login\`, {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'Content-Type': 'application/json', 'X-TMS-Client': 'web' },
                        body: JSON.stringify({ username: staffcode, password, role: 'driver' })
                    });
                    const data = await res.json();
                    if (!res.ok || !data.success) {
                        showError(data.message || 'Login failed.');
                        return;
                    }
                    if (!data.driverInfo || !data.driverInfo.vehicleId) {
                        showError('No bus is assigned to your staff code.');
                        return;
                    }
                    if (data.mustChangePassword) {
                        showError('Please sign in to the driver app first and choose your own password.');
                        return;
                    }
                    document.getElementById('busId').value = data.driverInfo.vehicleId;
                    document.getElementById('loginSection').style.display = 'none';
                    startBtn.disabled = false;
                    errorMsg.style.display = 'none';
                    socket = io(serverUrl, { withCredentials: true });
                    socket.on('connect_error', () => showError('Could not connect. Please log in again.'));
                    socket.on('error', (e) => showError((e && e.message) || 'Server error.'));
                } catch (e) {
                    showError('Could not reach the server.');
                }
            });

            // DOM elements
            const busIdInput = document.getElementById('busId');
            const startBtn = document.getElementById('startBtn');
            const stopBtn = document.getElementById('stopBtn');
            const locationDisplay = document.getElementById('locationDisplay');
            const latitudeSpan = document.getElementById('latitude');
            const longitudeSpan = document.getElementById('longitude');
            const speedSpan = document.getElementById('speed');
            const statusSpan = document.getElementById('status');
            const errorMsg = document.getElementById('errorMsg');

            // Enable/disable start button based on input
            busIdInput.addEventListener('input', () => {
                startBtn.disabled = !busIdInput.value.trim();
            });

            startBtn.addEventListener('click', startLocationSharing);
            stopBtn.addEventListener('click', stopLocationSharing);

            function startLocationSharing() {
                if (!socket) {
                    showError('Please log in first.');
                    return;
                }
                if (!navigator.geolocation) {
                    showError('Geolocation is not supported by this browser.');
                    return;
                }

                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        const { latitude, longitude, speed } = position.coords;

                        // Update display
                        latitudeSpan.textContent = latitude.toFixed(6);
                        longitudeSpan.textContent = longitude.toFixed(6);
                        speedSpan.textContent = speed ? \`\${speed.toFixed(2)} m/s\` : 'N/A';
                        locationDisplay.style.display = 'block';

                        // Send initial location
                        socket.emit('locationUpdate', {
                            busId: busIdInput.value.trim(),
                            latitude,
                            longitude,
                            speed: speed || 0
                        });

                        // Start watching for continuous updates
                        watchId = navigator.geolocation.watchPosition(
                            (watchPosition) => {
                                const { latitude, longitude, speed } = watchPosition.coords;

                                latitudeSpan.textContent = latitude.toFixed(6);
                                longitudeSpan.textContent = longitude.toFixed(6);
                                speedSpan.textContent = speed ? \`\${speed.toFixed(2)} m/s\` : 'N/A';

                                socket.emit('locationUpdate', {
                                    busId: busIdInput.value.trim(),
                                    latitude,
                                    longitude,
                                    speed: speed || 0
                                });
                            },
                            (error) => {
                                console.error('Error watching location:', error);
                                showError('Error getting location updates. Please check permissions.');
                                stopLocationSharing();
                            },
                            {
                                enableHighAccuracy: true,
                                timeout: 30000,
                                maximumAge: 60000
                            }
                        );

                        isSharing = true;
                        statusSpan.textContent = 'Sharing Location';
                        startBtn.style.display = 'none';
                        stopBtn.style.display = 'inline-block';
                        busIdInput.disabled = true;
                        errorMsg.style.display = 'none';
                    },
                    (error) => {
                        console.error('Error getting initial location:', error);
                        let errorMessage = 'Cannot access location. ';
                        switch(error.code) {
                            case error.PERMISSION_DENIED:
                                errorMessage += 'Location permission denied. Please enable location access in your browser settings and refresh the page.';
                                break;
                            case error.POSITION_UNAVAILABLE:
                                errorMessage += 'Location information is unavailable.';
                                break;
                            case error.TIMEOUT:
                                errorMessage += 'Location request timed out.';
                                break;
                            default:
                                errorMessage += 'Please enable location services and try again.';
                                break;
                        }
                        showError(errorMessage);
                    },
                    {
                        enableHighAccuracy: true,
                        timeout: 30000,
                        maximumAge: 30000
                    }
                );
            }

            function stopLocationSharing() {
                if (watchId) {
                    navigator.geolocation.clearWatch(watchId);
                    watchId = null;
                }
                isSharing = false;
                statusSpan.textContent = 'Not Sharing';
                startBtn.style.display = 'inline-block';
                stopBtn.style.display = 'none';
                busIdInput.disabled = false;
                locationDisplay.style.display = 'none';
                errorMsg.style.display = 'none';
            }

            function showError(message) {
                errorMsg.textContent = message;
                errorMsg.style.display = 'block';
            }
        </script>
    </body>
    </html>
    `;
    // Only this server's scripts: the Socket.IO client file and the page's own inline script (finding F37).
    const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
        .map((m) => `'sha256-${require('crypto').createHash('sha256').update(m[1]).digest('base64')}'`);
    res.setHeader('Content-Security-Policy', [
        "default-src 'self'", `script-src 'self' ${hashes.join(' ')}`, "style-src 'self' 'unsafe-inline'",
        "connect-src 'self'", "img-src 'self' data:", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'"
    ].join('; '));
    res.send(html);
});

// Socket.IO connection handling
// Every socket must belong to a live sign-in session (same sessions as the REST API, finding F5):
// browsers send the session cookie; scripts may send the session ID as auth.token. Never in a URL.
// Rooms: 'admins' | 'drivers', plus 'driver:<staffcode>' and 'bus:<vehicleid>' for drivers.
// Last: errors that reach Express get a short JSON answer, never an HTML page with a stack trace.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
        return res.status(413).json({ success: false, message: 'The request is too large.', code: 'TOO_LARGE' });
    }
    if (err && (err.type === 'entity.parse.failed' || err.status === 400)) {
        return res.status(400).json({ success: false, message: 'The request could not be read.', code: 'BAD_REQUEST' });
    }
    console.error('Unhandled request error:', err && err.message);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
});

io.use((socket, next) => {
    const id = socket.handshake.auth?.token || sessionIdFromCookie(socket.handshake.headers.cookie);
    const user = verifyToken(id);
    if (!user) return next(new Error('AUTH_REQUIRED'));
    // A driver signed in with a temporary password may only change it (finding F3).
    if (user.mustChangePassword) return next(new Error('PASSWORD_CHANGE_REQUIRED'));
    socket.data.user = user;
    return next();
});

// A session ended on purpose (sign-out, password change, driver moved or deleted): its
// live-update connections close at once (finding F41).
onSessionsEnded((ids) => {
    const ended = new Set(ids);
    for (const socket of io.of('/').sockets.values()) {
        if (ended.has(socket.data.user && socket.data.user.sid)) socket.disconnect(true);
    }
});

io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(user.role === 'admin' ? 'admins' : 'drivers');
    if (user.role === 'driver') {
        socket.join(`driver:${user.sub}`);
        if (user.vehicleId) socket.join(`bus:${user.vehicleId}`);
    }
    console.log(`Socket connected: ${socket.id} (${user.role})`);

    // Handle location updates from drivers
    socket.on('locationUpdate', (incoming) => {
        // The session may have ended (sign-out, 30 minutes idle, 8 hours); sharing counts as use.
        if (!verifyToken(user.sid)) {
            socket.emit('error', { message: 'Session expired. Please log in again.' });
            socket.disconnect(true);
            return;
        }
        // Only a logged-in driver can share a location, and only for their own bus
        if (user.role !== 'driver' || !user.vehicleId) {
            socket.emit('error', { message: 'Only a logged-in driver with an assigned bus can share location.' });
            return;
        }
        const data = { ...(incoming || {}), busId: String(user.vehicleId) };
        // Validate data
        if (!data.busId || !data.latitude || !data.longitude) {
            socket.emit('error', { message: 'Invalid location data' });
            return;
        }

        // Save to database - first check if record exists, then update or insert
        const connection = app.locals.connection;
        const checkQuery = 'SELECT id FROM bus_location WHERE vehicleid = ? ORDER BY timestamp DESC LIMIT 1';
        connection.query(checkQuery, [data.busId], (checkError, checkResults) => {
          if (checkError) {
            console.error('Error checking location:', checkError);
            socket.emit('error', { message: 'Failed to check location' });
            return;
          }

          if (checkResults.length > 0) {
            // Update existing record
            const updateQuery = 'UPDATE bus_location SET latitude = ?, longitude = ?, speed = ?, timestamp = CURRENT_TIMESTAMP WHERE vehicleid = ?';
            connection.query(updateQuery, [data.latitude, data.longitude, data.speed || null, data.busId], (updateError, updateResults) => {
              if (updateError) {
                console.error('Error updating location:', updateError);
                socket.emit('error', { message: 'Failed to update location' });
                return;
              }
              console.log('Location updated for vehicle:', data.busId);
            });
          } else {
            // Insert new record
            const insertQuery = 'INSERT INTO bus_location (vehicleid, latitude, longitude, speed) VALUES (?, ?, ?, ?)';
            connection.query(insertQuery, [data.busId, data.latitude, data.longitude, data.speed || null], (insertError, insertResults) => {
              if (insertError) {
                console.error('Error inserting location:', insertError);
                socket.emit('error', { message: 'Failed to insert location' });
                return;
              }
              console.log('Location inserted for vehicle:', data.busId);
            });
          }
        });

        // Send to admins and this bus's own driver only
        io.to('admins').to(`bus:${data.busId}`).emit('locationUpdate', {
            busId: data.busId,
            latitude: data.latitude,
            longitude: data.longitude,
            speed: data.speed,
            timestamp: new Date()
        });
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
    });
});

const PORT = process.env.PORT || 5000;

function startHttpServer() {
    server.listen(PORT, '0.0.0.0', () => {
        console.log(`Server running on port ${PORT} and accessible at http://0.0.0.0:${PORT}`);
    });
}

if (require.main === module) start();

module.exports = { app, server, io, start };
