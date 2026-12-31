const express = require('express');
const router = express.Router();

/**
 * Haversine formula to compute great-circle distance between two points in meters
 */
const calculateDistance = (lat1, lon1, lat2, lon2) => {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 999999;
  const R = 6371000; // Radius of Earth in meters
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

/**
 * Delay Classification helper
 * - On Time: 0-2 mins
 * - Minor Delay: 3-5 mins
 * - Delayed: 6-10 mins
 * - Major Delay: > 10 mins
 */
const classifyDelay = (delayMinutes) => {
  const d = Math.max(0, Math.round(delayMinutes));
  if (d <= 2) return 'On Time';
  if (d <= 5) return 'Minor Delay';
  if (d <= 10) return 'Delayed';
  return 'Major Delay';
};

/**
 * Converts HH:MM:SS or Date to total minutes from midnight in Asia/Kolkata timezone
 */
const getMinutesFromMidnight = (timeInput) => {
  if (!timeInput) return 0;
  if (typeof timeInput === 'string' && timeInput.includes(':')) {
    const parts = timeInput.split(':').map(Number);
    return parts[0] * 60 + (parts[1] || 0);
  }
  const d = new Date(timeInput);
  // Using Asia/Kolkata timezone offset (UTC+5:30)
  const utc = d.getTime() + d.getTimezoneOffset() * 60000;
  const istDate = new Date(utc + 330 * 60000);
  return istDate.getHours() * 60 + istDate.getMinutes();
};

/**
 * Formats minutes from midnight to HH:MM:SS
 */
const minutesToTimeString = (totalMinutes) => {
  const normalized = Math.max(0, Math.round(totalMinutes)) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:00`;
};

/**
 * Formats time string to 12-hour AM/PM format
 */
const formatTime12Hr = (timeStr) => {
  if (!timeStr) return 'N/A';
  const parts = String(timeStr).split(':');
  let h = parseInt(parts[0], 10);
  const m = parts[1] || '00';
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${String(h).padStart(2, '0')}:${m} ${ampm}`;
};

/**
 * Engine: Process incoming GPS update, check geofences, calculate delays and notify
 */
const processTripGPS = async (connection, io, tripData, latitude, longitude, speed = 0, accuracy = 10, heading = 0) => {
  const promiseDb = connection.promise();
  const tripId = tripData.trip_id;
  const GEOFENCE_RADIUS = 120; // 120 meters geofence radius

  // 1. Log GPS into history
  await promiseDb.query(`
    INSERT INTO gps_location_history (trip_id, driver_id, vehicle_id, latitude, longitude, accuracy, speed, heading, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
  `, [tripId, tripData.driver_id, tripData.vehicle_id, latitude, longitude, accuracy, speed, heading]);

  // 2. Fetch all stops for this trip
  const [stops] = await promiseDb.query(`
    SELECT * FROM trip_stop_schedules
    WHERE trip_id = ?
    ORDER BY stop_sequence ASC
  `, [tripId]);

  if (!stops || stops.length === 0) {
    // Update bus trip location only
    await promiseDb.query(`
      UPDATE bus_trips
      SET last_latitude = ?, last_longitude = ?, speed = ?, heading = ?, gps_accuracy = ?, last_gps_timestamp = NOW()
      WHERE trip_id = ?
    `, [latitude, longitude, speed, heading, accuracy, tripId]);
    return;
  }

  const nowMinutes = getMinutesFromMidnight(new Date());
  let currentStop = stops.find((s) => s.status === 'arrived') || null;
  let nextPendingStop = stops.find((s) => s.status === 'pending') || null;
  let newlyArrivedStop = null;

  // 3. Check geofence for the pending stops (respecting route sequence)
  for (const stop of stops) {
    if (stop.status === 'pending') {
      const dist = calculateDistance(latitude, longitude, Number(stop.latitude), Number(stop.longitude));

      // Check if bus entered geofence
      if (dist <= GEOFENCE_RADIUS) {
        const scheduledMins = getMinutesFromMidnight(stop.scheduled_arrival);
        const delayMins = Math.max(0, nowMinutes - scheduledMins);
        const delayStatus = classifyDelay(delayMins);

        // Mark stop as arrived
        await promiseDb.query(`
          UPDATE trip_stop_schedules
          SET actual_arrival = NOW(), delay_minutes = ?, delay_status = ?, status = 'arrived'
          WHERE trip_id = ? AND stop_id = ?
        `, [delayMins, delayStatus, tripId, stop.stop_id]);

        // Insert into stop arrival history (ignore if already inserted)
        await promiseDb.query(`
          INSERT IGNORE INTO stop_arrival_history (trip_id, route_id, vehicle_id, stop_id, stop_name, scheduled_arrival, actual_arrival, delay_minutes, arrival_status, detection_method)
          VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, ?, 'GPS Geofence')
        `, [tripId, tripData.route_id, tripData.vehicle_id, stop.stop_id, stop.stop_name, stop.scheduled_arrival, delayMins, delayStatus]);

        newlyArrivedStop = {
          ...stop,
          actual_arrival: new Date(),
          delay_minutes: delayMins,
          delay_status: delayStatus
        };
        currentStop = newlyArrivedStop;
        break; // Process one arrival per update
      }
    }
  }

  // Refresh pending stops list after potential arrival
  const [updatedStops] = await promiseDb.query(`
    SELECT * FROM trip_stop_schedules
    WHERE trip_id = ?
    ORDER BY stop_sequence ASC
  `, [tripId]);

  nextPendingStop = updatedStops.find((s) => s.status === 'pending') || null;

  // 4. Calculate Predicted ETA for all remaining pending stops
  let cumulativeDistance = 0;
  let prevLat = latitude;
  let prevLon = longitude;
  // Dynamic transit speed in m/s: use current speed if moving >= 15 km/h, else assume average city speed 30 km/h (8.33 m/s)
  const effectiveSpeedMps = Number(speed) > 4 ? Number(speed) : 8.33;

  for (const stop of updatedStops) {
    if (stop.status === 'pending') {
      const segDist = calculateDistance(prevLat, prevLon, Number(stop.latitude), Number(stop.longitude));
      cumulativeDistance += segDist;
      prevLat = Number(stop.latitude);
      prevLon = Number(stop.longitude);

      const transitMinutes = Math.round(cumulativeDistance / (effectiveSpeedMps * 60));
      const estimatedMins = nowMinutes + transitMinutes;
      const estimatedTimeStr = minutesToTimeString(estimatedMins);

      const scheduledMins = getMinutesFromMidnight(stop.scheduled_arrival);
      const predictedDelayMins = Math.max(0, estimatedMins - scheduledMins);
      const predictedDelayStatus = classifyDelay(predictedDelayMins);

      await promiseDb.query(`
        UPDATE trip_stop_schedules
        SET estimated_arrival = ?, delay_minutes = ?, delay_status = ?
        WHERE trip_id = ? AND stop_id = ?
      `, [estimatedTimeStr, predictedDelayMins, predictedDelayStatus, tripId, stop.stop_id]);

      stop.estimated_arrival = estimatedTimeStr;
      stop.delay_minutes = predictedDelayMins;
      stop.delay_status = predictedDelayStatus;

      // 5. Check if predicted delay exceeds notification threshold (>= 5 min)
      if (predictedDelayMins >= 5) {
        await notifyDelay(connection, io, {
          tripId,
          routeId: tripData.route_id,
          vehicleId: tripData.vehicle_id,
          driverName: tripData.driver_name,
          stopId: stop.stop_id,
          stopName: stop.stop_name,
          scheduledArrival: stop.scheduled_arrival,
          estimatedArrival: estimatedTimeStr,
          delayMinutes: predictedDelayMins,
          delayStatus: predictedDelayStatus,
          isPredicted: true
        });
      }
    }
  }

  // 6. Handle Newly Arrived Stop Notifications
  if (newlyArrivedStop) {
    // Notify stop arrival to students waiting at this stop
    await notifyStopArrival(connection, io, {
      tripId,
      routeId: tripData.route_id,
      vehicleId: tripData.vehicle_id,
      stopId: newlyArrivedStop.stop_id,
      stopName: newlyArrivedStop.stop_name
    });

    // Notify Admin if actual arrival is delayed
    if (newlyArrivedStop.delay_minutes >= 5) {
      await notifyDelay(connection, io, {
        tripId,
        routeId: tripData.route_id,
        vehicleId: tripData.vehicle_id,
        driverName: tripData.driver_name,
        stopId: newlyArrivedStop.stop_id,
        stopName: newlyArrivedStop.stop_name,
        scheduledArrival: newlyArrivedStop.scheduled_arrival,
        actualArrival: newlyArrivedStop.actual_arrival,
        delayMinutes: newlyArrivedStop.delay_minutes,
        delayStatus: newlyArrivedStop.delay_status,
        isPredicted: false
      });
    }

    // Broadcast Arrival Event
    if (io) {
      // Only admins and this bus's drivers (finding F30).
      io.to('admins').to(`bus:${tripData.vehicle_id}`).emit('busStopArrival', {
        trip_id: tripId,
        vehicle_id: tripData.vehicle_id,
        route_id: tripData.route_id,
        stop_id: newlyArrivedStop.stop_id,
        stop_name: newlyArrivedStop.stop_name,
        actual_arrival: newlyArrivedStop.actual_arrival,
        delay_minutes: newlyArrivedStop.delay_minutes,
        delay_status: newlyArrivedStop.delay_status
      });
    }
  }

  // 7. Update bus_trips record with latest state
  const activeDelay = newlyArrivedStop
    ? newlyArrivedStop.delay_minutes
    : nextPendingStop
    ? nextPendingStop.delay_minutes
    : 0;
  const activeDelayStatus = classifyDelay(activeDelay);

  await promiseDb.query(`
    UPDATE bus_trips
    SET last_latitude = ?,
        last_longitude = ?,
        speed = ?,
        heading = ?,
        gps_accuracy = ?,
        last_gps_timestamp = NOW(),
        current_stop_id = ?,
        current_stop_name = ?,
        next_stop_id = ?,
        next_stop_name = ?,
        current_delay_minutes = ?,
        delay_status = ?
    WHERE trip_id = ?
  `, [
    latitude,
    longitude,
    speed,
    heading,
    accuracy,
    currentStop ? currentStop.stop_id : null,
    currentStop ? currentStop.stop_name : null,
    nextPendingStop ? nextPendingStop.stop_id : null,
    nextPendingStop ? nextPendingStop.stop_name : null,
    activeDelay,
    activeDelayStatus,
    tripId
  ]);

  // 8. Broadcast Live Location & Trip Progress via Socket.IO
  if (io) {
    // Only admins and this bus's drivers (finding F30).
    io.to('admins').to(`bus:${tripData.vehicle_id}`).emit('busTripLocationUpdate', {
      trip_id: tripId,
      vehicle_id: tripData.vehicle_id,
      route_id: tripData.route_id,
      driver_name: tripData.driver_name,
      latitude,
      longitude,
      speed,
      heading,
      current_stop: currentStop ? currentStop.stop_name : 'Departing Origin',
      next_stop: nextPendingStop ? nextPendingStop.stop_name : 'Final Destination Reached',
      scheduled_arrival: nextPendingStop ? nextPendingStop.scheduled_arrival : null,
      estimated_arrival: nextPendingStop ? nextPendingStop.estimated_arrival : null,
      delay_minutes: activeDelay,
      delay_status: activeDelayStatus,
      timestamp: new Date()
    });
  }
};

/**
 * Notification Service: Delay Alerts for Admin & Affected Students
 */
const notifyDelay = async (connection, io, data) => {
  const promiseDb = connection.promise();
  const {
    tripId,
    routeId,
    vehicleId,
    driverName,
    stopId,
    stopName,
    scheduledArrival,
    estimatedArrival,
    delayMinutes,
    delayStatus,
    isPredicted
  } = data;

  const scheduled12 = formatTime12Hr(scheduledArrival);
  const estimated12 = formatTime12Hr(estimatedArrival);

  // 1. Admin Notification (Deduplication within 10 minutes for same trip + stop)
  const [recentAdminAlerts] = await promiseDb.query(`
    SELECT id FROM delay_notifications
    WHERE trip_id = ? AND stop_id = ? AND recipient_type = 'admin'
      AND created_at >= NOW() - INTERVAL 10 MINUTE
    LIMIT 1
  `, [tripId, stopId]);

  if (!recentAdminAlerts || recentAdminAlerts.length === 0) {
    const adminTitle = delayStatus === 'Major Delay' ? '🚨 Major Bus Delay Alert' : '⚠️ Bus Delay Detected';
    const adminMessage = `Bus #${vehicleId} (${driverName || 'Driver'}) on Route ${routeId} is experiencing a ${delayMinutes}-minute delay approaching ${stopName}. Scheduled: ${scheduled12}, Estimated: ${estimated12}.`;

    await promiseDb.query(`
      INSERT INTO delay_notifications (trip_id, route_id, vehicle_id, stop_id, stop_name, recipient_type, recipient_id, title, message, delay_minutes)
      VALUES (?, ?, ?, ?, ?, 'admin', 'ADMIN', ?, ?, ?)
    `, [tripId, routeId, vehicleId, stopId, stopName, adminTitle, adminMessage, delayMinutes]);

    if (io) {
      io.to('admins').emit('adminDelayAlert', {
        trip_id: tripId,
        route_id: routeId,
        vehicle_id: vehicleId,
        stop_name: stopName,
        delay_minutes: delayMinutes,
        delay_status: delayStatus,
        title: adminTitle,
        message: adminMessage,
        created_at: new Date()
      });
    }
  }

  // 2. Student Notifications for passengers allocated to this route & stop
  const [students] = await promiseDb.query(`
    SELECT rollno, name, stage_name, point
    FROM traveller
    WHERE (routeid = ? OR routeid = ?)
      AND (
        LOWER(TRIM(stage_name)) = LOWER(TRIM(?))
        OR LOWER(TRIM(point)) = LOWER(TRIM(?))
        OR LOWER(TRIM(?)) LIKE CONCAT('%', LOWER(TRIM(stage_name)), '%')
      )
  `, [routeId, String(routeId).replace('R', ''), stopName, stopName, stopName]);

  for (const student of students) {
    // Deduplication within 15 minutes per student
    const [recentStudentAlerts] = await promiseDb.query(`
      SELECT id FROM delay_notifications
      WHERE trip_id = ? AND stop_id = ? AND recipient_type = 'student' AND recipient_id = ?
        AND created_at >= NOW() - INTERVAL 15 MINUTE
      LIMIT 1
    `, [tripId, stopId, student.rollno]);

    if (!recentStudentAlerts || recentStudentAlerts.length === 0) {
      const studentTitle = delayStatus === 'Major Delay' ? '🚨 Major Bus Delay' : '⚠️ Bus Delay Alert';
      const studentMessage = `Your assigned Bus #${vehicleId} on Route ${routeId} is running ${delayMinutes} minutes late approaching your boarding stop ${stopName}. Updated ETA: ${estimated12} (Scheduled: ${scheduled12}).`;

      await promiseDb.query(`
        INSERT INTO delay_notifications (trip_id, route_id, vehicle_id, stop_id, stop_name, recipient_type, recipient_id, title, message, delay_minutes)
        VALUES (?, ?, ?, ?, ?, 'student', ?, ?, ?, ?)
      `, [tripId, routeId, vehicleId, stopId, stopName, student.rollno, studentTitle, studentMessage, delayMinutes]);

      if (io) {
        // Only to this student's own room (joined by the server from a student session, if students
        // ever sign in); never to every connected user (finding F30).
        io.to(`student:${student.rollno}`).emit('studentNotification', {
          rollno: student.rollno,
          trip_id: tripId,
          vehicle_id: vehicleId,
          route_id: routeId,
          stop_name: stopName,
          title: studentTitle,
          message: studentMessage,
          delay_minutes: delayMinutes,
          delay_status: delayStatus
        });
      }
    }
  }
};

/**
 * Notification Service: Stop Arrival Alert for Waiting Students
 */
const notifyStopArrival = async (connection, io, data) => {
  const promiseDb = connection.promise();
  const { tripId, routeId, vehicleId, stopId, stopName } = data;

  const [students] = await promiseDb.query(`
    SELECT rollno, name
    FROM traveller
    WHERE (routeid = ? OR routeid = ?)
      AND (
        LOWER(TRIM(stage_name)) = LOWER(TRIM(?))
        OR LOWER(TRIM(point)) = LOWER(TRIM(?))
        OR LOWER(TRIM(?)) LIKE CONCAT('%', LOWER(TRIM(stage_name)), '%')
      )
  `, [routeId, String(routeId).replace('R', ''), stopName, stopName, stopName]);

  for (const student of students) {
    const title = '🚍 Bus Arrived';
    const message = `Your assigned Bus #${vehicleId} has reached ${stopName}. Please proceed to your boarding point.`;

    await promiseDb.query(`
      INSERT INTO delay_notifications (trip_id, route_id, vehicle_id, stop_id, stop_name, recipient_type, recipient_id, title, message, delay_minutes)
      VALUES (?, ?, ?, ?, ?, 'student', ?, ?, ?, 0)
    `, [tripId, routeId, vehicleId, stopId, stopName, student.rollno, title, message]);

    if (io) {
      // Only to this student's own room (joined by the server from a student session, if students
      // ever sign in); never to every connected user (finding F30).
      io.to(`student:${student.rollno}`).emit('studentNotification', {
        rollno: student.rollno,
        trip_id: tripId,
        vehicle_id: vehicleId,
        route_id: routeId,
        stop_name: stopName,
        title,
        message,
        delay_minutes: 0,
        delay_status: 'On Time'
      });
    }
  }
};

/* ==========================================================================
   REST API ENDPOINTS
   ========================================================================== */

/**
 * GET /api/trip/active/:identifier (vehicleId or driver staffcode)
 * Check if an active trip exists for this driver/vehicle
 */
router.get('/api/trip/active/:identifier', async (req, res) => {
  const { identifier } = req.params;
  const connection = req.app.locals.connection;

  try {
    const [trips] = await connection.promise().query(`
      SELECT bt.*, r.routename, r.city, r.totalstages, r.totaldistance
      FROM bus_trips bt
      LEFT JOIN route r ON bt.route_id = r.routeid
      WHERE (bt.vehicle_id = ? OR bt.driver_id = ?) AND bt.status = 'active'
      ORDER BY bt.trip_start_time DESC
      LIMIT 1
    `, [identifier, identifier]);

    if (!trips || trips.length === 0) {
      return res.json({ success: true, active: false, trip: null });
    }

    const trip = trips[0];
    const [stops] = await connection.promise().query(`
      SELECT * FROM trip_stop_schedules
      WHERE trip_id = ?
      ORDER BY stop_sequence ASC
    `, [trip.trip_id]);

    return res.json({
      success: true,
      active: true,
      trip: {
        ...trip,
        stops: stops || []
      }
    });
  } catch (err) {
    console.error('Error fetching active trip:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve active trip details.' });
  }
});

