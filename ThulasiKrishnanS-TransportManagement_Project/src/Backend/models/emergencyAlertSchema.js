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

// Columns added to tables created by the earlier "Emergency Route Requests" version
const NEW_COLUMNS = {
    driver_phone: 'VARCHAR(20) NULL',
    action_type: 'VARCHAR(30) NULL',
    skipped_stages: 'TEXT NULL',
    new_stages: 'TEXT NULL',
    expected_delay: 'VARCHAR(10) NULL',
    latitude: 'DECIMAL(10,7) NULL',
    longitude: 'DECIMAL(10,7) NULL',
    status_history: 'LONGTEXT NULL',
    approved_by: 'VARCHAR(150) NULL',
    replacement_bus_id: 'VARCHAR(50) NULL',
    acknowledged_at: 'TIMESTAMP NULL DEFAULT NULL',
    approved_at: 'TIMESTAMP NULL DEFAULT NULL',
    resolved_at: 'TIMESTAMP NULL DEFAULT NULL'
};

const STATUS_ENUM = "ENUM('Sent','Acknowledged','Approved','Resolved','Rejected','Pending','Completed') NOT NULL DEFAULT 'Sent'";

let schemaReady = null;

async function upgradeSchema(connection) {
    const db = connection.promise();

    await db.query(`
        CREATE TABLE IF NOT EXISTS ${TABLE} (
            id INT AUTO_INCREMENT PRIMARY KEY,
            request_id VARCHAR(50) NOT NULL UNIQUE,
            driver_id VARCHAR(50) NOT NULL,
            driver_name VARCHAR(255) NULL,
            driver_phone VARCHAR(20) NULL,
            vehicle_id VARCHAR(50) NOT NULL,
            original_route_id VARCHAR(50) NOT NULL,
            original_route_name VARCHAR(255) NULL,
            emergency_reason VARCHAR(255) NOT NULL,
            action_type VARCHAR(30) NULL,
            skipped_stages TEXT NULL,
            new_stages TEXT NULL,
            expected_delay VARCHAR(10) NULL,
            current_location VARCHAR(255) NOT NULL DEFAULT '',
            latitude DECIMAL(10,7) NULL,
            longitude DECIMAL(10,7) NULL,
            proposed_route TEXT NULL,
            description TEXT NULL,
            attachment LONGTEXT NULL,
            status ${STATUS_ENUM},
            status_history LONGTEXT NULL,
            admin_remarks TEXT NULL,
            suggested_route TEXT NULL,
            reviewed_by VARCHAR(100) NULL,
            reviewed_at TIMESTAMP NULL DEFAULT NULL,
            approved_by VARCHAR(150) NULL,
            replacement_bus_id VARCHAR(50) NULL,
            acknowledged_at TIMESTAMP NULL DEFAULT NULL,
            approved_at TIMESTAMP NULL DEFAULT NULL,
            resolved_at TIMESTAMP NULL DEFAULT NULL,
            completed_at TIMESTAMP NULL DEFAULT NULL,
            driver_acknowledged_at TIMESTAMP NULL DEFAULT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_err_status (status),
            INDEX idx_err_driver (driver_id),
            INDEX idx_err_vehicle (vehicle_id),
            INDEX idx_err_route (original_route_id),
            INDEX idx_err_created (created_at)
        )
    `);

    // Upgrade a table created by the earlier version
    const [columns] = await db.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [TABLE]
    );
    const existing = new Map(columns.map((c) => [c.COLUMN_NAME, c]));

    for (const [name, definition] of Object.entries(NEW_COLUMNS)) {
        if (!existing.has(name)) {
            await db.query(`ALTER TABLE ${TABLE} ADD COLUMN ${name} ${definition}`);
        }
    }

    const statusColumn = existing.get('status');
    if (statusColumn && !String(statusColumn.COLUMN_TYPE).includes("'Sent'")) {
        await db.query(`ALTER TABLE ${TABLE} MODIFY COLUMN status ${STATUS_ENUM}`);
    }

    // The new flow does not require these; the old table had them NOT NULL
    for (const name of ['proposed_route', 'description']) {
        const col = existing.get(name);
        if (col && col.IS_NULLABLE === 'NO') {
            await db.query(`ALTER TABLE ${TABLE} MODIFY COLUMN ${name} TEXT NULL`);
        }
    }

    // Map legacy statuses onto the new lifecycle
    await db.query(`UPDATE ${TABLE} SET status = 'Sent' WHERE status = 'Pending'`);
    await db.query(
        `UPDATE ${TABLE} SET status = 'Resolved', resolved_at = COALESCE(resolved_at, completed_at, updated_at)
         WHERE status = 'Completed'`
    );
    await db.query(
        `UPDATE ${TABLE} SET approved_at = COALESCE(approved_at, reviewed_at), approved_by = COALESCE(approved_by, reviewed_by)
         WHERE status IN ('Approved', 'Resolved') AND reviewed_at IS NOT NULL`
    );
}

/** Create / upgrade the table once per process. */
function ensureEmergencyAlertSchema(connection) {
    if (!schemaReady) {
        schemaReady = upgradeSchema(connection).catch((error) => {
            schemaReady = null;
            throw error;
        });
    }
    return schemaReady;
}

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
    ensureEmergencyAlertSchema,
    toAlert
};
