import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaUser,
  FaUserEdit,
  FaClipboardList,
  FaCalendarAlt,
  FaQuestionCircle,
  FaArrowRight,
  FaBroadcastTower
} from 'react-icons/fa';
import '../styles/DriverDashboard.css';

const DriverDashboard = () => {
  const navigate = useNavigate();

  const quickActions = [
    {
      key: 'profile',
      title: 'Driver Profile',
      description: 'View your assigned personal and vehicle details.',
      icon: FaUser,
      action: () => navigate('/driver-profile')
    },
    {
      key: 'edit',
      title: 'Edit Profile',
      description: 'Update your contact details and supporting information.',
      icon: FaUserEdit,
      action: () => navigate('/driver-profile', { state: { openEditModal: true } })
    },
    {
      key: 'attendance',
      title: 'Student Attendance',
      description: 'Submit the student count for your assigned trip.',
      icon: FaClipboardList,
      action: () => navigate('/driver-attendance')
    },
    {
      key: 'leave',
      title: 'Leave Request',
      description: 'Send leave applications and review request history.',
      icon: FaCalendarAlt,
      action: () => navigate('/leave-request')
    },
    {
      key: 'query',
      title: 'Query',
      description: 'Raise issues and follow up on support requests.',
      icon: FaQuestionCircle,
      action: () => navigate('/driver-query')
    },
    {
      key: 'location',
      title: 'Location Sharing',
      description: 'Start or stop live location updates during active trips.',
      icon: FaBroadcastTower,
      action: () => navigate('/driver-app')
    }
  ];

  return (
    <>
      <div className="driver-dashboard-content-topbar">
        <div>
          <p className="driver-dashboard-content-eyebrow">Driver Workspace</p>
          <h2>Dashboard</h2>
        </div>
        <div className="driver-dashboard-status">
          <span className="driver-dashboard-status-dot"></span>
          <span>System ready</span>
        </div>
      </div>

      <section className="driver-dashboard-panel">
        <div className="driver-dashboard-highlight">
          <div className="driver-dashboard-highlight-info">
            <span className="driver-dashboard-highlight-label">Available modules</span>
            <p>Core driver actions linked from this workspace</p>
          </div>
          <div className="driver-dashboard-highlight-count">
            <strong>{quickActions.length}</strong>
          </div>
        </div>

        <div className="driver-dashboard-grid">
          {quickActions.map(({ key, title, description, icon: Icon, action }) => (
            <button
              key={key}
              type="button"
              className="driver-dashboard-card"
              onClick={action}
            >
              <div className="driver-dashboard-card-head">
                <span className="driver-dashboard-icon">
                  <Icon />
                </span>
                <span className="driver-dashboard-card-action">
                  Open
                  <FaArrowRight />
                </span>
              </div>

              <div className="driver-dashboard-card-body">
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </>
  );
};

export default DriverDashboard;