/**
 * POST /api/trip/start
 * Driver starts an assigned bus trip -> populates stop schedule & initializes tracking
 */
router.post('/api/trip/start', async (req, res) => {
  const connection = req.app.locals.connection;
  const io = req.app.locals.io;
  const { vehicle_id, driver_id } = req.body;

  if (!vehicle_id && !driver_id) {
    return res.status(400).json({ success: false, message: 'Vehicle ID or Driver ID is required.' });
  }

  try {
    const promiseDb = connection.promise();

    // 1. Resolve Driver & Assigned Vehicle & Route
    let driverRecord = null;
    let vehicleRecord = null;

    if (driver_id) {
      const [dRows] = await promiseDb.query('SELECT * FROM driver WHERE staffcode = ? LIMIT 1', [driver_id]);
      if (dRows && dRows.length > 0) driverRecord = dRows[0];
    }

    const targetVehicleId = vehicle_id || (driverRecord ? driverRecord.vehicleid : null);
    if (!targetVehicleId) {
      return res.status(400).json({ success: false, message: 'No vehicle assigned to this driver.' });
    }

    const [vRows] = await promiseDb.query('SELECT * FROM vehicle WHERE vehicleid = ? LIMIT 1', [targetVehicleId]);
    if (vRows && vRows.length > 0) vehicleRecord = vRows[0];

    const routeId = vehicleRecord?.routeid || 'R004'; // Default to R004 if routeid not set
    const [rRows] = await promiseDb.query('SELECT * FROM route WHERE routeid = ? LIMIT 1', [routeId]);
    const routeRecord = rRows && rRows.length > 0 ? rRows[0] : { routeid: routeId, routename: 'College Transit Route' };

    // 2. Check if active trip already exists
    const [existingTrips] = await promiseDb.query(`
      SELECT * FROM bus_trips
      WHERE (vehicle_id = ? OR driver_id = ?) AND status = 'active'
      LIMIT 1
    `, [targetVehicleId, driver_id || 'D001']);

    if (existingTrips && existingTrips.length > 0) {
      const activeTrip = existingTrips[0];
      const [stops] = await promiseDb.query('SELECT * FROM trip_stop_schedules WHERE trip_id = ? ORDER BY stop_sequence ASC', [activeTrip.trip_id]);
      return res.json({
        success: true,
        message: 'Active trip is already in progress.',
        trip: { ...activeTrip, stops }
      });
    }

    // 3. Generate Trip ID (TRIP-YYYYMMDD-VEHICLE-TIME)
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const tripId = `TRIP-${dateStr}-B${targetVehicleId}-${Date.now().toString().slice(-4)}`;

    // 4. Fetch ordered stops for this route from stage table
    let [stageRows] = await promiseDb.query(`
      SELECT * FROM stage
      WHERE routeid = ?
      ORDER BY sequence_order ASC, arrivaltime ASC
    `, [routeId]);

    // If stage table has no stops for this route, fallback to default college stops
    if (!stageRows || stageRows.length === 0) {
      stageRows = [
        { stageid: 'S401', stagename: 'Kovilpatti Old Bus Stand', arrivaltime: '08:00:00', latitude: 9.1722, longitude: 77.8680, sequence_order: 1 },
        { stageid: 'S402', stagename: 'Lakshmi Nagar', arrivaltime: '08:15:00', latitude: 9.1620, longitude: 77.8750, sequence_order: 2 },
        { stageid: 'S2', stagename: 'Round daana', arrivaltime: '08:30:00', latitude: 9.1740, longitude: 77.8700, sequence_order: 3 },
        { stageid: 'S404', stagename: 'National Engineering College', arrivaltime: '08:50:00', latitude: 9.1764, longitude: 77.8694, sequence_order: 4 }
      ];
    }

    const firstStop = stageRows[0];
    const initialLat = firstStop.latitude || 9.1722;
    const initialLng = firstStop.longitude || 77.8680;

    // 5. Insert new bus_trips record
    await promiseDb.query(`
      INSERT INTO bus_trips (
        trip_id, driver_id, driver_name, vehicle_id, route_id, route_name,
        trip_start_time, status, last_latitude, last_longitude,
        current_stop_id, current_stop_name, next_stop_id, next_stop_name,
        current_delay_minutes, delay_status
      ) VALUES (?, ?, ?, ?, ?, ?, NOW(), 'active', ?, ?, ?, ?, ?, ?, 0, 'On Time')
    `, [
      tripId,
      driverRecord ? driverRecord.staffcode : driver_id || 'D001',
      driverRecord ? driverRecord.staffname : 'Assigned Driver',
      targetVehicleId,
      routeId,
      routeRecord.routename,
      initialLat,
      initialLng,
      firstStop.stageid,
      firstStop.stagename,
      stageRows[1] ? stageRows[1].stageid : null,
      stageRows[1] ? stageRows[1].stagename : null
    ]);

    // 6. Populate trip_stop_schedules
    let seq = 1;
    for (const stage of stageRows) {
      await promiseDb.query(`
        INSERT INTO trip_stop_schedules (
          trip_id, stop_id, stop_name, stop_sequence,
          latitude, longitude, scheduled_arrival, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
      `, [
        tripId,
        stage.stageid,
        stage.stagename,
        stage.sequence_order || seq,
        stage.latitude || 9.1722,
        stage.longitude || 77.8680,
        stage.arrivaltime || '08:00:00'
      ]);
      seq++;
    }

    // 7. Retrieve created trip with stops
    const [createdTrip] = await promiseDb.query('SELECT * FROM bus_trips WHERE trip_id = ?', [tripId]);
    const [createdStops] = await promiseDb.query('SELECT * FROM trip_stop_schedules WHERE trip_id = ? ORDER BY stop_sequence ASC', [tripId]);

    // Broadcast trip start via socket.io
    if (io) {
      // Only admins and this bus's drivers (finding F30).
      io.to('admins').to(`bus:${targetVehicleId}`).emit('busTripStarted', {
        trip_id: tripId,
        vehicle_id: targetVehicleId,
        route_id: routeId,
        route_name: routeRecord.routename,
        driver_name: driverRecord?.staffname || 'Assigned Driver',
        stops_count: createdStops.length
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Bus trip started successfully. GPS tracking is now active.',
      trip: {
        ...createdTrip[0],
        stops: createdStops
      }
    });
  } catch (err) {
    console.error('Error starting trip:', err);
    return res.status(500).json({ success: false, message: 'Failed to start trip. Database error.' });
  }
});

/**
 * POST /api/trip/end
 * Driver ends active bus trip
 */
router.post('/api/trip/end', async (req, res) => {
  const connection = req.app.locals.connection;
  const io = req.app.locals.io;
  const { trip_id } = req.body;

  if (!trip_id) {
    return res.status(400).json({ success: false, message: 'Trip ID is required.' });
  }

  try {
    const promiseDb = connection.promise();
    const [trips] = await promiseDb.query('SELECT * FROM bus_trips WHERE trip_id = ? AND status = "active"', [trip_id]);

    if (!trips || trips.length === 0) {
      return res.status(404).json({ success: false, message: 'No active trip found with this ID.' });
    }

    const trip = trips[0];
    await promiseDb.query(`
      UPDATE bus_trips
      SET status = 'completed', trip_end_time = NOW()
      WHERE trip_id = ?
    `, [trip_id]);

    // Broadcast trip completion
    if (io) {
      // Only admins and this bus's drivers (finding F30).
      io.to('admins').to(`bus:${trip.vehicle_id}`).emit('busTripCompleted', {
        trip_id,
        vehicle_id: trip.vehicle_id,
        route_id: trip.route_id,
        completed_at: new Date()
      });
    }

    return res.json({
      success: true,
      message: `Trip ${trip_id} completed successfully. Tracking ended.`
    });
  } catch (err) {
    console.error('Error ending trip:', err);
    return res.status(500).json({ success: false, message: 'Failed to complete trip.' });
  }
});

/**
 * POST /api/trip/gps-update
 * Ingest live GPS coordinates from mobile/web driver app
 */
router.post('/api/trip/gps-update', async (req, res) => {
  const connection = req.app.locals.connection;
  const io = req.app.locals.io;
  const { trip_id, vehicle_id, latitude, longitude, speed = 0, accuracy = 10, heading = 0 } = req.body;

  if (!latitude || !longitude) {
    return res.status(400).json({ success: false, message: 'Latitude and Longitude are required.' });
  }

  try {
    const promiseDb = connection.promise();
    let trip = null;

    if (trip_id) {
      const [rows] = await promiseDb.query('SELECT * FROM bus_trips WHERE trip_id = ? AND status = "active"', [trip_id]);
      if (rows && rows.length > 0) trip = rows[0];
    } else if (vehicle_id) {
      const [rows] = await promiseDb.query('SELECT * FROM bus_trips WHERE vehicle_id = ? AND status = "active" ORDER BY trip_start_time DESC LIMIT 1', [vehicle_id]);
      if (rows && rows.length > 0) trip = rows[0];
    }

    if (!trip) {
      // If no active trip, just update bus_location table for fallback tracking
      await promiseDb.query(`
        INSERT INTO bus_location (vehicleid, latitude, longitude, speed)
        VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE latitude = VALUES(latitude), longitude = VALUES(longitude), speed = VALUES(speed), timestamp = CURRENT_TIMESTAMP
      `, [vehicle_id || '1', latitude, longitude, speed]);

      return res.json({
        success: true,
        message: 'Location saved to bus_location (No active trip session).'
      });
    }

    // Process GPS through Geofencing & Delay Engine
    await processTripGPS(connection, io, trip, Number(latitude), Number(longitude), Number(speed), Number(accuracy), Number(heading));

    return res.json({
      success: true,
      message: 'GPS coordinates processed through stop-wise delay engine.',
      trip_id: trip.trip_id
    });
  } catch (err) {
    console.error('Error processing GPS update:', err);
    return res.status(500).json({ success: false, message: 'Internal server error processing GPS.' });
  }
});

/**
 * GET /api/delay-monitoring/dashboard
 * Live Monitoring Table & 5 Stat Cards for Transport Admin
 */
router.get('/api/delay-monitoring/dashboard', async (req, res) => {
  const connection = req.app.locals.connection;
  const { route_id, status, search } = req.query;

  try {
    const promiseDb = connection.promise();

    // 1. Fetch active trips
    let query = `
      SELECT bt.*, r.city, v.registrationno, v.vehicletype
      FROM bus_trips bt
      LEFT JOIN route r ON bt.route_id = r.routeid
      LEFT JOIN vehicle v ON bt.vehicle_id = v.vehicleid
      WHERE bt.status = 'active'
    `;
    const params = [];

    if (route_id && route_id !== 'all' && route_id !== 'All') {
      query += ' AND bt.route_id = ?';
      params.push(route_id);
    }

    if (status && status !== 'all' && status !== 'All') {
      query += ' AND LOWER(bt.delay_status) = LOWER(?)';
      params.push(status);
    }

    if (search && search.trim()) {
      const term = `%${search.trim().toLowerCase()}%`;
      query += ' AND (LOWER(bt.vehicle_id) LIKE ? OR LOWER(bt.driver_name) LIKE ? OR LOWER(bt.route_id) LIKE ? OR LOWER(bt.route_name) LIKE ?)';
      params.push(term, term, term, term);
    }

    query += ' ORDER BY bt.current_delay_minutes DESC, bt.trip_start_time DESC';

    const [activeBuses] = await promiseDb.query(query, params);

    // 2. Fetch full stop schedules for active trips
    const tripIds = (activeBuses || []).map((b) => b.trip_id);
    let allStopSchedules = [];
    if (tripIds.length > 0) {
      const [schedules] = await promiseDb.query(`
        SELECT * FROM trip_stop_schedules
        WHERE trip_id IN (?)
        ORDER BY stop_sequence ASC
      `, [tripIds]);
      allStopSchedules = schedules || [];
    }

    // Attach stops to each active bus
    const busesWithStops = (activeBuses || []).map((bus) => {
      const busStops = allStopSchedules.filter((s) => s.trip_id === bus.trip_id);
      return {
        ...bus,
        stops: busStops
      };
    });

    // 3. Compute 5 Live Summary Stat Cards
    const totalActive = busesWithStops.length;
    let onTimeCount = 0;
    let delayedCount = 0;
    let majorDelayCount = 0;
    let totalDelaySum = 0;

    busesWithStops.forEach((b) => {
      const delay = Number(b.current_delay_minutes) || 0;
      totalDelaySum += delay;
      if (b.delay_status === 'On Time') onTimeCount++;
      else if (b.delay_status === 'Major Delay') {
        majorDelayCount++;
        delayedCount++;
      } else {
        delayedCount++;
      }
    });

    const averageDelay = totalActive > 0 ? (totalDelaySum / totalActive).toFixed(1) : 0;

    // 4. Distinct routes for dropdown filters
    const [routes] = await promiseDb.query('SELECT routeid, routename, city FROM route ORDER BY routeid ASC');

    return res.json({
      success: true,
      stats: {
        total_active_buses: totalActive,
        buses_on_time: onTimeCount,
        buses_delayed: delayedCount,
        buses_major_delay: majorDelayCount,
        average_delay_minutes: Number(averageDelay)
      },
      buses: busesWithStops,
      routes: routes || []
    });
  } catch (err) {
    console.error('Error fetching delay monitoring dashboard data:', err);
    return res.status(500).json({ success: false, message: 'Failed to load monitoring dashboard.' });
  }
});

/**
 * GET /api/delay-monitoring/trip/:tripId
 * Detailed Stop-wise View with Map Polyline & GPS Breadcrumbs
 */
router.get('/api/delay-monitoring/trip/:tripId', async (req, res) => {
  const { tripId } = req.params;
  const connection = req.app.locals.connection;

  try {
    const promiseDb = connection.promise();

    const [trips] = await promiseDb.query(`
      SELECT bt.*, r.routename, r.city, r.totalstages, r.totaldistance,
             v.registrationno, v.vehicletype
      FROM bus_trips bt
      LEFT JOIN route r ON bt.route_id = r.routeid
      LEFT JOIN vehicle v ON bt.vehicle_id = v.vehicleid
      WHERE bt.trip_id = ?
      LIMIT 1
    `, [tripId]);

    if (!trips || trips.length === 0) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    const trip = trips[0];

    // Ordered stops with scheduled vs actual vs estimated
    const [stops] = await promiseDb.query(`
      SELECT * FROM trip_stop_schedules
      WHERE trip_id = ?
      ORDER BY stop_sequence ASC
    `, [tripId]);

    // Recent GPS trail (last 50 points)
    const [gpsTrail] = await promiseDb.query(`
      SELECT latitude, longitude, speed, recorded_at
      FROM gps_location_history
      WHERE trip_id = ?
      ORDER BY recorded_at ASC
      LIMIT 100
    `, [tripId]);

    // Confirmed arrival history
    const [arrivalHistory] = await promiseDb.query(`
      SELECT * FROM stop_arrival_history
      WHERE trip_id = ?
      ORDER BY actual_arrival ASC
    `, [tripId]);

    return res.json({
      success: true,
      trip: {
        ...trip,
        stops: stops || [],
        gps_trail: gpsTrail || [],
        arrival_history: arrivalHistory || []
      }
    });
  } catch (err) {
    console.error('Error fetching trip details:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve trip details.' });
  }
});

