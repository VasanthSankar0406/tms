// Finding F40: the app no longer creates or changes tables. A person runs the numbered
// scripts in migrations/ (see migrations/README.md); at start-up the app only checks that
// the tables, columns and keys it relies on are there, and refuses to start if not, naming
// the script to run. It only reads INFORMATION_SCHEMA, so its database account needs no
// CREATE or ALTER rights.
'use strict';

const S2 = '002_audit_log.sql';
const S3 = '003_app_schema.sql';
const S4 = '004_attendance.sql';

// Tables from the original schema files that the code uses; checked only for being there.
const BASELINE = {
    route: 'full_schema.sql', vehicle: 'full_schema.sql', driver: 'full_schema.sql', permit: 'full_schema.sql',
    fc: 'full_schema.sql', insurance: 'full_schema.sql', bus_location: 'full_schema.sql', leave_requests: 'full_schema.sql',
    driver_queries: 'full_schema.sql', device_location: 'full_schema.sql', student_attendance_count: 'full_schema.sql',
    temp_driver_assignments: 'scripts/create_assignment_table.js'
};

// Tables the original schema files already create (route, stage, vehicle, driver, ...) are
// checked only for the columns that migration 003 adds to them.
const REQUIRED = {
    app_records: {
        script: S3,
        columns: ['id', 'record_type', 'record_key', 'payload', 'created_at', 'updated_at'],
        // The app relies on this key for INSERT ... ON DUPLICATE KEY UPDATE (one record per key).
        indexes: ['uq_app_records_type_key']
    },
    traveller: {
        script: S3,
        columns: ['id', 'name', 'rollno', 'role', 'year', 'stafftype', 'branch', 'phoneno', 'city', 'place', 'stage_name', 'point', 'routeid'],
        indexes: ['uk_traveller_rollno']
    },
    stage: { script: S3, columns: ['latitude', 'longitude', 'sequence_order'] },
    bus_trips: {
        script: S3,
        columns: ['id', 'trip_id', 'driver_id', 'driver_name', 'vehicle_id', 'route_id', 'route_name', 'trip_start_time', 'trip_end_time',
            'status', 'last_latitude', 'last_longitude', 'speed', 'heading', 'gps_accuracy', 'last_gps_timestamp', 'current_stop_id',
            'current_stop_name', 'next_stop_id', 'next_stop_name', 'current_delay_minutes', 'delay_status', 'created_at', 'updated_at']
    },
    trip_stop_schedules: {
        script: S3,
        columns: ['id', 'trip_id', 'stop_id', 'stop_name', 'stop_sequence', 'latitude', 'longitude', 'scheduled_arrival', 'actual_arrival',
            'actual_departure', 'estimated_arrival', 'delay_minutes', 'delay_status', 'status', 'created_at', 'updated_at'],
        indexes: ['uq_trip_stop']
    },
    gps_location_history: {
        script: S3,
        columns: ['id', 'trip_id', 'driver_id', 'vehicle_id', 'latitude', 'longitude', 'accuracy', 'speed', 'heading', 'recorded_at']
    },
    stop_arrival_history: {
        script: S3,
        columns: ['id', 'trip_id', 'route_id', 'vehicle_id', 'stop_id', 'stop_name', 'scheduled_arrival', 'actual_arrival', 'delay_minutes',
            'arrival_status', 'detection_method', 'created_at'],
        indexes: ['uq_sah_trip_stop']
    },
    delay_notifications: {
        script: S3,
        columns: ['id', 'trip_id', 'route_id', 'vehicle_id', 'stop_id', 'stop_name', 'recipient_type', 'recipient_id', 'title', 'message',
            'delay_minutes', 'is_read', 'created_at']
    },
    emergency_route_requests: {
        script: S3,
        columns: ['id', 'request_id', 'driver_id', 'driver_name', 'driver_phone', 'vehicle_id', 'original_route_id', 'original_route_name',
            'emergency_reason', 'action_type', 'skipped_stages', 'new_stages', 'expected_delay', 'current_location', 'latitude', 'longitude',
            'proposed_route', 'description', 'attachment', 'status', 'status_history', 'admin_remarks', 'suggested_route', 'reviewed_by',
            'reviewed_at', 'approved_by', 'replacement_bus_id', 'acknowledged_at', 'approved_at', 'resolved_at', 'completed_at',
            'driver_acknowledged_at', 'created_at', 'updated_at']
    },
    internship_letter: { script: S3, columns: ['id', 'file_name', 'mime_type', 'file_size', 'data', 'created_at'] },
    attendance: {
        script: S4,
        columns: ['id', 'rollno', 'attendance_date', 'status', 'marked_by', 'timestamp'],
        indexes: ['unique_attendance']
    },
    audit_log: { script: S2, columns: ['id', 'at', 'actor', 'role', 'action', 'record_key', 'fields', 'outcome', 'client_address'] }
};

const lower = (value) => String(value || '').toLowerCase();

/** What is missing, as readable lines; [] when the database has everything. Reads only. */
async function schemaProblems(pool) {
    const tables = [...Object.keys(REQUIRED), ...Object.keys(BASELINE)];
    const db = pool.promise();
    const [columnRows] = await db.query(
        'SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)',
        [tables]
    );
    const [indexRows] = await db.query(
        'SELECT DISTINCT TABLE_NAME, INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)',
        [tables]
    );
    const columns = new Map(columnRows.map((r) => [`${lower(r.TABLE_NAME)}.${lower(r.COLUMN_NAME)}`, String(r.COLUMN_TYPE || '')]));
    const present = new Set(columnRows.map((r) => lower(r.TABLE_NAME)));
    const indexes = new Set(indexRows.map((r) => `${lower(r.TABLE_NAME)}.${lower(r.INDEX_NAME)}`));

    const problems = [];
    for (const [table, source] of Object.entries(BASELINE)) {
        if (!present.has(table)) problems.push(`table ${table} is missing (it comes from ${source})`);
    }
    for (const [table, spec] of Object.entries(REQUIRED)) {
        const run = `run migrations/${spec.script}`;
        // stage itself comes from the original schema files; only its added columns are checked.
        if (!present.has(table) && table !== 'stage') { problems.push(`table ${table} is missing (${run})`); continue; }
        const missing = spec.columns.filter((c) => !columns.has(`${table}.${c}`));
        if (missing.length) problems.push(`${missing.map((c) => `column ${table}.${c}`).join(', ')} missing (${run})`);
        for (const index of spec.indexes || []) {
            if (!indexes.has(`${table}.${lower(index)}`)) problems.push(`key ${table}.${index} is missing (${run})`);
        }
    }
    // The alert screens use the newer status list; a table from the earlier version has the old one.
    const status = columns.get('emergency_route_requests.status');
    if (status !== undefined && !status.includes("'Sent'")) {
        problems.push(`column emergency_route_requests.status has the earlier status list (run migrations/${S3})`);
    }
    return problems;
}

/** Refuse to start (throw) when the database is behind the migrations. */
async function requireSchema(pool) {
    const problems = await schemaProblems(pool);
    if (problems.length) {
        throw new Error('The database is missing what the app needs:\n  - ' + problems.join('\n  - ') +
            '\nRun the scripts in src/Backend/migrations/ in number order (see migrations/README.md).');
    }
}

module.exports = { REQUIRED, BASELINE, schemaProblems, requireSchema };
