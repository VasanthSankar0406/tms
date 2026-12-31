// Shared helpers for "Internship & Placement" entries.
// Entries live in app_records (record_type = 'student_internship');
// approval / offer letters live in their own internship_letter table.
// Status is never stored: it is always derived from the dates, so seats and
// attendance "restore" automatically once the To date has passed.

const { listRecords } = require('./dbRecords');

const RECORD_TYPE = 'student_internship';

const TYPES = ['Internship', 'Placement Drive', 'Industrial Visit', 'Other'];
const LOCATION_TYPES = ['On-campus', 'Off-campus', 'Remote'];
const SEAT_ACTIONS = ['pause', 'keep'];

// Short label shown on other pages while a student is away
const DUTY_LABELS = {
    'Internship': 'On Internship',
    'Placement Drive': 'Placement Drive',
    'Industrial Visit': 'Industrial Visit',
    'Other': 'On Duty'
};

const pad = (n) => String(n).padStart(2, '0');

// Normalise a Date / 'YYYY-MM-DD...' value to 'YYYY-MM-DD' (server local time)
const toDateString = (value) => {
    if (!value) return '';
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return '';
        return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
};

const isValidDateString = (value) => {
    const s = toDateString(value);
    if (!s) return false;
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const todayString = () => toDateString(new Date());
const normRoll = (value) => String(value || '').trim().toLowerCase();

const statusOn = (entry, date = todayString()) => {
    if (entry.from_date > date) return 'Upcoming';
    if (entry.to_date < date) return 'Completed';
    return 'Ongoing';
};

const isActiveOn = (entry, date) => entry.from_date <= date && date <= entry.to_date;
const rangesOverlap = (a, b) => a.from_date <= b.to_date && b.from_date <= a.to_date;

const dayCount = (from, to) => {
    const ms = new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`);
    return Math.round(ms / 86400000) + 1;
};

const dutyLabel = (entry) => DUTY_LABELS[entry.type] || 'On Duty';

async function listInternships(connection) {
    return listRecords(connection, RECORD_TYPE);
}

async function internshipById(connection, id) {
    const [rows] = await connection.promise().query(
        'SELECT id, record_key, payload FROM app_records WHERE id = ? AND record_type = ? LIMIT 1',
        [id, RECORD_TYPE]
    );
    if (!rows.length) return null;
    const payload = typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload) : rows[0].payload;
    return { ...payload, id: Number(rows[0].id), record_key: rows[0].record_key };
}

/** Map of normalised rollno → entry for every entry active on `date`. */
async function activeByRollno(connection, date = todayString()) {
    const map = new Map();
    const entries = await listInternships(connection);
    entries.forEach((entry) => {
        if (isActiveOn(entry, date)) map.set(normRoll(entry.rollno), entry);
    });
    return map;
}

// ---------------------------------------------------------------------------
// Letter storage
// ---------------------------------------------------------------------------
let letterTableReady = null;

function ensureLetterTable(connection) {
    if (!letterTableReady) {
        letterTableReady = connection.promise().query(`
            CREATE TABLE IF NOT EXISTS internship_letter (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                file_name VARCHAR(255) NOT NULL,
                mime_type VARCHAR(120) NOT NULL,
                file_size INT NOT NULL,
                data MEDIUMBLOB NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `).catch((error) => {
            letterTableReady = null;
            throw error;
        });
    }
    return letterTableReady;
}

async function saveLetter(connection, file) {
    await ensureLetterTable(connection);
    const [result] = await connection.promise().query(
        'INSERT INTO internship_letter (file_name, mime_type, file_size, data) VALUES (?, ?, ?, ?)',
        [String(file.originalname || 'letter').slice(0, 255), file.mimetype, file.size, file.buffer]
    );
    return { letter_id: Number(result.insertId), letter_name: file.originalname, letter_mime: file.mimetype, letter_size: file.size };
}

async function getLetter(connection, letterId) {
    await ensureLetterTable(connection);
    const [rows] = await connection.promise().query(
        'SELECT id, file_name, mime_type, file_size, data FROM internship_letter WHERE id = ? LIMIT 1',
        [letterId]
    );
    return rows[0] || null;
}

/** Delete a letter once no entry references it (one letter can serve a whole placement batch). */
async function deleteLetterIfUnused(connection, letterId) {
    if (!letterId) return;
    const entries = await listInternships(connection);
    if (entries.some((entry) => Number(entry.letter_id) === Number(letterId))) return;
    await ensureLetterTable(connection);
    await connection.promise().query('DELETE FROM internship_letter WHERE id = ?', [letterId]);
}

module.exports = {
    RECORD_TYPE,
    TYPES,
    LOCATION_TYPES,
    SEAT_ACTIONS,
    toDateString,
    isValidDateString,
    todayString,
    normRoll,
    statusOn,
    isActiveOn,
    rangesOverlap,
    dayCount,
    dutyLabel,
    listInternships,
    internshipById,
    activeByRollno,
    ensureLetterTable,
    saveLetter,
    getLetter,
    deleteLetterIfUnused
};