/**
 * GET /api/delay-monitoring/reports
 * Historical Delay Analytics & Reports (Daily, Weekly, Monthly)
 */
router.get('/api/delay-monitoring/reports', async (req, res) => {
  const connection = req.app.locals.connection;
  const { range = 'weekly', route_id } = req.query;

  try {
    const promiseDb = connection.promise();
    let daysInterval = 7;
    if (range === 'daily') daysInterval = 1;
    else if (range === 'monthly') daysInterval = 30;

    let routeFilter = '';
    const params = [daysInterval];
    if (route_id && route_id !== 'all') {
      routeFilter = ' AND sah.route_id = ?';
      params.push(route_id);
    }

    // 1. Stop-wise average delay & total delays
    const [stopStats] = await promiseDb.query(`
      SELECT sah.stop_id, sah.stop_name, sah.route_id,
             COUNT(*) as total_arrivals,
             SUM(CASE WHEN sah.delay_minutes > 2 THEN 1 ELSE 0 END) as delayed_arrivals,
             ROUND(AVG(sah.delay_minutes), 1) as avg_delay_minutes,
             MAX(sah.delay_minutes) as max_delay_minutes
      FROM stop_arrival_history sah
      WHERE sah.created_at >= NOW() - INTERVAL ? DAY ${routeFilter}
      GROUP BY sah.stop_id, sah.stop_name, sah.route_id
      ORDER BY avg_delay_minutes DESC
    `, params);

    // 2. Route-wise summary
    const [routeStats] = await promiseDb.query(`
      SELECT sah.route_id,
             COUNT(*) as total_arrivals,
             ROUND(AVG(sah.delay_minutes), 1) as avg_route_delay,
             ROUND((SUM(CASE WHEN sah.delay_minutes <= 2 THEN 1 ELSE 0 END) / COUNT(*)) * 100, 1) as on_time_percentage
      FROM stop_arrival_history sah
      WHERE sah.created_at >= NOW() - INTERVAL ? DAY ${routeFilter}
      GROUP BY sah.route_id
      ORDER BY avg_route_delay DESC
    `, params);

    // 3. Most frequently delayed stops
    const frequentDelayedStops = (stopStats || []).filter((s) => s.delayed_arrivals > 0).slice(0, 5);

    return res.json({
      success: true,
      range,
      stop_stats: stopStats || [],
      route_stats: routeStats || [],
      frequently_delayed_stops: frequentDelayedStops
    });
  } catch (err) {
    console.error('Error fetching delay reports:', err);
    return res.status(500).json({ success: false, message: 'Failed to generate delay analytics.' });
  }
});

