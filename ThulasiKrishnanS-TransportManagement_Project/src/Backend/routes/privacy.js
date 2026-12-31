// DPDP Rules, 2025 — privacy features
//   • Privacy notice (purposes) + privacy contact, readable without login
//   • Consent: drivers accept / decline / withdraw in the app; consent register for travellers
//     (students & staff) incl. verifiable guardian consent for minors / persons with disability
//   • Data requests (access, correction, update, erasure, nomination, grievance, withdraw consent)
//     with a 90-day response deadline
//   • "Download my data" export
//   • Personal data breach register with plain-language notices
// Everything is stored in app_records.

const express = require('express');
const router = express.Router();
const { listRecords, getRecord, saveRecord, updateRecord } = require('../dbRecords');
const { requireRole } = require('../authToken');

const adminOnly = requireRole('admin');
const RESPONSE_DAYS = 90;

const T = {
    settings: 'privacy_settings',
    consent: 'privacy_consent',
    request: 'privacy_request',
    breach: 'privacy_breach'
};

const REQUEST_TYPES = ['access', 'correction', 'update', 'erasure', 'nomination', 'grievance', 'withdraw_consent'];
const REQUEST_STATUSES = ['Open', 'In progress', 'Completed', 'Rejected'];
const CONSENT_STATUSES = ['given', 'pending', 'withdrawn', 'declined'];
const CONSENT_BASES = ['consent', 'exempt-education', 'exempt-safety'];
const BREACH_STATUSES = ['Open', 'Notified', 'Closed'];

const connectionOf = (req) => req.app.locals.connection;
const fail = (res, error) => {
    console.error('Privacy route error:', error.message);
    return res.status(500).json({ success: false, message: 'Database request failed' });
};
const text = (v, max = 1000) => String(v ?? '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const addDays = (iso, days) => new Date(new Date(iso).getTime() + days * 86400000).toISOString();
const isAdmin = (req) => req.user?.role === 'admin';
const keyFor = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function recordById(connection, type, id) {
    const [rows] = await connection.promise().query(
        'SELECT id, record_key, payload FROM app_records WHERE id = ? AND record_type = ? LIMIT 1', [id, type]
    );
    if (!rows.length) return null;
    const payload = typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload) : rows[0].payload;
    return { ...payload, id: Number(rows[0].id), record_key: rows[0].record_key };
}
const stripMeta = ({ id, record_key, ...rest }) => rest;

// ---------------------------------------------------------------------------
// Notice & contact
// ---------------------------------------------------------------------------
const DEFAULT_SETTINGS = {
    organisation: 'National Engineering College — Transport Office',
    contact: { name: '', designation: 'Data Protection Officer', email: '', phone: '' },
    notice_version: 1,
    intro: 'The college transport office collects and uses the personal data below only to run the bus service safely. You can withdraw consent, ask for a copy of your data, or ask for corrections or erasure at any time using the contact below. We respond within 90 days.',
    purposes: [
        { key: 'allocation', label: 'Bus allocation & seating', description: 'Name, roll / staff number, department, year, phone, boarding stage and route to allot buses and seats.' },
        { key: 'attendance', label: 'Attendance & on-duty records', description: 'Daily bus attendance counts and internship / placement on-duty dates.' },
        { key: 'tracking', label: 'Live bus tracking', description: "GPS location of the bus and the driver's device during trips." },
        { key: 'emergency', label: 'Emergency alerts', description: 'Location, photo and details a driver sends when reporting an emergency.' },
        { key: 'fees', label: 'Bus fees', description: 'Fee amounts, payments and receipts.' },
        { key: 'internship', label: 'Internship & placement', description: 'Company, dates and approval / offer letters while a student is away.' }
    ],
    retention: 'Records are kept while the person uses college transport and for the period required by college rules afterwards, then erased.'
};

async function loadSettings(connection) {
    const saved = await getRecord(connection, T.settings, 'main');
    if (!saved) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...stripMeta(saved), contact: { ...DEFAULT_SETTINGS.contact, ...(saved.contact || {}) } };
}

