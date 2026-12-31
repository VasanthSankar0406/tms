// Which signed-in roles may call each route (finding F2, requirement S7).
//
// Default is refusal: a route that is not listed here answers 403 for every role,
// so a new route stays closed until someone adds it on purpose.
// Public routes (no sign-in) are listed in PUBLIC_ROUTES in authToken.js.
//
// This file decides only the role. Which records a driver may touch (their own bus,
// trips, leave, ...) is checked in the route itself.

const { isPublicRoute } = require('./authToken');

const ADMIN = ['admin'];
const ADMIN_AND_DRIVER = ['admin', 'driver'];

// Routes the driver screens use (src/Frontend/pages/Driver*.js, LeaveRequest.js and
// DriverQuery.js in driver mode, components/DriverLayout.js, privacy components).
// Only drivers (the admin password is set in .env, not here).
const DRIVER_ONLY_ROUTES = [
    'POST /api/auth/change-password',
];

const DRIVER_ROUTES = [
    'GET /api/auth/me',
    'GET /api/driver/:id',
    'PUT /api/driver/:vehicleid',
    'GET /api/vehicle/:id',
    'POST /submitLeaveRequest',
    'GET /getDriverLeaveRequests/:staffcode',
    'POST /submitDriverQuery',
    'GET /getDriverQueriesByStaffcode/:staffcode',
    'POST /submitStudentCount',
    'GET /api/trip/active/:identifier',
    'POST /api/trip/start',
    'POST /api/trip/end',
    'POST /api/trip/gps-update',
    'GET /api/delay-monitoring/trip/:tripId',
    // Test simulator used by the driver app page; removal is question Q7 / finding F29.
    'POST /api/delay-monitoring/simulate-step',
    'GET /api/internships/on-duty',
    'POST /api/emergency-alerts',
    'GET /api/emergency-alerts/driver/:identifier',
    'GET /api/driver-assigned-trip/:identifier',
    'GET /api/privacy/consent/me',
    'POST /api/privacy/consent/me',
    'GET /api/privacy/requests',
    'POST /api/privacy/requests',
    'GET /api/privacy/export/:kind/:id',
];

// Everything else is for the transport office only.
const ADMIN_ROUTES = [
    'POST /api/drivers/:staffcode/password',
    'POST /addRoute', 'POST /addVehicle', 'POST /addPermit', 'POST /addFC', 'POST /addDriver', 'POST /addTraveller',
    'GET /getRoute', 'GET /getRouteByCity',
    'GET /count/vehicle', 'GET /count/route', 'GET /count/traveller', 'GET /count/driver', 'GET /count/stage',
    'GET /getVehicle',
    'PUT /updateRoute/:routeid', 'DELETE /deleteRoute/:routeid',
    'PUT /updateStage/:stageid', 'DELETE /deleteStage/:stageid',
    'PUT /updateDriver/:staffcode', 'DELETE /deleteDriver/:staffcode',
    'PUT /updateTraveller/:rollno', 'DELETE /deleteTraveller/:rollno',
    'PUT /updateVehicle/:vehicleid', 'DELETE /deleteVehicle/:vehicleid',
    'GET /getPermit', 'PUT /updatePermit/:vehicleid/:permitno', 'DELETE /deletePermit/:vehicleid/:permitno',
    'GET /getFC', 'PUT /updateFC/:id', 'DELETE /deleteFC/:id',
    'GET /getStage', 'GET /getStagesByRouteId', 'GET /getDepartments', 'GET /getAcademicYears',
    'GET /getTraveller', 'POST /importTravellers', 'PUT /allocateTraveller/:rollno',
    'GET /getInsurance', 'GET /getdrivers', 'GET /getRouteNames',
    'POST /updateLocation', 'GET /getLocations',
    'GET /getLeaveRequests', 'PUT /approveLeaveRequest/:id',
    'POST /addStage', 'GET /getRouteDetails/:routeid',
    'GET /getAvailableTempDrivers/:leaveDate',
    'GET /getDriverQueries', 'PUT /updateDriverQueryStatus/:id',
    'GET /api/getLocations', 'GET /api/getDeviceLocation/:imei',
    'GET /getStudentsByRoute/:routeid', 'GET /getAttendance/:routeid/:date', 'POST /markAttendance',
    'GET /getAttendanceSummary/:routeid', 'GET /getStudentCounts',
    'PUT /updateStudentCount/:id', 'DELETE /deleteStudentCount/:id',
    'POST /addInsurance', 'PUT /updateInsurance/:id', 'DELETE /deleteInsurance/:id',
    'GET /api/lookup/student-to-bus', 'GET /api/lookup/staff-to-bus', 'GET /api/lookup/bus-to-students',
    'GET /api/lookup/stop-passengers',
    'GET /api/maintenance', 'POST /api/maintenance', 'PUT /api/maintenance/:id', 'DELETE /api/maintenance/:id',
    'GET /api/capacity-management', 'POST /api/breakdown-replacement',
    'GET /api/notifications/bus-change', 'GET /api/breakdown-history',
    'PUT /api/breakdown-history/:id', 'DELETE /api/breakdown-history/:id',
    'GET /api/dispatch-logs', 'POST /api/dispatch-notifications',
    'GET /api/complaints', 'POST /api/complaints', 'PUT /api/complaints/:id', 'DELETE /api/complaints/:id',
    'GET /api/centralized-dashboard-stats',
    'GET /api/bus-route-fees', 'PUT /api/bus-route-fees/:routeid', 'GET /api/bus-fees', 'POST /api/bus-fees/refresh-roster',
    'POST /api/bus-fees/reconcile-paid-list', 'POST /api/bus-fees/pay', 'POST /api/bus-fees/send-reminder',
    'POST /api/bus-fees/bulk-import',
    'GET /api/bus-seating/:vehicleid', 'POST /api/bus-seating/allocate', 'POST /api/bus-seating/deallocate',
    'POST /api/bus-seating/auto-allocate',
    'GET /api/bus-washing/today', 'GET /api/bus-washing', 'POST /api/bus-washing', 'POST /api/bus-washing/refresh',
    'PUT /api/bus-washing/:id', 'DELETE /api/bus-washing/:id',
    'GET /api/emergency-alerts', 'GET /api/emergency-alerts/:id', 'PUT /api/emergency-alerts/:id/status',
    'GET /api/delay-monitoring/dashboard', 'GET /api/delay-monitoring/reports',
    'GET /api/delay-monitoring/notifications', 'PUT /api/delay-monitoring/notification/:id/read',
    'GET /api/internships', 'GET /api/internships/active', 'POST /api/internships',
    'PUT /api/internships/:id', 'DELETE /api/internships/:id', 'GET /api/internships/:id/letter',
    'PUT /api/privacy/settings', 'GET /api/privacy/consents', 'PUT /api/privacy/consents/:kind/:id',
    'PUT /api/privacy/requests/:id',
    'GET /api/privacy/breaches', 'POST /api/privacy/breaches', 'PUT /api/privacy/breaches/:id',
];

