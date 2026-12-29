// Per-driver passwords (finding F3, owner decision Q2 2026-12-29: drivers have no IMS accounts).
// Stored in app_records as type 'driver_credential', key = staff code, payload:
//   { hash: 'scrypt$<salt>$<hash>', must_change, set_by, set_at, changed_at }
// The plain password is never stored or logged. The admin creates a one-time temporary password;
// the driver must replace it at first sign-in.
'use strict';
const crypto = require('crypto');
const { getRecord, saveRecord } = require('./dbRecords');
const { hashPassword, checkPassword } = require('./authToken');

const TYPE = 'driver_credential';
const MIN_LENGTH = 10;
const MAX_LENGTH = 128;
// No look-alike characters (0/O, 1/l/I), so a temporary password can be read out or copied by hand.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function temporaryPassword(length = 14) {
    const out = [];
    while (out.length < length) {
        const byte = crypto.randomBytes(1)[0];
        if (byte < 256 - (256 % ALPHABET.length)) out.push(ALPHABET[byte % ALPHABET.length]); // no modulo bias
    }
    return out.join('');
}

const getCredential = (connection, staffcode) => getRecord(connection, TYPE, String(staffcode));

/** true if the password matches this driver's own stored hash. */
async function checkDriverPassword(connection, staffcode, password) {
    const credential = await getCredential(connection, staffcode);
    if (!credential || !credential.hash) return { ok: false, credential: null };
    return { ok: checkPassword(password, { hash: credential.hash }), credential };
}

/** Create a one-time temporary password for a driver. Returns it once; only its hash is kept. */
async function setTemporaryPassword(connection, staffcode, setBy) {
    const password = temporaryPassword();
    await saveRecord(connection, TYPE, String(staffcode), {
        hash: hashPassword(password), must_change: true, set_by: String(setBy), set_at: new Date().toISOString(), changed_at: null
    });
    return password;
}

/** Problem with a proposed new password, or null if it is acceptable. */
function newPasswordProblem(staffcode, current, next) {
    const value = String(next ?? '');
    if (value.length < MIN_LENGTH) return `The new password must have at least ${MIN_LENGTH} characters.`;
    if (value.length > MAX_LENGTH) return `The new password can have at most ${MAX_LENGTH} characters.`;
    if (value === String(current ?? '')) return 'The new password must be different from the current one.';
    if (value.toLowerCase().includes(String(staffcode).toLowerCase())) return 'The new password must not contain your staff code.';
    return null;
}

async function changePassword(connection, staffcode, next, previous) {
    await saveRecord(connection, TYPE, String(staffcode), {
        hash: hashPassword(next), must_change: false, set_by: previous?.set_by || null, set_at: previous?.set_at || null,
        changed_at: new Date().toISOString()
    });
}

module.exports = { checkDriverPassword, setTemporaryPassword, newPasswordProblem, changePassword, MIN_LENGTH };