/**
 * GET /api/delay-monitoring/notifications
 * Get recent notifications (for Admin dashboard or Student app)
 */
router.get('/api/delay-monitoring/notifications', async (req, res) => {
  const connection = req.app.locals.connection;
  const { recipient_type = 'admin', recipient_id } = req.query;

  try {
    const promiseDb = connection.promise();
    let query = 'SELECT * FROM delay_notifications WHERE recipient_type = ?';
    const params = [recipient_type];

    if (recipient_id) {
      query += ' AND (recipient_id = ? OR recipient_id = "ADMIN")';
      params.push(recipient_id);
    }

    query += ' ORDER BY created_at DESC LIMIT 50';

    const [notifications] = await promiseDb.query(query, params);
    return res.json({ success: true, notifications: notifications || [] });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve notifications.' });
  }
});

/**
 * PUT /api/delay-monitoring/notification/:id/read
 */
router.put('/api/delay-monitoring/notification/:id/read', async (req, res) => {
  const { id } = req.params;
  const connection = req.app.locals.connection;

  try {
    await connection.promise().query('UPDATE delay_notifications SET is_read = 1 WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    console.error('Error marking notification as read:', err);
    return res.status(500).json({ success: false });
  }
});

/**
 * POST /api/delay-monitoring/simulate-step
 * Testing & Verification: Advance bus to next stop or custom coordinates with specified delay
 */
router.post('/api/delay-monitoring/simulate-step', async (req, res) => {
  // Development only (owner decision Q7, finding F29): refused unless the server setting
  // ENABLE_TRIP_SIMULATOR=true is on. Never turn it on in a deployed system.
  if (process.env.ENABLE_TRIP_SIMULATOR !== 'true') {
    return res.status(404).json({ success: false, message: 'The trip simulator is turned off on this server.' });
  }
  const connection = req.app.locals.connection;
  const io = req.app.locals.io;
  const { trip_id, stop_index, add_delay_minutes = 0, latitude, longitude, speed = 35 } = req.body;

  if (!trip_id) {
    return res.status(400).json({ success: false, message: 'Trip ID is required for simulation.' });
  }

  try {
    const promiseDb = connection.promise();
    const [trips] = await promiseDb.query('SELECT * FROM bus_trips WHERE trip_id = ?', [trip_id]);
    if (!trips || trips.length === 0) {
      return res.status(404).json({ success: false, message: 'Trip not found.' });
    }

    const trip = trips[0];
    const [stops] = await promiseDb.query('SELECT * FROM trip_stop_schedules WHERE trip_id = ? ORDER BY stop_sequence ASC', [trip_id]);

    let targetLat = latitude;
    let targetLng = longitude;

    if (!targetLat || !targetLng) {
      const idx = stop_index !== undefined ? Number(stop_index) : stops.findIndex((s) => s.status === 'pending');
      const targetStop = stops[idx >= 0 && idx < stops.length ? idx : 0];
      if (targetStop) {
        targetLat = Number(targetStop.latitude);
        targetLng = Number(targetStop.longitude);
      } else {
        targetLat = 9.1722;
        targetLng = 77.8680;
      }
    }

    // Process through delay engine
    await processTripGPS(connection, io, trip, targetLat, targetLng, speed, 5, 45);

    // If manual delay offset was requested, update current delay
    if (add_delay_minutes > 0) {
      const simulatedStatus = classifyDelay(add_delay_minutes);
      await promiseDb.query(`
        UPDATE bus_trips
        SET current_delay_minutes = ?, delay_status = ?
        WHERE trip_id = ?
      `, [add_delay_minutes, simulatedStatus, trip_id]);
    }

    const [updatedTrip] = await promiseDb.query('SELECT * FROM bus_trips WHERE trip_id = ?', [trip_id]);
    const [updatedStops] = await promiseDb.query('SELECT * FROM trip_stop_schedules WHERE trip_id = ? ORDER BY stop_sequence ASC', [trip_id]);

    return res.json({
      success: true,
      message: 'Simulated GPS step executed successfully.',
      trip: {
        ...updatedTrip[0],
        stops: updatedStops
      }
    });
  } catch (err) {
    console.error('Error executing simulation step:', err);
    return res.status(500).json({ success: false, message: 'Simulation error.' });
  }
});

module.exports = router;
