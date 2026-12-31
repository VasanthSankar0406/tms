-- 003_app_schema.sql  (security audit finding F40: no schema changes by the application)
--
-- Until now the application itself created these tables and added or changed these columns
-- at every start (server.js, models/delayMonitoringSchema.js) or on first use
-- (models/emergencyAlertSchema.js, internshipStore.js). That code is removed; this script
-- does the same work once, run by a person. The application now only checks, at start-up,
-- that everything below is there (schemaCheck.js) and refuses to start if not.
--
-- Safe to run on a database the application has already set up: every step first checks
-- whether its table, column or key exists, and changes nothing that is already in place.
-- Run it by hand, first on the local test database (tms_test), then on the development
-- database, as an account that may CREATE, ALTER and CREATE ROUTINE (not the application's
-- own account). Run it in the mysql client or MySQL Workbench (it uses DELIMITER).
--
-- Needs first: the original tables (route, stage, vehicle, driver, ...) from the project's
-- schema files. 001 (a baseline of those tables) is still to be written from a real database.
--
-- No undo script: these tables hold the application's records (fees, payments, washing,
-- internships, trips, alerts). To go back, restore the backup taken before running this.
--
-- Before running: take a backup. Step 2 adds a unique key on traveller.rollno; if two
-- travellers share a roll number, that step stops with "Duplicate entry" and the duplicates
-- must be resolved by a person first (the application used to stop at start-up in that case).

-- ---------------------------------------------------------------------------
-- Helpers (removed again at the end of this script)
-- ---------------------------------------------------------------------------
DELIMITER //

DROP PROCEDURE IF EXISTS tms_add_column //
CREATE PROCEDURE tms_add_column(IN t VARCHAR(64), IN c VARCHAR(64), IN definition VARCHAR(500))
BEGIN
    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = t AND COLUMN_NAME = c) THEN
        SET @tms_sql = CONCAT('ALTER TABLE `', t, '` ADD COLUMN `', c, '` ', definition);
        PREPARE tms_stmt FROM @tms_sql;
        EXECUTE tms_stmt;
        DEALLOCATE PREPARE tms_stmt;
    END IF;
END //

DROP PROCEDURE IF EXISTS tms_add_key //
CREATE PROCEDURE tms_add_key(IN t VARCHAR(64), IN k VARCHAR(64), IN definition VARCHAR(500))
BEGIN
    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
                   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = t AND INDEX_NAME = k) THEN
        SET @tms_sql = CONCAT('ALTER TABLE `', t, '` ADD ', definition);
        PREPARE tms_stmt FROM @tms_sql;
        EXECUTE tms_stmt;
        DEALLOCATE PREPARE tms_stmt;
    END IF;
END //

-- The emergency-alert table from the earlier version had another status list and two
-- NOT NULL text columns; the alert screens need the newer list and allow those empty.
DROP PROCEDURE IF EXISTS tms_upgrade_emergency_table //
CREATE PROCEDURE tms_upgrade_emergency_table()
BEGIN
    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'emergency_route_requests'
                 AND COLUMN_NAME = 'status' AND COLUMN_TYPE NOT LIKE '%''Sent''%') THEN
        ALTER TABLE emergency_route_requests MODIFY COLUMN status
            ENUM('Sent','Acknowledged','Approved','Resolved','Rejected','Pending','Completed') NOT NULL DEFAULT 'Sent';
    END IF;
    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'emergency_route_requests'
                 AND COLUMN_NAME = 'proposed_route' AND IS_NULLABLE = 'NO') THEN
        ALTER TABLE emergency_route_requests MODIFY COLUMN proposed_route TEXT NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'emergency_route_requests'
                 AND COLUMN_NAME = 'description' AND IS_NULLABLE = 'NO') THEN
        ALTER TABLE emergency_route_requests MODIFY COLUMN description TEXT NULL;
    END IF;
END //

DELIMITER ;

-- ---------------------------------------------------------------------------
-- 1. Records store used by fees, payments, washing, seating, internships, privacy, ...
--    (was server.js, every start)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_records (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    record_type VARCHAR(80) NOT NULL,
    record_key VARCHAR(190) NOT NULL,
    payload JSON NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_app_records_type_key (record_type, record_key),
    KEY idx_app_records_type_id (record_type, id)
);
CALL tms_add_key('app_records', 'uq_app_records_type_key', 'UNIQUE KEY uq_app_records_type_key (record_type, record_key)');
CALL tms_add_key('app_records', 'idx_app_records_type_id', 'KEY idx_app_records_type_id (record_type, id)');