// Public: shown on the login page and in the consent prompt
router.get('/api/privacy/notice', async (req, res) => {
    try {
        res.json({ success: true, data: await loadSettings(connectionOf(req)) });
    } catch (error) { fail(res, error); }
});

router.put('/api/privacy/settings', adminOnly, async (req, res) => {
    const body = req.body || {};
    try {
        const connection = connectionOf(req);
        const current = await loadSettings(connection);
        const purposes = Array.isArray(body.purposes)
            ? body.purposes
                .map((p, i) => ({ key: text(p.key, 40) || `purpose-${i + 1}`, label: text(p.label, 120), description: text(p.description, 500) }))
                .filter((p) => p.label)
            : current.purposes;
        if (!purposes.length) return res.status(400).json({ success: false, message: 'List at least one purpose.' });

        const contact = {
            name: text(body.contact?.name, 120),
            designation: text(body.contact?.designation, 120),
            email: text(body.contact?.email, 150),
            phone: text(body.contact?.phone, 30)
        };
        if (!contact.email && !contact.phone) {
            return res.status(400).json({ success: false, message: 'Give an email or phone for the privacy contact.' });
        }

        const next = {
            organisation: text(body.organisation, 200) || current.organisation,
            contact,
            intro: text(body.intro, 2000) || current.intro,
            purposes,
            retention: text(body.retention, 1000) || current.retention
        };
        // Any change to what people agree to needs fresh consent
        const noticeChanged = JSON.stringify([next.intro, next.purposes, next.retention]) !==
            JSON.stringify([current.intro, current.purposes, current.retention]);
        next.notice_version = noticeChanged ? Number(current.notice_version || 1) + 1 : current.notice_version;
        next.updated_at = nowIso();
        next.updated_by = req.user.name || req.user.sub;

        await saveRecord(connection, T.settings, 'main', next);
        res.json({
            success: true,
            message: noticeChanged ? `Saved. Notice is now version ${next.notice_version}; drivers will be asked to consent again.` : 'Saved.',
            data: next
        });
    } catch (error) { fail(res, error); }
});

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------
const consentKey = (kind, id) => `${kind}:${String(id).trim().toLowerCase()}`;

function consentHistoryEntry(status, by, extra = {}) {
    return { status, at: nowIso(), by, ...extra };
}

// Logged-in driver: do they need to see the notice?
router.get('/api/privacy/consent/me', async (req, res) => {
    try {
        const connection = connectionOf(req);
        const settings = await loadSettings(connection);
        const consent = await getRecord(connection, T.consent, consentKey(req.user.role, req.user.sub));
        const required = req.user.role === 'driver' &&
            (!consent || (consent.status !== 'given' && consent.status !== 'declined') ||
                Number(consent.notice_version) !== Number(settings.notice_version));
        res.json({ success: true, required, notice: settings, consent: consent ? stripMeta(consent) : null });
    } catch (error) { fail(res, error); }
});

// Logged-in user accepts, declines or withdraws
router.post('/api/privacy/consent/me', async (req, res) => {
    const action = text(req.body?.action, 20);
    if (!['accept', 'decline', 'withdraw'].includes(action)) {
        return res.status(400).json({ success: false, message: 'Choose accept, decline or withdraw.' });
    }
    try {
        const connection = connectionOf(req);
        const settings = await loadSettings(connection);
        const key = consentKey(req.user.role, req.user.sub);
        const existing = await getRecord(connection, T.consent, key);
        const status = action === 'accept' ? 'given' : action === 'decline' ? 'declined' : 'withdrawn';
        const record = {
            kind: req.user.role,
            subject_id: req.user.sub,
            subject_name: req.user.name || req.user.sub,
            status,
            basis: 'consent',
            method: 'online (portal)',
            notice_version: settings.notice_version,
            purposes: settings.purposes.map((p) => p.key),
            given_at: status === 'given' ? nowIso() : existing?.given_at || null,
            withdrawn_at: status === 'withdrawn' ? nowIso() : null,
            history: [...(existing?.history || []), consentHistoryEntry(status, req.user.name || req.user.sub, { notice_version: settings.notice_version })]
        };
        const saved = await saveRecord(connection, T.consent, key, record);
        res.json({
            success: true,
            message: status === 'given' ? 'Thank you — your consent is recorded.' : status === 'withdrawn'
                ? 'Your consent is withdrawn. The transport office has been informed.' : 'Your choice is recorded.',
            data: stripMeta(saved)
        });
    } catch (error) { fail(res, error); }
});

