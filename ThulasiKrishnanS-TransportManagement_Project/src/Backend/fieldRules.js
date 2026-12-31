// Checks for the fields a route accepts (findings F20 and F13).
// A route lists the fields it accepts and a rule for each; anything else in the request is
// ignored, so a request cannot overwrite fields the server sets (bus, history, who did it).
//
//   const { changes, problem } = acceptFields(req.body, {
//       remarks: text(1000), service_date: date(), cost: number({ min: 0, max: 10000000 }),
//       status: oneOf(['Scheduled', 'Completed']), next_due_date: date({ nullable: true })
//   });
//
// Fields that are missing (undefined) are left out of `changes`. `problem` names the first
// bad field in words an admin can act on; it never repeats the value that was sent.
'use strict';

const isRealDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

const text = (max, { nullable = false } = {}) => (value, name) => {
    if (value === null && nullable) return { value: null };
    if (typeof value !== 'string') return { problem: `${name} must be text.` };
    const trimmed = value.trim();
    if (trimmed.length > max) return { problem: `${name} is too long (at most ${max} characters).` };
    return { value: trimmed };
};

const date = ({ nullable = false } = {}) => (value, name) => {
    if ((value === null || value === '') && nullable) return { value: null };
    if (!isRealDate(value)) return { problem: `${name} must be a real date written as YYYY-MM-DD.` };
    return { value };
};

const number = ({ min = -Infinity, max = Infinity, whole = false } = {}) => (value, name) => {
    const n = typeof value === 'number' ? value : (typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN);
    if (!Number.isFinite(n)) return { problem: `${name} must be a number.` };
    if (whole && !Number.isInteger(n)) return { problem: `${name} must be a whole number.` };
    if (n < min || n > max) return { problem: `${name} must be between ${min} and ${max}.` };
    return { value: n };
};

// A date, or a full ISO date-time whose date part is real (screens sometimes send back the
// value they received, e.g. "2026-01-31T00:00:00.000Z").
const dateLike = () => (value, name) => {
    if (typeof value === 'string' && (isRealDate(value) || (/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})?$/.test(value)
        && isRealDate(value.slice(0, 10)) && !Number.isNaN(Date.parse(value))))) return { value };
    return { problem: `${name} must be a real date written as YYYY-MM-DD.` };
};

// A time of day: HH:MM or HH:MM:SS (24-hour).
const timeOfDay = () => (value, name) => (
    typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)
        ? { value } : { problem: `${name} must be a time written as HH:MM.` }
);

// Text that must match a pattern; `what` says in words what is expected.
const pattern = (re, max, what) => (value, name) => {
    if (typeof value !== 'string' && typeof value !== 'number') return { problem: `${name} must be ${what}.` };
    const v = String(value).trim();
    if (v.length > max || !re.test(v)) return { problem: `${name} must be ${what}.` };
    return { value: v };
};

// A list of at most `max` items, each an object checked with `shape` (all its fields required).
const listOf = (shape, { max }) => (value, name) => {
    if (!Array.isArray(value)) return { problem: `${name} must be a list.` };
    if (value.length > max) return { problem: `${name} has too many items (at most ${max}).` };
    const out = [];
    for (const [i, item] of value.entries()) {
        if (!item || typeof item !== 'object') return { problem: `${name} item ${i + 1} is not valid.` };
        const clean = {};
        for (const [field, rule] of Object.entries(shape)) {
            const r = rule(item[field], `${name} item ${i + 1} ${field}`);
            if (r.problem) return { problem: r.problem };
            clean[field] = r.value;
        }
        out.push({ ...item, ...clean });
    }
    return { value: out };
};

const oneOf = (values) => (value, name) => (
    values.includes(value) ? { value } : { problem: `${name} must be one of: ${values.join(', ')}.` }
);

/** Returns { changes } with only the listed fields, checked, or { problem }. */
function acceptFields(body, rules) {
    const source = body && typeof body === 'object' ? body : {};
    const changes = {};
    for (const [name, rule] of Object.entries(rules)) {
        if (source[name] === undefined) continue;
        const result = rule(source[name], name);
        if (result.problem) return { problem: result.problem };
        changes[name] = result.value;
    }
    return { changes };
}

module.exports = { acceptFields, text, date, dateLike, timeOfDay, pattern, listOf, number, oneOf, isRealDate };