-- ---------------------------------------------------------------------------
-- 2. Travellers (was server.js, every start)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS traveller (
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
);
CALL tms_add_column('traveller', 'name', "VARCHAR(255) NOT NULL DEFAULT ''");
CALL tms_add_column('traveller', 'rollno', "VARCHAR(50) NOT NULL DEFAULT ''");
CALL tms_add_column('traveller', 'role', 'VARCHAR(100) NULL');
CALL tms_add_column('traveller', 'year', 'VARCHAR(50) NULL');
CALL tms_add_column('traveller', 'stafftype', 'VARCHAR(100) NULL');
CALL tms_add_column('traveller', 'branch', 'VARCHAR(100) NULL');
CALL tms_add_column('traveller', 'phoneno', 'VARCHAR(20) NULL');
CALL tms_add_column('traveller', 'city', 'VARCHAR(100) NULL');
CALL tms_add_column('traveller', 'place', 'VARCHAR(100) NULL');
CALL tms_add_column('traveller', 'stage_name', 'VARCHAR(100) NULL');
CALL tms_add_column('traveller', 'point', 'VARCHAR(100) NULL');
CALL tms_add_column('traveller', 'routeid', 'VARCHAR(50) NULL');

-- Older rows kept the city in `place` and the boarding point in `point` (the application
-- copied these at every start; done once here). Only empty values are filled.
UPDATE traveller SET city = place WHERE (city IS NULL OR city = '') AND place IS NOT NULL;
UPDATE traveller SET stage_name = point WHERE (stage_name IS NULL OR stage_name = '') AND point IS NOT NULL;

CALL tms_add_key('traveller', 'uk_traveller_rollno', 'UNIQUE KEY uk_traveller_rollno (rollno)');

-- ---------------------------------------------------------------------------
-- 3. Stop positions and order on stages (was models/delayMonitoringSchema.js, every start)
-- ---------------------------------------------------------------------------
CALL tms_add_column('stage', 'latitude', 'DECIMAL(10,8) NULL');
CALL tms_add_column('stage', 'longitude', 'DECIMAL(11,8) NULL');
CALL tms_add_column('stage', 'sequence_order', 'INT NOT NULL DEFAULT 1');