// Admin: consent register
router.get('/api/privacy/consents', adminOnly, async (req, res) => {
    try {
        const all = await listRecords(connectionOf(req), T.consent);
        const kind = text(req.query.kind, 20);
        res.json({ success: true, data: kind ? all.filter((c) => c.kind === kind) : all });
    } catch (error) { fail(res, error); }
});

// Admin: record consent for a traveller (paper form, email …) incl. guardian consent
router.put('/api/privacy/consents/:kind/:id', adminOnly, async (req, res) => {
    const { kind, id } = req.params;
    const body = req.body || {};
    if (!['traveller', 'driver'].includes(kind)) return res.status(400).json({ success: false, message: 'Unknown person type.' });
    const status = text(body.status, 20);
    const basis = text(body.basis, 30) || 'consent';
    if (!CONSENT_STATUSES.includes(status)) return res.status(400).json({ success: false, message: 'Choose a consent status.' });
    if (!CONSENT_BASES.includes(basis)) return res.status(400).json({ success: false, message: 'Choose a basis.' });

    const isMinor = Boolean(body.is_minor);
    const needsGuardian = Boolean(body.needs_guardian); // person with disability who cannot decide even with support
    const guardian = {
        name: text(body.guardian?.name, 120),
        relation: text(body.guardian?.relation, 60),
        phone: text(body.guardian?.phone, 30),
        verified: Boolean(body.guardian?.verified),
        verification_note: text(body.guardian?.verification_note, 300)
    };
    if (status === 'given' && basis === 'consent' && (isMinor || needsGuardian)) {
        if (!guardian.name || !guardian.relation) {
            return res.status(400).json({ success: false, message: 'Guardian name and relation are required for this person.' });
        }
        if (!guardian.verified) {
            return res.status(400).json({ success: false, message: 'Guardian consent must be verified before it is recorded as given.' });
        }
    }

    try {
        const connection = connectionOf(req);
        const settings = await loadSettings(connection);
        const key = consentKey(kind, id);
        const existing = await getRecord(connection, T.consent, key);
        const by = req.user.name || req.user.sub;
        const record = {
            kind,
            subject_id: String(id),
            subject_name: text(body.subject_name, 150) || existing?.subject_name || String(id),
            status,
            basis,
            method: text(body.method, 60) || existing?.method || 'paper form',
            notice_version: settings.notice_version,
            purposes: settings.purposes.map((p) => p.key),
            is_minor: isMinor,
            needs_guardian: needsGuardian,
            guardian: isMinor || needsGuardian ? guardian : null,
            notes: text(body.notes, 500),
            given_at: status === 'given' ? (text(body.date, 30) || nowIso()) : existing?.given_at || null,
            withdrawn_at: status === 'withdrawn' ? nowIso() : null,
            recorded_by: by,
            history: [...(existing?.history || []), consentHistoryEntry(status, by, { basis, method: text(body.method, 60) })]
        };
        const saved = await saveRecord(connection, T.consent, key, record);
        res.json({ success: true, message: 'Consent record saved.', data: saved });
    } catch (error) { fail(res, error); }
});

// ---------------------------------------------------------------------------
// Data requests (90-day deadline)
// ---------------------------------------------------------------------------
function withDeadline(r) {
    const due = new Date(r.due_at).getTime();
    const open = r.status === 'Open' || r.status === 'In progress';
    const daysLeft = Math.ceil((due - Date.now()) / 86400000);
    return { ...r, days_left: open ? daysLeft : null, overdue: open && daysLeft < 0 };
}

