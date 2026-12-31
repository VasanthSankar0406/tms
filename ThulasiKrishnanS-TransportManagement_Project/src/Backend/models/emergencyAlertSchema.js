// EmergencyAlert model
// ---------------------------------------------------------------------------
// Stored in the existing `emergency_route_requests` table, upgraded in place:
//   busId → vehicle_id, routeId → original_route_id, driverId → driver_id,
//   reason → emergency_reason, actionType → action_type,
//   skippedStages / newStages → skipped_stages / new_stages (JSON text),
//   delay → expected_delay, note → description, photo → attachment (data URL),
//   lat / lng → latitude / longitude, status, statusHistory → status_history (JSON text),
//   adminNote → admin_remarks, approvedBy → approved_by, replacementBusId → replacement_bus_id.
// Old rows are kept: Pending becomes Sent, Completed becomes Resolved.

const TABLE = 'emergency_route_requests';

const REASONS = [
    'Road Block',
    'Accident',
    'Breakdown',
    'Flood/Heavy Rain',
    'Traffic Jam',
    'Police Diversion',
    'Medical Emergency',
    'Other'
];

const ACTION_TYPES = {
    alternate_route: 'Alternate route',
    bus_stopped: 'Bus stopped',
    need_replacement: 'Need replacement bus'
};

const DELAYS = {
    '10': '10 min',
    '20': '20 min',
    '30': '30 min',
    '60': '1 hr',
    unknown: 'Unknown'
};

const STATUSES = ['Sent', 'Acknowledged', 'Approved', 'Resolved'];
const ACTIVE_STATUSES = ['Sent', 'Acknowledged', 'Approved'];

// The table, and its upgrade from the earlier version, are in migrations/003_app_schema.sql
// (finding F40); the application no longer creates or changes it.

// ---------------------------------------------------------------------------
// Row → API object
// ---------------------------------------------------------------------------
const parseJson = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    if (typeof value !== 'string') return value;
    try {
        return JSON.parse(value);
    } catch (_) {
        return fallback;
    }
};

const iso = (value) => (value ? new Date(value).toISOString() : null);

// Older rows have no history: rebuild it from their timestamps
function legacyHistory(row) {
    const history = [{ status: 'Sent', action: 'Alert sent by driver', at: iso(row.created_at), by: row.driver_name || row.driver_id }];
    if (row.reviewed_at) {
        history.push({
            status: row.status === 'Rejected' ? 'Rejected' : 'Approved',
            action: row.status === 'Rejected' ? 'Request rejected' : 'Route change approved',
            at: iso(row.reviewed_at),
            by: row.reviewed_by || 'Transport Office',
            note: row.admin_remarks || null
        });
    }
    if (row.completed_at || row.resolved_at) {
        history.push({ status: 'Resolved', action: 'Marked resolved', at: iso(row.resolved_at || row.completed_at), by: 'Transport Office' });
    }
    return history;
}

/**
 * Convert a DB row to the EmergencyAlert shape returned by the API.
 * `includePhoto` is false for lists so the photo (a data URL) is only sent with single-alert requests.
 */
function toAlert(row, { includePhoto = false } = {}) {
    if (!row) return null;
    const history = parseJson(row.status_history, null);
    const createdAt = row.created_at ? new Date(row.created_at) : null;
    const firstResponse = row.acknowledged_at || row.approved_at || row.reviewed_at || row.resolved_at;
    const responseSeconds = createdAt && firstResponse
        ? Math.max(0, Math.round((new Date(firstResponse) - createdAt) / 1000))
        : null;

    const alert = {
        id: row.id,
        request_id: row.request_id,
        bus_id: row.vehicle_id,
        route_id: row.original_route_id,
        route_name: row.original_route_name,
        driver_id: row.driver_id,
        driver_name: row.driver_name,
        driver_phone: row.driver_phone,
        reason: row.emergency_reason,
        action_type: row.action_type || null,
        action_label: ACTION_TYPES[row.action_type] || (row.proposed_route ? 'Alternate route' : '—'),
        skipped_stages: parseJson(row.skipped_stages, []),
        new_stages: parseJson(row.new_stages, []),
        route_description: row.proposed_route || '',
        delay: row.expected_delay || null,
        delay_label: DELAYS[row.expected_delay] || (row.expected_delay ? `${row.expected_delay} min` : '—'),
        note: row.description || '',
        latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
        longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
        location_text: row.current_location || '',
        has_photo: Boolean(row.attachment),
        status: row.status === 'Pending' ? 'Sent' : row.status === 'Completed' ? 'Resolved' : row.status,
        status_history: Array.isArray(history) && history.length ? history : legacyHistory(row),
        admin_note: row.admin_remarks || '',
        approved_by: row.approved_by || null,
        replacement_bus_id: row.replacement_bus_id || null,
        created_at: iso(row.created_at),
        acknowledged_at: iso(row.acknowledged_at),
        approved_at: iso(row.approved_at || (row.status !== 'Rejected' ? row.reviewed_at : null)),
        resolved_at: iso(row.resolved_at || row.completed_at),
        updated_at: iso(row.updated_at),
        response_seconds: responseSeconds
    };
    if (includePhoto) alert.photo = row.attachment || null;
    return alert;
}

module.exports = {
    TABLE,
    REASONS,
    ACTION_TYPES,
    DELAYS,
    STATUSES,
    ACTIVE_STATUSES,
    toAlert
};
