// What each data-changing route accepts (finding F13): type, length (as in the database
// columns, full_schema.sql), range, format and allowed values. Checked before the route runs;
// the route still checks which fields are required. Missing or empty values are not checked
// here (the route decides whether they are needed). Values are only checked, not changed.
// Routes with their own checks are not listed: sign-in and passwords (routes/auth.js), fees,
// washing and maintenance updates, breakdown updates (fieldRules.js), leave approval,
// internships, privacy, emergency alerts.
// Refusals answer 400 with code INVALID_INPUT and say which field is wrong.
'use strict';
const { text, dateLike, timeOfDay, pattern, listOf, number, oneOf } = require('./fieldRules');

const ID = pattern(/^[A-Za-z0-9 ._\/-]{1,50}$/, 50, 'an ID of at most 50 letters, digits, spaces or . _ / -');
const LONG_ID = pattern(/^[A-Za-z0-9 ._\/-]{1,100}$/, 100, 'an ID of at most 100 letters, digits, spaces or . _ / -');
const NAME = text(255);
const PLACE = text(100);
const DATE = dateLike();
const PHONE = pattern(/^\+?[0-9][0-9 -]{5,19}$/, 20, 'a phone number (digits, spaces, - or a leading +)');
const PINCODE = pattern(/^[0-9 ]{1,10}$/, 10, 'a PIN code (digits)');
const EMAIL = pattern(/^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/, 254, 'an email address');
const LATITUDE = number({ min: -90, max: 90 });
const LONGITUDE = number({ min: -180, max: 180 });
const SPEED = number({ min: 0, max: 300 });
const MONEY = number({ min: 0, max: 10000000 });
const DRIVER_TYPE = pattern(/^(permanent|temporary)$/i, 20, '"permanent" or "temporary"');

const route = (idName, nameName, cityName, stagesName, distanceName) => ({
    [idName]: ID, [nameName]: NAME, [cityName]: PLACE,
    [stagesName]: number({ min: 1, max: 500, whole: true }), [distanceName]: number({ min: 0, max: 10000 })
});
const vehicle = (k) => ({
    [k.id]: ID, [k.type]: text(100), [k.seats]: number({ min: 1, max: 200, whole: true }), [k.reg]: text(50),
    [k.route]: ID, [k.regDate]: DATE, [k.buyDate]: DATE, [k.vendor]: ID, [k.rc]: text(50), [k.place]: PLACE
});
const document = (numberName) => ({
    vehicleId: ID, [numberName]: text(50), issueDate: DATE, expiryDate: DATE, status: text(50)
});
const driverDetails = {
    staffcode: ID, staffname: NAME, vehicleid: ID, routeid: ID, doorno: text(50), streetname: NAME, city: PLACE,
    state: PLACE, pincode: PINCODE, mobileno: PHONE, email: EMAIL, driver_type: DRIVER_TYPE
};
const studentCount = {
    vehicleid: ID, routeid: ID, attendance_date: DATE, student_count: number({ min: 0, max: 500, whole: true }), marked_by: ID
};