router.get('/api/privacy/requests', async (req, res) => {
    try {
        let list = await listRecords(connectionOf(req), T.request);
        if (!isAdmin(req)) {
            list = list.filter((r) => r.subject_kind === req.user.role && String(r.subject_id).toLowerCase() === String(req.user.sub).toLowerCase());
        }
        res.json({ success: true, data: list.map(withDeadline) });
    } catch (error) { fail(res, error); }
});

router.post('/api/privacy/requests', async (req, res) => {
    const body = req.body || {};
    const type = text(body.type, 30);
    if (!REQUEST_TYPES.includes(type)) return res.status(400).json({ success: false, message: 'Choose a request type.' });

    // Drivers can only file for themselves; admins log requests received by email / letter / in person
    const subjectKind = isAdmin(req) ? text(body.subject_kind, 20) : req.user.role;
    const subjectId = isAdmin(req) ? text(body.subject_id, 60) : req.user.sub;
    const subjectName = isAdmin(req) ? text(body.subject_name, 150) : req.user.name || req.user.sub;
    if (!['traveller', 'driver'].includes(subjectKind) || !subjectId) {
        return res.status(400).json({ success: false, message: 'Choose whose data this request is about.' });
    }
    const details = text(body.details, 2000);
    if (['correction', 'update', 'erasure', 'grievance'].includes(type) && !details) {
        return res.status(400).json({ success: false, message: 'Describe what needs to change or what the complaint is.' });
    }
    const nominee = type === 'nomination'
        ? { name: text(body.nominee?.name, 120), relation: text(body.nominee?.relation, 60), phone: text(body.nominee?.phone, 30) }
        : null;
    if (nominee && (!nominee.name || !nominee.relation)) {
        return res.status(400).json({ success: false, message: 'Give the nominee name and relation.' });
    }

    try {
        const received = isAdmin(req) && body.received_at ? new Date(body.received_at).toISOString() : nowIso();
        const by = req.user.name || req.user.sub;
        const record = {
            type,
            subject_kind: subjectKind,
            subject_id: subjectId,
            subject_name: subjectName,
            details,
            nominee,
            channel: isAdmin(req) ? text(body.channel, 40) || 'office' : 'portal',
            received_at: received,
            due_at: addDays(received, RESPONSE_DAYS),
            status: 'Open',
            response: '',
            completed_at: null,
            history: [{ status: 'Open', at: nowIso(), by, note: 'Request received' }]
        };
        const saved = await saveRecord(connectionOf(req), T.request, `req-${keyFor()}`, record);
        res.status(201).json({
            success: true,
            message: `Request received. The transport office must respond by ${new Date(record.due_at).toLocaleDateString('en-IN')}.`,
            data: withDeadline(saved)
        });
    } catch (error) { fail(res, error); }
});

router.put('/api/privacy/requests/:id', adminOnly, async (req, res) => {
    const body = req.body || {};
    const status = text(body.status, 20);
    if (!REQUEST_STATUSES.includes(status)) return res.status(400).json({ success: false, message: 'Choose a status.' });
    const response = text(body.response, 2000);
    if ((status === 'Completed' || status === 'Rejected') && !response) {
        return res.status(400).json({ success: false, message: 'Write the response sent to the person.' });
    }
    try {
        const connection = connectionOf(req);
        const existing = await recordById(connection, T.request, req.params.id);
        if (!existing) return res.status(404).json({ success: false, message: 'Request not found.' });
        const by = req.user.name || req.user.sub;
        const updated = {
            ...stripMeta(existing),
            status,
            response: response || existing.response,
            completed_at: status === 'Completed' || status === 'Rejected' ? nowIso() : null,
            history: [...(existing.history || []), { status, at: nowIso(), by, note: response || null }]
        };
        delete updated.days_left;
        delete updated.overdue;
        await updateRecord(connection, T.request, existing.id, updated);
        res.json({ success: true, message: `Request marked ${status.toLowerCase()}.`, data: withDeadline({ ...updated, id: existing.id }) });
    } catch (error) { fail(res, error); }
});