const POLICY = new Map([
    ...DRIVER_ONLY_ROUTES.map((key) => [key, ['driver']]),
    ...DRIVER_ROUTES.map((key) => [key, ADMIN_AND_DRIVER]),
    ...ADMIN_ROUTES.map((key) => [key, ADMIN]),
]);

// Express route paths here are plain segments and ":param" segments only.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toRegExp = (routePath) =>
    new RegExp(`^${routePath.split('/').map((seg) => (seg.startsWith(':') ? '[^/]+' : escape(seg))).join('/')}/?$`, 'i');

// Fixed paths are tried before ":param" paths, so "/api/internships/active" never
// falls into "/api/internships/:id".
const paramCount = (key) => (key.match(/:/g) || []).length;
const COMPILED = [...POLICY.entries()]
    .sort(([a], [b]) => paramCount(a) - paramCount(b))
    .map(([key, roles]) => {
        const [method, routePath] = key.split(' ');
        return { key, method, regex: toRegExp(routePath), roles };
    });

const PASSWORD_CHANGE_ROUTES = ['GET /api/auth/me', 'POST /api/auth/change-password'];

function rolesFor(method, requestPath) {
    const entry = COMPILED.find((e) => e.method === method && e.regex.test(requestPath));
    return entry ? entry.roles : null;
}

/** Use after requireAuth. Public routes are passed on (requireAuth refused everything else without sign-in). */
function enforceRolePolicy(req, res, next) {
    if (req.method === 'OPTIONS' || isPublicRoute(req)) return next();
    if (!req.user) return res.status(401).json({ success: false, message: 'Please log in again.', code: 'AUTH_REQUIRED' });
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    // Signed in with a temporary password: only "who am I" and changing the password (finding F3).
    if (req.user.mustChangePassword && !PASSWORD_CHANGE_ROUTES.includes(`${method} ${req.path.replace(/\/$/, '')}`)) {
        return res.status(403).json({ success: false, message: 'Please change your password first.', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
    const roles = rolesFor(method, req.path);
    if (roles && roles.includes(req.user.role)) return next();
    return res.status(403).json({ success: false, message: 'You do not have access to this.' });
}

module.exports = { POLICY, rolesFor, enforceRolePolicy };
