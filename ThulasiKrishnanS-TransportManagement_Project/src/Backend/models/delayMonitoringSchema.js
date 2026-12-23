/**
 * Automatic Stop-wise Bus Delay Monitoring & Live Notification System
 * Database Schema Initializer & Extension
 */

const ensureDelayMonitoringSchema = async (dbConnection) => {
  const promiseDb = dbConnection.promise();

  try {
    // 1. Extend `stage` table with latitude, longitude, sequence_order if missing
    const [stageColumns] = await promiseDb.query("SHOW COLUMNS FROM stage");
    const existingStageCols = new Set((stageColumns || []).map((c) => c.Field));

    if (!existingStageCols.has("latitude")) {
      await promiseDb.query("ALTER TABLE stage ADD COLUMN latitude DECIMAL(10,8) NULL");
    }
    if (!existingStageCols.has("longitude")) {
      await promiseDb.query("ALTER TABLE stage ADD COLUMN longitude DECIMAL(11,8) NULL");
    }
    if (!existingStageCols.has("sequence_order")) {
      await promiseDb.query("ALTER TABLE stage ADD COLUMN sequence_order INT NOT NULL DEFAULT 1");
    }

    // 2. Bus Trips Table
    await promiseDb.query(`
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
    `);

    // 3. Trip Stop Schedules Table
    await promiseDb.query(`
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
    `);

    // 4. GPS Location History Table
    await promiseDb.query(`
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
    `);

    // 5. Stop Arrival History Table
    await promiseDb.query(`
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
    `);

    // 6. Delay Notifications Table
    await promiseDb.query(`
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
    `);

    // 7. Seed standard stops with sequence and GPS coordinates for College Routes
    // Route R004 (Bus #3) - Kovilpatti Town to National Engineering College (NEC)
    const sampleStopsR004 = [
      { id: "S401", name: "Kovilpatti Old Bus Stand", city: "Kovilpatti", routeid: "R004", arrival: "08:00:00", dep: "08:02:00", fee: 2000, lat: 9.17220000, lng: 77.86800000, seq: 1 },
      { id: "S402", name: "Lakshmi Nagar", city: "Kovilpatti", routeid: "R004", arrival: "08:15:00", dep: "08:17:00", fee: 2500, lat: 9.16200000, lng: 77.87500000, seq: 2 },
      { id: "S403", name: "Main Road (Roundana)", city: "Kovilpatti", routeid: "R004", arrival: "08:30:00", dep: "08:32:00", fee: 3000, lat: 9.17400000, lng: 77.87000000, seq: 3 },
      { id: "S404", name: "National Engineering College", city: "Kovilpatti", routeid: "R004", arrival: "08:50:00", dep: "08:55:00", fee: 4000, lat: 9.17640000, lng: 77.86940000, seq: 4 }
    ];

    for (const stop of sampleStopsR004) {
      await promiseDb.query(`
        INSERT INTO stage (stageid, stagename, city, routeid, arrivaltime, departureTime, fee, latitude, longitude, sequence_order)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          stagename = VALUES(stagename),
          arrivaltime = VALUES(arrivaltime),
          departureTime = VALUES(departureTime),
          latitude = VALUES(latitude),
          longitude = VALUES(longitude),
          sequence_order = VALUES(sequence_order)
      `, [stop.id, stop.name, stop.city, stop.routeid, stop.arrival, stop.dep, stop.fee, stop.lat, stop.lng, stop.seq]);
    }

    // Route R001 (Bus #1) - Byepass to National Engineering College
    const sampleStopsR001 = [
      { id: "S101", name: "Inam Maniyachi", city: "Kovilpatti", routeid: "R001", arrival: "08:00:00", dep: "08:02:00", fee: 2000, lat: 9.15500000, lng: 77.87800000, seq: 1 },
      { id: "S102", name: "Byepass Junction", city: "Kovilpatti", routeid: "R001", arrival: "08:15:00", dep: "08:17:00", fee: 2500, lat: 9.14800000, lng: 77.88200000, seq: 2 },
      { id: "S103", name: "New Bus Stand", city: "Kovilpatti", routeid: "R001", arrival: "08:30:00", dep: "08:32:00", fee: 3000, lat: 9.16850000, lng: 77.87200000, seq: 3 },
      { id: "S104", name: "National Engineering College", city: "Kovilpatti", routeid: "R001", arrival: "08:50:00", dep: "08:55:00", fee: 4000, lat: 9.17640000, lng: 77.86940000, seq: 4 }
    ];

    for (const stop of sampleStopsR001) {
      await promiseDb.query(`
        INSERT INTO stage (stageid, stagename, city, routeid, arrivaltime, departureTime, fee, latitude, longitude, sequence_order)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          stagename = VALUES(stagename),
          arrivaltime = VALUES(arrivaltime),
          departureTime = VALUES(departureTime),
          latitude = VALUES(latitude),
          longitude = VALUES(longitude),
          sequence_order = VALUES(sequence_order)
      `, [stop.id, stop.name, stop.city, stop.routeid, stop.arrival, stop.dep, stop.fee, stop.lat, stop.lng, stop.seq]);
    }

    console.log("Stop-wise Delay Monitoring database schema & default stages initialized successfully.");
  } catch (err) {
    console.error("Error ensuring Delay Monitoring schema:", err);
    throw err;
  }
};

module.exports = { ensureDelayMonitoringSchema };