// ---------------------------------------------------------------------------
// Export ("Right to access personal data")
// ---------------------------------------------------------------------------
async function safeQuery(connection, sql, params) {
    try {
        const [rows] = await connection.promise().query(sql, params);
        return rows;
    } catch (error) {
        // F36: the database's own text stays in the server log.
        console.error('Privacy export: a part could not be read:', error.code || error.message);
        return { unavailable: 'This part could not be read. Ask the office to try again.' };
    }
}

router.get('/api/privacy/export/:kind/:id', async (req, res) => {
    const { kind, id } = req.params;
    if (!isAdmin(req) && !(kind === req.user.role && String(id).toLowerCase() === String(req.user.sub).toLowerCase())) {
        return res.status(403).json({ success: false, message: 'You can only download your own data.' });
    }
    try {
        const connection = connectionOf(req);
        const data = { exported_at: nowIso(), person_type: kind, id };

        if (kind === 'traveller') {
            const travellers = await safeQuery(connection, 'SELECT * FROM traveller WHERE rollno = ?', [id]);
            if (Array.isArray(travellers) && !travellers.length) return res.status(404).json({ success: false, message: 'No traveller with this roll number.' });
            data.profile = Array.isArray(travellers) ? travellers[0] : travellers;
            data.attendance = await safeQuery(connection, 'SELECT attendance_date, status, marked_by, timestamp FROM attendance WHERE rollno = ? ORDER BY attendance_date', [id]);
            const internships = await listRecords(connection, 'student_internship');
            data.internship_placement = internships
                .filter((e) => String(e.rollno).toLowerCase() === String(id).toLowerCase())
                .map(({ letter_id, ...e }) => ({ ...e, letter: letter_id ? 'uploaded (ask the office for a copy)' : null }));
            const seating = await listRecords(connection, 'bus_seating');
            data.seat_allocation = seating.flatMap((plan) => (plan.seats || [])
                .filter((s) => String(s.rollno || '').toLowerCase() === String(id).toLowerCase())
                .map((s) => ({ vehicleid: plan.vehicleid, seat_no: s.seat_no, allocated_at: s.allocated_at })));
            data.bus_fee = stripMetaSafe(await getRecord(connection, 'bus_fee', id));
        } else if (kind === 'driver') {
            const drivers = await safeQuery(connection, 'SELECT * FROM driver WHERE staffcode = ?', [id]);
            if (Array.isArray(drivers) && !drivers.length) return res.status(404).json({ success: false, message: 'No driver with this staff code.' });
            if (Array.isArray(drivers)) {
                const { photo, ...profile } = drivers[0];
                data.profile = { ...profile, photo: photo ? 'photo on file (ask the office for a copy)' : null };
            } else {
                data.profile = drivers;
            }
            data.queries = await safeQuery(connection, 'SELECT query_text, status, submitted_at FROM driver_queries WHERE staffcode = ?', [id]);
            data.leave_requests = await safeQuery(connection, 'SELECT leave_date, reason, status FROM leave_requests WHERE staffcode = ?', [id]);
            data.emergency_alerts = await safeQuery(connection,
                `SELECT request_id, vehicle_id, emergency_reason, action_type, expected_delay, latitude, longitude, description, status, created_at
                 FROM emergency_route_requests WHERE driver_id = ?`, [id]);
        } else {
            return res.status(400).json({ success: false, message: 'Unknown person type.' });
        }

        data.consent = stripMetaSafe(await getRecord(connection, T.consent, consentKey(kind, id)));
        const requests = await listRecords(connection, T.request);
        data.privacy_requests = requests
            .filter((r) => r.subject_kind === kind && String(r.subject_id).toLowerCase() === String(id).toLowerCase())
            .map(stripMeta);

        res.setHeader('Content-Disposition', `attachment; filename="my-data-${kind}-${String(id).replace(/[^A-Za-z0-9_-]/g, '')}.json"`);
        res.json(data);
    } catch (error) { fail(res, error); }
});

