import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation, Outlet } from 'react-router-dom';
import axios from 'axios';
import {
  FaUser,
  FaUserEdit,
  FaClipboardList,
  FaCalendarAlt,
  FaQuestionCircle,
  FaSignOutAlt,
  FaHome,
  FaBus,
  FaIdCard,
  FaBroadcastTower,
  FaExclamationTriangle,
  FaUserShield
} from 'react-icons/fa';
import { API_URL } from '../config';
import { signOut } from '../auth';
import DriverConsentPrompt from './privacy/DriverConsentPrompt';
import '../styles/DriverDashboard.css';

const DriverLayout = () => {
  const [driverData, setDriverData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [time, setTime] = useState(new Date());
  const [isEditProfileModalOpen, setIsEditProfileModalOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const vehicleId = localStorage.getItem('vehicleId');

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchDriver = useCallback(async () => {
    if (!vehicleId) {
      navigate('/login');
      return;
    }

    try {
      const response = await axios.get(`${API_URL}/getdrivers`);
      const drivers = Array.isArray(response.data) ? response.data : [];
      const matchedDriver = drivers.find(
        (driver) => String(driver.vehicleid) === String(vehicleId)
      );

      if (matchedDriver) {
        setDriverData(matchedDriver);
      } else {
        try {
          const singleRes = await axios.get(`${API_URL}/api/driver/${vehicleId}`);
          if (singleRes.data && singleRes.data.staffname) {
            setDriverData(singleRes.data);
            return;
          }
        } catch (_) {
          // ignore and fallback
        }

        setDriverData({
          staffname: 'Assigned Driver',
          staffcode: localStorage.getItem('staffcode') || 'D001',
          vehicleid: vehicleId || 'BUS01'
        });
      }
    } catch (err) {
      try {
        const singleRes = await axios.get(`${API_URL}/api/driver/${vehicleId}`);
        if (singleRes.data && singleRes.data.staffname) {
          setDriverData(singleRes.data);
          return;
        }
      } catch (_) {
        // ignore and fallback
      }

      setDriverData({
        staffname: 'Assigned Driver',
        staffcode: localStorage.getItem('staffcode') || 'D001',
        vehicleid: vehicleId || 'BUS01'
      });
    } finally {
      setLoading(false);
    }
  }, [vehicleId, navigate]);

  useEffect(() => {
    fetchDriver();
  }, [fetchDriver]);

  const formattedDate = useMemo(
    () =>
      time.toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      }),
    [time]
  );

  const formattedTime = useMemo(
    () =>
      time.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }),
    [time]
  );

  const isPathActive = (targetPath) => {
    const current = location.pathname.replace(/\/+$/, '');
    const target = targetPath.replace(/\/+$/, '');
    return current === target;
  };

  const handleNavClick = (item) => {
    if (item.label === 'Edit Profile') {
      if (location.pathname !== '/driver-profile') {
        navigate('/driver-profile', { state: { openEditModal: true } });
      }
      setIsEditProfileModalOpen(true);
      return;
    }

    if (item.label === 'Driver Profile') {
      setIsEditProfileModalOpen(false);
      navigate('/driver-profile');
      return;
    }

    setIsEditProfileModalOpen(false);
    navigate(item.path);
  };

  const navigationGroups = [
    {
      title: 'Overview',
      items: [
        {
          label: 'Dashboard',
          icon: FaHome,
          path: '/driver-dashboard',
          active: isPathActive('/driver-dashboard') && !isEditProfileModalOpen
        }
      ]
    },
    {
      title: 'Driver Services',
      items: [
        {
          label: 'Driver Profile',
          icon: FaUser,
          path: '/driver-profile',
          active: isPathActive('/driver-profile') && !isEditProfileModalOpen
        },
        {
          label: 'Edit Profile',
          icon: FaUserEdit,
          path: '/driver-profile',
          active: isEditProfileModalOpen
        },
        {
          label: 'Student Attendance',
          icon: FaClipboardList,
          path: '/driver-attendance',
          active: isPathActive('/driver-attendance') && !isEditProfileModalOpen
        },
        {
          label: 'Leave Request',
          icon: FaCalendarAlt,
          path: '/leave-request',
          active: isPathActive('/leave-request') && !isEditProfileModalOpen
        },
        {
          label: 'Query',
          icon: FaQuestionCircle,
          path: '/driver-query',
          active: isPathActive('/driver-query') && !isEditProfileModalOpen
        },
        {
          label: 'Trip Tracking & GPS',
          icon: FaBroadcastTower,
          path: '/driver-app',
          active: isPathActive('/driver-app') && !isEditProfileModalOpen
        }
      ]
    },
    {
      title: 'Emergency',
      items: [
        {
          label: 'Report Emergency',
          icon: FaExclamationTriangle,
          path: '/driver-emergency',
          active: isPathActive('/driver-emergency') && !isEditProfileModalOpen,
          urgent: true
        }
      ]
    },
    {
      title: 'Privacy',
      items: [
        {
          label: 'My Data & Privacy',
          icon: FaUserShield,
          path: '/driver-privacy',
          active: isPathActive('/driver-privacy') && !isEditProfileModalOpen
        }
      ]
    }
  ];

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  if (loading) {
    return <div className="driver-dashboard-feedback">Loading portal...</div>;
  }

  return (
    <div className="driver-dashboard-layout">
      {/* DPDP: separate consent notice shown until the driver answers the current version */}
      <DriverConsentPrompt />
      {/* Persistent Top Header */}
      <header className="driver-dashboard-topbar">
        <div className="driver-dashboard-topbar-copy">
          <p className="driver-dashboard-kicker">National Engineering College</p>
          <h1>Driver Management Portal</h1>
          <p className="driver-dashboard-subtitle"></p>
        </div>

        <div className="driver-dashboard-topbar-meta">
          <div className="driver-dashboard-clock">
            <span className="driver-dashboard-clock-label">Campus Time</span>
            <strong>{formattedTime}</strong>
            <span>{formattedDate}</span>
          </div>

          <button className="logout-btn" onClick={handleLogout}>
            <FaSignOutAlt />
            <span>Logout</span>
          </button>
        </div>
      </header>

      {/* Main Split Layout: Sidebar + Dynamic Content */}
      <div className="driver-dashboard-main">
        {/* Persistent Left Sidebar */}
        <aside className="driver-dashboard-sidebar">
          <div className="driver-dashboard-summary">
            <p className="driver-dashboard-summary-label">Driver Overview</p>
            <h2>{driverData?.staffname || 'Assigned Driver'}</h2>

            <div className="driver-dashboard-summary-list">
              <div className="driver-dashboard-summary-item">
                <span>
                  <FaIdCard />
                  Staff Code
                </span>
                <strong>{driverData?.staffcode || '-'}</strong>
              </div>
              <div className="driver-dashboard-summary-item">
                <span>
                  <FaBus />
                  Vehicle ID
                </span>
                <strong>{driverData?.vehicleid || vehicleId || '-'}</strong>
              </div>
            </div>
          </div>

          <nav className="driver-dashboard-nav">
            {navigationGroups.map((group) => (
              <section key={group.title} className="driver-nav-group">
                <p className="driver-nav-group-title">{group.title}</p>
                <div className="driver-nav-items">
                  {group.items.map((item) => {
                    const { label, icon: Icon, active, urgent } = item;
                    return (
                      <button
                        key={label}
                        type="button"
                        className={`driver-nav-item ${active ? 'active' : ''} ${urgent ? 'driver-nav-item-urgent' : ''}`}
                        onClick={() => handleNavClick(item)}
                      >
                        <Icon />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </nav>
        </aside>

        {/* Dynamic Outlet Area */}
        <main className="driver-dashboard-content">
          <Outlet
            context={{
              driverData,
              vehicleId,
              isEditProfileModalOpen,
              setIsEditProfileModalOpen,
              fetchDriver
            }}
          />
        </main>
      </div>
    </div>
  );
};

export default DriverLayout;
