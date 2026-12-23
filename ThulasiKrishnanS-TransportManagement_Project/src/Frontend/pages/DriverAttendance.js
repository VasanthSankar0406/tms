import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { FaCalendarAlt, FaUsers, FaArrowLeft, FaBriefcase } from 'react-icons/fa';
import { API_URL } from '../config';
import '../styles/DriverAttendance.css';
import '../styles/InternshipPlacement.css';

const DriverAttendance = () => {
  const navigate = useNavigate();
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [studentCount, setStudentCount] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [staffcode, setStaffcode] = useState('');
  // Students on this route who are away (internship / placement) on the selected date
  const [onDutyStudents, setOnDutyStudents] = useState([]);

  useEffect(() => {
    const vid = localStorage.getItem('vehicleId');
    const scode = localStorage.getItem('staffcode');

    if (vid) setVehicleId(vid);
    if (scode) setStaffcode(scode);

    if (vid) {
      fetchRouteId(vid);
    }
  }, []);

  const fetchRouteId = async (vid) => {
    try {
      const response = await axios.get(`${API_URL}/api/vehicle/${vid}`);
      const vehicleData = response.data;
      if (vehicleData.routeid) {
        setRouteId(vehicleData.routeid);
      }
    } catch (error) {
      console.error('Failed to fetch route ID:', error);
    }
  };

  useEffect(() => {
    if (!routeId || !selectedDate) {
      setOnDutyStudents([]);
      return;
    }
    let cancelled = false;
    axios
      .get(`${API_URL}/api/internships/on-duty`, { params: { routeid: routeId, date: selectedDate } })
      .then(({ data }) => {
        if (!cancelled) setOnDutyStudents(Array.isArray(data?.entries) ? data.entries : []);
      })
      .catch((error) => {
        console.error('Failed to fetch on-duty students:', error);
        if (!cancelled) setOnDutyStudents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [routeId, selectedDate]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!studentCount || studentCount < 0) {
      setMessage('Please enter a valid student count');
      return;
    }

    if (!vehicleId || !routeId || !staffcode) {
      setMessage('Missing required information. Please login again.');
      return;
    }

    setLoading(true);
    setMessage('');

    try {
      const response = await axios.post(`${API_URL}/submitStudentCount`, {
        vehicleid: vehicleId,
        routeid: routeId,
        attendance_date: selectedDate,
        student_count: parseInt(studentCount, 10),
        marked_by: staffcode
      });

      if (response.data.success) {
        setMessage('Student count submitted successfully!');
        setStudentCount('');
      } else {
        setMessage('Failed to submit student count');
      }
    } catch (error) {
      console.error('Error submitting student count:', error);
      setMessage('Error submitting student count. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/driver-dashboard');
    }
  };

  return (
    <div className="attendance-container">
      <div className="driver-dashboard-content-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button
            className="back-btn"
            onClick={handleBack}
            title="Back to Dashboard"
            aria-label="Back to Dashboard"
          >
            <FaArrowLeft />
          </button>
          <div>
            <p className="driver-dashboard-content-eyebrow">Driver Workspace</p>
            <h2>Student Attendance Count</h2>
          </div>
        </div>
      </div>

      <div className="attendance-shell">
        <div className="attendance-page-header">
          <p className="attendance-eyebrow">Trip Log</p>
          <h2 style={{ margin: '0 0 8px', fontSize: '1.4rem', color: '#10243a' }}>
            Record Passenger Count
          </h2>
          <p>
            Record the number of students travelling on the assigned route for the selected date.
          </p>
        </div>

        <div className="attendance-card">
          <form onSubmit={handleSubmit} className="attendance-form">
            <div className="form-group">
              <label htmlFor="date">
                <FaCalendarAlt /> Date:
              </label>
              <input
                type="date"
                id="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="count">
                <FaUsers /> Number of Students:
              </label>
              <input
                type="number"
                id="count"
                value={studentCount}
                onChange={(e) => setStudentCount(e.target.value)}
                min="0"
                placeholder="Enter student count"
                required
              />
            </div>

            <button type="submit" className="submit-btn" disabled={loading}>
              {loading ? 'Submitting...' : 'Submit Count'}
            </button>
          </form>

          {message && (
            <div className={`message ${message.includes('successfully') ? 'success' : 'error'}`}>
              {message}
            </div>
          )}

          {onDutyStudents.length > 0 && (
            <div className="info-section on-duty-section">
              <p>
                <FaBriefcase /> <strong>On Duty on this date ({onDutyStudents.length})</strong>
              </p>
              <p style={{ fontSize: '0.85rem', color: '#526274' }}>
                These students are away on internship / placement and are marked On Duty, not absent.
                Do not include them in the count.
              </p>
              {onDutyStudents.map((s) => (
                <p key={s.id}>
                  <span>
                    {s.name} ({s.rollno})
                  </span>
                  <span className={`ip-away-badge ${s.type === 'Placement Drive' ? 'away-placement' : ''}`}>
                    {s.duty_label}
                  </span>
                </p>
              ))}
            </div>
          )}

          <div className="info-section">
            <p>
              <strong>Vehicle ID:</strong> <span>{vehicleId}</span>
            </p>
            <p>
              <strong>Route ID:</strong> <span>{routeId}</span>
            </p>
            <p>
              <strong>Staff Code:</strong> <span>{staffcode}</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DriverAttendance;