function stripMetaSafe(record) {
    return record ? stripMeta(record) : null;
}

// ---------------------------------------------------------------------------
// Breach register
// ---------------------------------------------------------------------------
// Dates in a breach record must be real dates (or empty); an invalid one used to make
// cleanBreach throw, and POST then never answered (finding F13).
const BREACH_DATES = ['detected_at', 'board_notified_at', 'individuals_notified_at'];
function breachDateProblem(body) {
    const bad = BREACH_DATES.find((k) => body[k] !== undefined && body[k] !== null && body[k] !== ''
        && (typeof body[k] !== 'string' || Number.isNaN(Date.parse(body[k]))));
    return bad ? `${bad} must be a real date and time.` : null;
}
const refuseDate = (res, problem) => res.status(400).json({ success: false, message: problem, code: 'INVALID_INPUT' });

function cleanBreach(body) {
    return {
        title: text(body.title, 200),
        detected_at: body.detected_at ? new Date(body.detected_at).toISOString() : nowIso(),
        description: text(body.description, 3000),
        data_categories: text(body.data_categories, 500),
        affected_scope: text(body.affected_scope, 1000),
        affected_count: Number.isFinite(Number(body.affected_count)) ? Math.max(0, Math.round(Number(body.affected_count))) : null,
        likely_impact: text(body.likely_impact, 2000),
        steps_taken: text(body.steps_taken, 2000),
        user_steps: text(body.user_steps, 2000),
        board_notified_at: body.board_notified_at ? new Date(body.board_notified_at).toISOString() : null,
        individuals_notified_at: body.individuals_notified_at ? new Date(body.individuals_notified_at).toISOString() : null,
        status: BREACH_STATUSES.includes(body.status) ? body.status : 'Open'
    };
}

router.get('/api/privacy/breaches', adminOnly, async (req, res) => {
    try {
        res.json({ success: true, data: await listRecords(connectionOf(req), T.breach) });
    } catch (error) { fail(res, error); }
});

router.post('/api/privacy/breaches', adminOnly, async (req, res) => {
    const dateProblem = breachDateProblem(req.body || {});
    if (dateProblem) return refuseDate(res, dateProblem);
    const breach = cleanBreach(req.body || {});
    if (!breach.title || !breach.description) {
        return res.status(400).json({ success: false, message: 'Give a title and what happened.' });
    }
    try {
        const by = req.user.name || req.user.sub;
        const saved = await saveRecord(connectionOf(req), T.breach, `breach-${keyFor()}`, {
            ...breach, created_by: by, created_at: nowIso(), history: [{ status: breach.status, at: nowIso(), by, note: 'Breach recorded' }]
        });
        res.status(201).json({ success: true, message: 'Breach recorded. Inform affected people and the Data Protection Board without delay.', data: saved });
    } catch (error) { fail(res, error); }
});

router.put('/api/privacy/breaches/:id', adminOnly, async (req, res) => {
    try {
        const connection = connectionOf(req);
        const existing = await recordById(connection, T.breach, req.params.id);
        if (!existing) return res.status(404).json({ success: false, message: 'Breach record not found.' });
        const dateProblem = breachDateProblem(req.body || {});
        if (dateProblem) return refuseDate(res, dateProblem);
        const breach = cleanBreach({ ...existing, ...(req.body || {}) });
        if (!breach.title || !breach.description) return res.status(400).json({ success: false, message: 'Give a title and what happened.' });
        const by = req.user.name || req.user.sub;
        const updated = {
            ...stripMeta(existing),
            ...breach,
            updated_at: nowIso(),
            history: [...(existing.history || []), { status: breach.status, at: nowIso(), by, note: 'Updated' }]
        };
        await updateRecord(connection, T.breach, existing.id, updated);
        res.json({ success: true, message: 'Breach record updated.', data: { ...updated, id: existing.id } });
    } catch (error) { fail(res, error); }
});

module.exports = router;