-- ---------------------------------------------------------------------------
-- 4. Trips and delay monitoring (was models/delayMonitoringSchema.js, every start)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bus_trips (
    id INT AUTO_INCREMENT PRIMARY KEY,
    trip_id VARCHAR(60) UNIQUE NOT NULL,
    driver_id VARCHAR(50) NOT NULL,
    driver_name VARCHAR(255) NULL,
    vehicle_id VARCHAR(50) NOT NULL,
    route_id VARCHAR(50) NOT NULL,
    route_name VARCHAR(255) NULL,
    trip_start_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    trip_end_time DATETIME NULL,
    status ENUM('active', 'completed', 'cancelled') NOT NULL DEFAULT 'active',
    last_latitude DECIMAL(10,8) NULL,
    last_longitude DECIMAL(11,8) NULL,
    speed DECIMAL(5,2) DEFAULT 0,
    heading DECIMAL(5,2) DEFAULT 0,
    gps_accuracy DECIMAL(6,2) DEFAULT 0,
    last_gps_timestamp DATETIME NULL,
    current_stop_id VARCHAR(50) NULL,
    current_stop_name VARCHAR(255) NULL,
    next_stop_id VARCHAR(50) NULL,
    next_stop_name VARCHAR(255) NULL,
    current_delay_minutes INT DEFAULT 0,
    delay_status ENUM('On Time', 'Minor Delay', 'Delayed', 'Major Delay') DEFAULT 'On Time',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_bt_status (status),
    INDEX idx_bt_vehicle (vehicle_id),
    INDEX idx_bt_route (route_id),
    INDEX idx_bt_driver (driver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS trip_stop_schedules (
    id INT AUTO_INCREMENT PRIMARY KEY,
    trip_id VARCHAR(60) NOT NULL,
    stop_id VARCHAR(50) NOT NULL,
    stop_name VARCHAR(255) NOT NULL,
    stop_sequence INT NOT NULL,
    latitude DECIMAL(10,8) NOT NULL,
    longitude DECIMAL(11,8) NOT NULL,
    scheduled_arrival TIME NOT NULL,
    actual_arrival DATETIME NULL,
    actual_departure DATETIME NULL,
    estimated_arrival TIME NULL,
    delay_minutes INT DEFAULT 0,
    delay_status ENUM('On Time', 'Minor Delay', 'Delayed', 'Major Delay') DEFAULT 'On Time',
    status ENUM('pending', 'arrived', 'departed', 'skipped') DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_trip_stop (trip_id, stop_id),
    INDEX idx_tss_trip (trip_id),
    INDEX idx_tss_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS gps_location_history (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    trip_id VARCHAR(60) NOT NULL,
    driver_id VARCHAR(50) NOT NULL,
    vehicle_id VARCHAR(50) NOT NULL,
    latitude DECIMAL(10,8) NOT NULL,
    longitude DECIMAL(11,8) NOT NULL,
    accuracy DECIMAL(6,2) DEFAULT 0,
    speed DECIMAL(5,2) DEFAULT 0,
    heading DECIMAL(5,2) DEFAULT 0,
    recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_glh_trip_time (trip_id, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS stop_arrival_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    trip_id VARCHAR(60) NOT NULL,
    route_id VARCHAR(50) NOT NULL,
    vehicle_id VARCHAR(50) NOT NULL,
    stop_id VARCHAR(50) NOT NULL,
    stop_name VARCHAR(255) NOT NULL,
    scheduled_arrival TIME NOT NULL,
    actual_arrival DATETIME NOT NULL,
    delay_minutes INT NOT NULL DEFAULT 0,
    arrival_status ENUM('On Time', 'Minor Delay', 'Delayed', 'Major Delay') NOT NULL,
    detection_method VARCHAR(50) DEFAULT 'GPS Geofence',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_sah_trip_stop (trip_id, stop_id),
    INDEX idx_sah_route (route_id),
    INDEX idx_sah_stop (stop_id),
    INDEX idx_sah_date (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS delay_notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    trip_id VARCHAR(60) NOT NULL,
    route_id VARCHAR(50) NOT NULL,
    vehicle_id VARCHAR(50) NOT NULL,
    stop_id VARCHAR(50) NULL,
    stop_name VARCHAR(255) NULL,
    recipient_type ENUM('admin', 'student') NOT NULL,
    recipient_id VARCHAR(100) NULL,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    delay_minutes INT NOT NULL DEFAULT 0,
    is_read TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_dn_recip (recipient_type, recipient_id, is_read),
    INDEX idx_dn_trip (trip_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------------
-- 5. Emergency alerts (was models/emergencyAlertSchema.js, on the first alert request)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS emergency_route_requests (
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
    status ENUM('Sent','Acknowledged','Approved','Resolved','Rejected','Pending','Completed') NOT NULL DEFAULT 'Sent',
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
);
-- Columns the earlier version of the table did not have
CALL tms_add_column('emergency_route_requests', 'driver_phone', 'VARCHAR(20) NULL');
CALL tms_add_column('emergency_route_requests', 'action_type', 'VARCHAR(30) NULL');
CALL tms_add_column('emergency_route_requests', 'skipped_stages', 'TEXT NULL');
CALL tms_add_column('emergency_route_requests', 'new_stages', 'TEXT NULL');
CALL tms_add_column('emergency_route_requests', 'expected_delay', 'VARCHAR(10) NULL');
CALL tms_add_column('emergency_route_requests', 'latitude', 'DECIMAL(10,7) NULL');
CALL tms_add_column('emergency_route_requests', 'longitude', 'DECIMAL(10,7) NULL');
CALL tms_add_column('emergency_route_requests', 'status_history', 'LONGTEXT NULL');
CALL tms_add_column('emergency_route_requests', 'approved_by', 'VARCHAR(150) NULL');
CALL tms_add_column('emergency_route_requests', 'replacement_bus_id', 'VARCHAR(50) NULL');
CALL tms_add_column('emergency_route_requests', 'acknowledged_at', 'TIMESTAMP NULL DEFAULT NULL');
CALL tms_add_column('emergency_route_requests', 'approved_at', 'TIMESTAMP NULL DEFAULT NULL');
CALL tms_add_column('emergency_route_requests', 'resolved_at', 'TIMESTAMP NULL DEFAULT NULL');
CALL tms_upgrade_emergency_table();

-- Old alerts onto the newer status list (the application did this on first use; once here).
UPDATE emergency_route_requests SET status = 'Sent' WHERE status = 'Pending';
UPDATE emergency_route_requests SET status = 'Resolved', resolved_at = COALESCE(resolved_at, completed_at, updated_at)
 WHERE status = 'Completed';
UPDATE emergency_route_requests SET approved_at = COALESCE(approved_at, reviewed_at), approved_by = COALESCE(approved_by, reviewed_by)
 WHERE status IN ('Approved', 'Resolved') AND reviewed_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Internship and placement letters (was internshipStore.js, on the first letter)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS internship_letter (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    file_size INT NOT NULL,
    data MEDIUMBLOB NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------------
-- Remove the helpers
-- ---------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS tms_add_column;
DROP PROCEDURE IF EXISTS tms_add_key;
DROP PROCEDURE IF EXISTS tms_upgrade_emergency_table;

-- After this script (and 002), the application's own database account needs only SELECT,
-- INSERT, UPDATE and DELETE on this database (finding S26). Suggested, with real names:
--   GRANT SELECT, INSERT, UPDATE, DELETE ON <database>.* TO '<app user>'@'<host>';
--   (and, for the activity log, table-level grants as described in 002_audit_log.sql)