const RULES = {
    'POST /addRoute': route('routeId', 'routeName', 'city', 'totalStages', 'totalDistance'),
    'PUT /updateRoute/:routeid': route('routeid', 'routename', 'city', 'totalstages', 'totaldistance'),
    'POST /addVehicle': vehicle({ id: 'vehicleId', type: 'vehicleType', seats: 'seatCapacity', reg: 'registrationNo', route: 'routeId', regDate: 'registrationDate', buyDate: 'purchaseDate', vendor: 'vendorId', rc: 'rcNo', place: 'registrationPlace' }),
    'PUT /updateVehicle/:vehicleid': vehicle({ id: 'vehicleid', type: 'vehicletype', seats: 'seatcapacity', reg: 'registrationno', route: 'routeid', regDate: 'registrationdate', buyDate: 'purchasedate', vendor: 'vendorid', rc: 'rcno', place: 'registrationplace' }),
    'POST /addPermit': { ...document('permitNo'), permitType: text(100) },
    'PUT /updatePermit/:vehicleid/:permitno': { permittype: text(100), issuedate: DATE, expirydate: DATE, status: text(50) },
    'POST /addFC': document('fcNo'),
    'PUT /updateFC/:id': document('fcNo'),
    'POST /addInsurance': { vehicleId: ID, policyNo: text(50), companyName: NAME, issueDate: DATE, expiryDate: DATE, premiumAmount: MONEY },
    'PUT /updateInsurance/:id': { vehicleId: ID, policyNo: text(50), companyName: NAME, issueDate: DATE, expiryDate: DATE, premiumAmount: MONEY },
    'POST /addStage': { stageId: ID, stageName: NAME, city: PLACE, routeId: ID, arrivalTime: timeOfDay(), departureTime: timeOfDay(), fee: MONEY },
    'PUT /updateStage/:stageid': { stagename: NAME, city: PLACE, routeid: ID, arrivaltime: timeOfDay(), departuretime: timeOfDay(), fee: MONEY },
    // Sent as multipart forms with a photo: checked after the upload (checkInputAfterUpload).
    'POST /addDriver': driverDetails,
    'PUT /updateDriver/:staffcode': driverDetails,
    'PUT /api/driver/:vehicleid': driverDetails,
    'PUT /allocateTraveller/:rollno': { routeid: ID, stage: PLACE },
    'POST /updateLocation': { vehicleid: ID, latitude: LATITUDE, longitude: LONGITUDE, speed: SPEED },
    'POST /submitLeaveRequest': { staffcode: ID, reason: text(2000), leaveDate: DATE },
    'POST /submitDriverQuery': { staffcode: ID, queryText: text(2000) },
    'PUT /updateDriverQueryStatus/:id': { status: oneOf(['pending', 'resolved']) },
    'POST /markAttendance': { markedBy: ID, attendanceData: listOf({ rollno: ID, status: oneOf(['present', 'absent', 'on_duty']) }, { max: 1000 }) /* on_duty is stored as absent (routes/attendance.js) */ },
    'POST /submitStudentCount': studentCount,
    'PUT /updateStudentCount/:id': studentCount,
    'POST /api/registerDevice': { imei: pattern(/^[A-Za-z0-9-]{1,50}$/, 50, 'a device number (letters, digits or -)'), device_model: text(100) },
    'POST /api/updateDeviceLocation': { imei: pattern(/^[A-Za-z0-9-]{1,50}$/, 50, 'a device number (letters, digits or -)'), latitude: LATITUDE, longitude: LONGITUDE, speed: SPEED },
    'POST /api/trip/start': { vehicle_id: ID, driver_id: ID },
    'POST /api/trip/end': { trip_id: LONG_ID },
    'POST /api/trip/gps-update': { trip_id: LONG_ID, vehicle_id: ID, latitude: LATITUDE, longitude: LONGITUDE, speed: SPEED, accuracy: number({ min: 0, max: 100000 }), heading: number({ min: 0, max: 360 }) },
    'POST /api/maintenance': { vehicleid: ID, service_type: text(200), service_date: DATE, next_due_date: DATE, cost: MONEY, vendor: text(200), status: oneOf(['Scheduled', 'Upcoming', 'Completed', 'Overdue']), remarks: text(1000) },
    'POST /api/bus-fees/refresh-roster': {}, // no input (F19)
    'POST /api/bus-washing/refresh': {}, // no input (F19)
    'POST /api/bus-washing': { vehicleid: ID, scheduled_date: DATE, scheduled_time: text(20), service_bay: text(100), cleaner_incharge: text(100), remarks: text(1000) },
    'POST /api/breakdown-replacement': { broken_vehicleid: ID, reason: text(500) },
    'POST /api/dispatch-notifications': { routeid: ID, message: text(1000) },
    'POST /api/complaints': { user_name: NAME, rollno: ID, role: text(50), category: text(100), subject: text(200), description: text(3000) },
    'PUT /api/complaints/:id': { status: oneOf(['Pending', 'In Progress', 'Resolved', 'Rejected']), admin_response: text(2000) },
    'PUT /api/bus-route-fees/:routeid': { fee_amount: MONEY },
    'POST /api/bus-seating/allocate': { vehicleid: ID, seat_no: pattern(/^[A-Za-z0-9-]{1,20}$/, 20, 'a seat number'), traveller_id: number({ min: 1, max: 2147483647, whole: true }) },
    'POST /api/bus-seating/deallocate': { vehicleid: ID, seat_no: pattern(/^[A-Za-z0-9-]{1,20}$/, 20, 'a seat number') },
    'POST /api/bus-seating/auto-allocate': { vehicleid: ID }
};

// Traveller fields, checked on the record after routes/route.js has read its many column names.
const TRAVELLER = {
    rollno: ID, name: NAME, role: text(100), year: text(50), stafftype: text(100), branch: text(100), phoneno: PHONE,
    city: PLACE, place: PLACE, stage_name: PLACE, point: PLACE, routeid: ID
};

const toRegExp = (p) => new RegExp(`^${p.replace(/:[A-Za-z_]+/g, '[^/]+')}\\/?$`);
const COMPILED = Object.entries(RULES).map(([key, rules]) => {
    const [method, path] = key.split(' ');
    return { method, regex: toRegExp(path), params: (path.match(/:[A-Za-z_]+/g) || []).length, rules };
}).sort((a, b) => a.params - b.params);

const rulesFor = (req) => {
    const entry = COMPILED.find((e) => e.method === req.method && e.regex.test(req.path));
    return entry ? entry.rules : null;
};

/** The first problem in `values` against `rules`, or null. Missing and empty values are skipped. */
function problemIn(values, rules) {
    const source = values && typeof values === 'object' ? values : {};
    for (const [name, rule] of Object.entries(rules)) {
        const value = source[name];
        if (value === undefined || value === null || value === '') continue;
        const result = rule(value, name);
        if (result.problem) return result.problem;
    }
    return null;
}

const refuse = (res, message) => res.status(400).json({ success: false, message, code: 'INVALID_INPUT' });
const isMultipart = (req) => /^multipart\//i.test(req.headers['content-type'] || '');

// Path parts (IDs in the URL) longer than this are refused everywhere.
const MAX_PATH_PART = 100;

/** Use after the role policy, before the routes. Multipart forms are checked after their upload. */
function checkInput(req, res, next) {
    if (req.path.split('/').some((part) => decodeURIComponentSafe(part).length > MAX_PATH_PART)) {
        return refuse(res, 'The address is too long.');
    }
    if (['GET', 'HEAD', 'OPTIONS', 'DELETE'].includes(req.method) || isMultipart(req)) return next();
    const rules = rulesFor(req);
    const problem = rules && problemIn(req.body, rules);
    return problem ? refuse(res, problem) : next();
}

/** For multipart routes: put after the upload middleware, when req.body holds the form fields. */
function checkInputAfterUpload(req, res, next) {
    const rules = rulesFor(req);
    const problem = rules && problemIn(req.body, rules);
    return problem ? refuse(res, problem) : next();
}

function decodeURIComponentSafe(part) {
    try { return decodeURIComponent(part); } catch (_) { return part; }
}

/** For the traveller routes: problem in a normalised traveller record, or null. */
const travellerProblem = (traveller) => problemIn(traveller, TRAVELLER);

module.exports = { checkInput, checkInputAfterUpload, travellerProblem, RULES };
