import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  FaBus,
  FaMapMarkerAlt,
  FaArrowLeft,
  FaPlay,
  FaStop,
  FaCheckCircle,
  FaClock,
  FaExclamationTriangle,
  FaSatelliteDish,
  FaCompass,
  FaTachometerAlt,
  FaRoute,
  FaFlask
} from 'react-icons/fa';
import { API_URL, SOCKET_URL } from '../config';
import { connectSocket } from '../auth';
import '../styles/DriverApp.css';

// The GPS simulator is for development only (owner decision Q7). The server refuses it unless
// ENABLE_TRIP_SIMULATOR=true; the button shows only when REACT_APP_ENABLE_TRIP_SIMULATOR=true.
const SIMULATOR_ENABLED = process.env.REACT_APP_ENABLE_TRIP_SIMULATOR === 'true';

const DriverApp = () => {
  const navigate = useNavigate();

  // Authentication & Driver Assignment
  const vehicleId = localStorage.getItem('vehicleId') || '1';
  const staffcode = localStorage.getItem('staffcode') || 'D001';

  // Trip State
  const [activeTrip, setActiveTrip] = useState(null);
  const [loadingTrip, setLoadingTrip] = useState(true);
  const [tripStops, setTripStops] = useState([]);
  const [isStartingTrip, setIsStartingTrip] = useState(false);
  const [isEndingTrip, setIsEndingTrip] = useState(false);

  // Live GPS Tracking State
  const [gpsActive, setGpsActive] = useState(false);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [speed, setSpeed] = useState(0);
  const [heading, setHeading] = useState(0);
  const [accuracy, setAccuracy] = useState(0);
  const [lastGpsTime, setLastGpsTime] = useState(null);
  const [gpsError, setGpsError] = useState('');

  // Simulation Controls for Testing
  const [showSimPanel, setShowSimPanel] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [simDelayMinutes, setSimDelayMinutes] = useState(0);

  // References
  const socketRef = useRef(null);
  const watchIdRef = useRef(null);
  const periodicTimerRef = useRef(null);
  const simTimerRef = useRef(null);

  // Haversine distance in meters
  const getDistanceMeters = (lat1, lon1, lat2, lon2) => {
    if (!lat1 || !lon1 || !lat2 || !lon2) return null;
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  // 1. Fetch Active Trip Details
  const fetchActiveTrip = useCallback(async () => {
    try {
      setLoadingTrip(true);
      const res = await axios.get(`${API_URL}/api/trip/active/${vehicleId}`);
      if (res.data?.success && res.data.active && res.data.trip) {
        setActiveTrip(res.data.trip);
        setTripStops(res.data.trip.stops || []);
        if (res.data.trip.last_latitude && res.data.trip.last_longitude) {
          setCurrentCoords({
            latitude: Number(res.data.trip.last_latitude),
            longitude: Number(res.data.trip.last_longitude)
          });
        }
      } else {
        setActiveTrip(null);
        setTripStops([]);
      }
    } catch (err) {
      console.warn('Error fetching active trip:', err);
    } finally {
      setLoadingTrip(false);
    }
  }, [vehicleId]);

  // 2. Transmit GPS update to backend
  const transmitGPSUpdate = useCallback(async (lat, lng, spd = 0, acc = 10, hdg = 0) => {
    if (!lat || !lng) return;

    try {
      const payload = {
        trip_id: activeTrip ? activeTrip.trip_id : null,
        vehicle_id: vehicleId,
        latitude: lat,
        longitude: lng,
        speed: spd,
        accuracy: acc,
        heading: hdg
      };

      await axios.post(`${API_URL}/api/trip/gps-update`, payload);
      setLastGpsTime(new Date());

      // If active trip is running, reload active trip state periodically to update stop badges
      if (activeTrip?.trip_id) {
        const statusRes = await axios.get(`${API_URL}/api/delay-monitoring/trip/${activeTrip.trip_id}`);
        if (statusRes.data?.success && statusRes.data.trip) {
          setActiveTrip((prev) => ({
            ...prev,
            ...statusRes.data.trip
          }));
          setTripStops(statusRes.data.trip.stops || []);
        }
      }
    } catch (err) {
      console.error('Error sending GPS update:', err);
    }
  }, [activeTrip, vehicleId]);

  // 3. Start Geolocation Tracking
  const startTracking = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported by your browser.');
      return;
    }

    setGpsError('');

    // Initial position
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, speed: spd, heading: hdg, accuracy: acc } = position.coords;
        setCurrentCoords({ latitude, longitude });
        setSpeed(spd ? Math.round(spd * 3.6) : 0);
        setHeading(hdg || 0);
        setAccuracy(acc || 10);
        setGpsActive(true);
        transmitGPSUpdate(latitude, longitude, spd || 0, acc || 10, hdg || 0);
      },
      (err) => {
        console.warn('Initial GPS error:', err);
        setGpsError('GPS access denied or unavailable. Please enable device location.');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
    );

    // Continuous watchPosition
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, speed: spd, heading: hdg, accuracy: acc } = position.coords;
        setCurrentCoords({ latitude, longitude });
        setSpeed(spd ? Math.round(spd * 3.6) : 0);
        setHeading(hdg || 0);
        setAccuracy(acc || 10);
        setGpsActive(true);
        setGpsError('');
        transmitGPSUpdate(latitude, longitude, spd || 0, acc || 10, hdg || 0);
      },
      (err) => {
        console.warn('watchPosition error:', err);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('Location permission denied. Please allow GPS access in settings.');
        } else {
          setGpsError('Location signal weak or unavailable.');
        }
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }
    );

    watchIdRef.current = watchId;

    // Periodic 15-second heartbeat
    if (periodicTimerRef.current) clearInterval(periodicTimerRef.current);
    periodicTimerRef.current = setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude, speed: spd, accuracy: acc, heading: hdg } = pos.coords;
          transmitGPSUpdate(latitude, longitude, spd || 0, acc || 10, hdg || 0);
        },
        () => {},
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
      );
    }, 15000);
  }, [transmitGPSUpdate]);

  // 4. Stop Geolocation Tracking
  const stopTracking = useCallback(() => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (periodicTimerRef.current) {
      clearInterval(periodicTimerRef.current);
      periodicTimerRef.current = null;
    }
    setGpsActive(false);
  }, []);

  // 5. Initialize & Socket.IO Listener
  useEffect(() => {
    fetchActiveTrip();

    const socketUrl = SOCKET_URL || 'http://localhost:5000';
    const socket = connectSocket(socketUrl);
    socketRef.current = socket;

    socket.on('busStopArrival', (data) => {
      if (activeTrip && data.trip_id === activeTrip.trip_id) {
        fetchActiveTrip();
      }
    });

    return () => {
      stopTracking();
      if (socket) socket.disconnect();
      if (simTimerRef.current) clearInterval(simTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Automatically track if active trip exists
  useEffect(() => {
    if (activeTrip && activeTrip.status === 'active' && !gpsActive && !simRunning) {
      startTracking();
    } else if (!activeTrip && gpsActive) {
      stopTracking();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrip]);

  // 6. Start Trip Action
  const handleStartTrip = async () => {
    try {
      setIsStartingTrip(true);
      setGpsError('');

      const res = await axios.post(`${API_URL}/api/trip/start`, {
        vehicle_id: vehicleId,
        driver_id: staffcode
      });

      if (res.data?.success && res.data.trip) {
        setActiveTrip(res.data.trip);
        setTripStops(res.data.trip.stops || []);
        startTracking();
      }
    } catch (err) {
      console.error('Error starting trip:', err);
      setGpsError(err.response?.data?.message || 'Failed to start trip. Please try again.');
    } finally {
      setIsStartingTrip(false);
    }
  };

  // 7. End Trip Action
  const handleEndTrip = async () => {
    if (!window.confirm('Are you sure you want to complete this bus trip? Automatic GPS tracking will stop.')) {
      return;
    }

    try {
      setIsEndingTrip(true);
      if (simTimerRef.current) clearInterval(simTimerRef.current);
      setSimRunning(false);

      if (activeTrip?.trip_id) {
        await axios.post(`${API_URL}/api/trip/end`, { trip_id: activeTrip.trip_id });
      }

      stopTracking();
      setActiveTrip(null);
      setTripStops([]);
    } catch (err) {
      console.error('Error ending trip:', err);
      alert('Failed to end trip.');
    } finally {
      setIsEndingTrip(false);
    }
  };

  // 8. Simulation Step Handler (Advances to next stop for immediate verification)
  const handleSimulateStep = async (stopIndex = null) => {
    if (!activeTrip) return;

    try {
      const res = await axios.post(`${API_URL}/api/delay-monitoring/simulate-step`, {
        trip_id: activeTrip.trip_id,
        stop_index: stopIndex,
        add_delay_minutes: simDelayMinutes,
        speed: 35
      });

      if (res.data?.success && res.data.trip) {
        setActiveTrip(res.data.trip);
        setTripStops(res.data.trip.stops || []);
        if (res.data.trip.last_latitude && res.data.trip.last_longitude) {
          setCurrentCoords({
            latitude: Number(res.data.trip.last_latitude),
            longitude: Number(res.data.trip.last_longitude)
          });
        }
      }
    } catch (err) {
      console.error('Simulation step error:', err);
    }
  };

  // Auto-run simulation sequence
  const toggleAutoSimulation = () => {
    if (simRunning) {
      clearInterval(simTimerRef.current);
      setSimRunning(false);
    } else {
      if (!activeTrip) {
        alert('Please start a trip first before running the simulation.');
        return;
      }
      setSimRunning(true);
      stopTracking(); // Stop real hardware GPS to avoid conflicting updates

      let currentStep = 0;
      simTimerRef.current = setInterval(async () => {
        if (currentStep >= tripStops.length) {
          clearInterval(simTimerRef.current);
          setSimRunning(false);
          alert('Simulation completed: Bus reached all scheduled route stops!');
          return;
        }
        await handleSimulateStep(currentStep);
        currentStep++;
      }, 4000);
    }
  };

  // Next Pending Stop Computation
  const nextStop = useMemo(() => {
    return tripStops.find((s) => s.status === 'pending') || null;
  }, [tripStops]);

  // Distance to Next Stop
  const distanceToNextStop = useMemo(() => {
    if (!currentCoords || !nextStop) return null;
    return getDistanceMeters(
      currentCoords.latitude,
      currentCoords.longitude,
      Number(nextStop.latitude),
      Number(nextStop.longitude)
    );
  }, [currentCoords, nextStop]);

  // Format 12-hour AM/PM
  const format12 = (timeStr) => {
    if (!timeStr) return '--:--';
    const parts = String(timeStr).split(':');
    let h = parseInt(parts[0], 10);
    const m = parts[1] || '00';
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${String(h).padStart(2, '0')}:${m} ${ampm}`;
  };

  return (
    <div className="driver-app-container">
      {/* Top Workspace Header */}
      <div className="driver-dashboard-content-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button
            className="back-btn"
            onClick={() => navigate('/driver-dashboard')}
            title="Back to Dashboard"
            aria-label="Back to Dashboard"
          >
            <FaArrowLeft />
          </button>
          <div>
            <p className="driver-dashboard-content-eyebrow">Driver Workspace</p>
            <h2>Automatic GPS Tracking & Trip Lifecycle</h2>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {activeTrip ? (
            <div className="driver-live-trip-pill active">
              <span className="live-pulse-dot"></span>
              <span>Trip In Progress • Bus #{vehicleId}</span>
            </div>
          ) : (
            <div className="driver-live-trip-pill standby">
              <span>Standby • Ready to Start</span>
            </div>
          )}

          {SIMULATOR_ENABLED && (
            <button
              type="button"
              className="btn-toggle-sim"
              onClick={() => setShowSimPanel(!showSimPanel)}
              title="Toggle GPS Simulation Suite"
            >
              <FaFlask />
              <span>{showSimPanel ? 'Hide Sim' : 'Simulate GPS'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Simulation Control Panel */}
      {SIMULATOR_ENABLED && showSimPanel && (
        <div className="driver-sim-panel">
          <div className="sim-panel-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FaFlask className="text-blue" />
              <strong>Automated GPS & Delay Simulation Suite</strong>
            </div>
            <span className="sim-badge">Test & Demo Engine</span>
          </div>
          <p className="sim-desc">
            Advance the bus to scheduled stops with custom delay offsets to test GPS geofencing, arrival detection,
            and automated student/admin notifications without physically driving.
          </p>
          <div className="sim-controls-row">
            <div className="sim-delay-selector">
              <label htmlFor="sim-delay-input">Simulated Delay:</label>
              <select
                id="sim-delay-input"
                value={simDelayMinutes}
                onChange={(e) => setSimDelayMinutes(Number(e.target.value))}
                className="sim-select"
              >
                <option value="0">0 min (On Time)</option>
                <option value="4">4 min (Minor Delay)</option>
                <option value="8">8 min (Delayed - 8m)</option>
                <option value="15">15 min (Major Delay - 15m)</option>
              </select>
            </div>

            <button
              type="button"
              className="btn-sim-action"
              onClick={() => handleSimulateStep()}
              disabled={!activeTrip || simRunning}
            >
              Advance to Next Stop
            </button>

            <button
              type="button"
              className={`btn-sim-auto ${simRunning ? 'running' : ''}`}
              onClick={toggleAutoSimulation}
              disabled={!activeTrip}
            >
              {simRunning ? 'Stop Auto-Run' : '▶ Auto-Drive Full Route'}
            </button>
          </div>
        </div>
      )}

      {/* Error / Warning Alert */}
      {gpsError && (
        <div className="driver-tracking-alert" role="alert">
          <FaExclamationTriangle />
          <span>{gpsError}</span>
        </div>
      )}

      {/* Main Grid: Left Status & Right Stop Timeline */}
      <div className="driver-tracking-grid">
        {/* Left Column: Trip Overview & Live GPS */}
        <div className="tracking-left-col">
          {/* Trip Overview Card */}
          <div className="tracking-card">
            <div className="tracking-card-header">
              <FaBus className="card-header-icon" />
              <h3>Trip & Assignment Summary</h3>
            </div>

            <div className="tracking-meta-grid">
              <div className="meta-box">
                <span className="meta-lbl">Assigned Vehicle</span>
                <strong className="meta-val">Bus #{vehicleId}</strong>
              </div>
              <div className="meta-box">
                <span className="meta-lbl">Driver ID</span>
                <strong className="meta-val">{staffcode}</strong>
              </div>
              <div className="meta-box">
                <span className="meta-lbl">Assigned Route</span>
                <strong className="meta-val">{activeTrip?.route_id || 'Route R004'}</strong>
              </div>
              <div className="meta-box">
                <span className="meta-lbl">Trip Status</span>
                <strong className={`meta-val ${activeTrip ? 'text-green' : 'text-slate'}`}>
                  {activeTrip ? 'Active Trip' : 'Not Started'}
                </strong>
              </div>
            </div>

            {/* Trip Action Button */}
            <div className="tracking-actions-wrap">
              {!activeTrip ? (
                <button
                  type="button"
                  className="btn-start-trip"
                  onClick={handleStartTrip}
                  disabled={isStartingTrip || loadingTrip}
                >
                  <FaPlay />
                  <span>{isStartingTrip ? 'Starting Trip...' : 'Start Scheduled Trip'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-end-trip"
                  onClick={handleEndTrip}
                  disabled={isEndingTrip}
                >
                  <FaStop />
                  <span>{isEndingTrip ? 'Completing Trip...' : 'End & Complete Trip'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Live GPS Telemetry Card */}
          <div className="tracking-card">
            <div className="tracking-card-header">
              <FaSatelliteDish className="card-header-icon" />
              <h3>GPS Telemetry & Geofence</h3>
              <span className={`gps-indicator-pill ${gpsActive || simRunning ? 'active' : 'inactive'}`}>
                {gpsActive || simRunning ? 'GPS Active' : 'GPS Idle'}
              </span>
            </div>

            <div className="telemetry-grid">
              <div className="telemetry-item">
                <span className="telemetry-label">
                  <FaMapMarkerAlt /> Latitude
                </span>
                <span className="telemetry-value">
                  {currentCoords ? currentCoords.latitude.toFixed(6) : '9.172200'}
                </span>
              </div>
              <div className="telemetry-item">
                <span className="telemetry-label">
                  <FaMapMarkerAlt /> Longitude
                </span>
                <span className="telemetry-value">
                  {currentCoords ? currentCoords.longitude.toFixed(6) : '77.868000'}
                </span>
              </div>
              <div className="telemetry-item">
                <span className="telemetry-label">
                  <FaTachometerAlt /> Speed
                </span>
                <span className="telemetry-value">{speed} km/h</span>
              </div>
              <div className="telemetry-item">
                <span className="telemetry-label">
                  <FaCompass /> Heading & Acc.
                </span>
                <span className="telemetry-value">{heading}° (±{accuracy}m)</span>
              </div>
            </div>
            {lastGpsTime && (
              <div style={{ fontSize: '0.72rem', color: '#64748b', textAlign: 'right', marginTop: '-6px' }}>
                Last synced: {lastGpsTime.toLocaleTimeString()}
              </div>
            )}

            {/* Geofence Proximity Status */}
            {nextStop && (
              <div className={`geofence-status-banner ${distanceToNextStop !== null && distanceToNextStop <= 120 ? 'inside' : 'approaching'}`}>
                <div className="geofence-icon">
                  <FaRoute />
                </div>
                <div className="geofence-text">
                  <strong>
                    {distanceToNextStop !== null && distanceToNextStop <= 120
                      ? 'Within 120m Geofence • Arrival Confirmed!'
                      : 'Approaching Next Stop'}
                  </strong>
                  <span>
                    Distance to {nextStop.stop_name}:{' '}
                    <strong>{distanceToNextStop !== null ? `${distanceToNextStop} meters` : 'Calculating...'}</strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Ordered Stop-wise Schedule & Delay Timeline */}
        <div className="tracking-right-col">
          <div className="tracking-card timeline-card">
            <div className="tracking-card-header">
              <FaClock className="card-header-icon" />
              <div>
                <h3 style={{ margin: 0 }}>Stop-wise Delay Timeline</h3>
                <p className="card-subtext" style={{ margin: 0 }}>
                  Automatic GPS geofence arrival detection & scheduled vs actual delay breakdown
                </p>
              </div>
            </div>

            {tripStops.length === 0 ? (
              <div className="timeline-empty-state">
                <FaBus size={32} className="empty-icon" />
                <h4>No active trip schedule</h4>
                <p>Click "Start Scheduled Trip" above to load ordered route stops and begin automatic GPS monitoring.</p>
              </div>
            ) : (
              <div className="stop-stepper-list">
                {tripStops.map((stop, idx) => {
                  const isArrived = stop.status === 'arrived';
                  const isNext = stop.status === 'pending' && nextStop && nextStop.stop_id === stop.stop_id;
                  const delayVal = Number(stop.delay_minutes) || 0;

                  return (
                    <div
                      key={stop.stop_id || idx}
                      className={`stepper-item ${isArrived ? 'arrived' : isNext ? 'next' : 'upcoming'}`}
                    >
                      {/* Step Marker */}
                      <div className="stepper-marker-col">
                        <div className="marker-circle">
                          {isArrived ? <FaCheckCircle /> : <span>{stop.stop_sequence || idx + 1}</span>}
                        </div>
                        {idx < tripStops.length - 1 && <div className="marker-line"></div>}
                      </div>

                      {/* Step Details */}
                      <div className="stepper-content">
                        <div className="stop-header-row">
                          <span className="stop-title">
                            {stop.stop_name}
                            {isNext && <span className="next-badge">Next Stop</span>}
                          </span>
                          <span className={`delay-badge ${stop.delay_status ? stop.delay_status.toLowerCase().replace(' ', '-') : 'on-time'}`}>
                            {delayVal > 0 ? `+${delayVal} min delay` : 'On Time'}
                          </span>
                        </div>

                        <div className="stop-timing-row">
                          <div className="time-block">
                            <span className="time-lbl">Scheduled:</span>
                            <span className="time-val">{format12(stop.scheduled_arrival)}</span>
                          </div>

                          {isArrived ? (
                            <div className="time-block">
                              <span className="time-lbl">Actual Arrival:</span>
                              <span className="time-val actual-arrived">
                                {format12(stop.actual_arrival ? String(stop.actual_arrival).slice(11, 19) : stop.scheduled_arrival)}
                              </span>
                            </div>
                          ) : (
                            <div className="time-block">
                              <span className="time-lbl">Estimated (ETA):</span>
                              <span className="time-val estimated">
                                {stop.estimated_arrival ? format12(stop.estimated_arrival) : 'Pending GPS'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default DriverApp;
