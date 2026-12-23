import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { FaBus, FaRoute, FaUserTie, FaUsers, FaWrench, FaBell, FaShower, FaSyncAlt } from 'react-icons/fa';
import { API_URL } from '../config';
import '../styles/CentralizedDashboard.css';

const CentralizedDashboard = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [todayWashes, setTodayWashes] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    fetchDashboardStats();
    fetchTodayWashing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchTodayWashing = async () => {
    try {
      const res = await axios.get(`${API_URL}/api/bus-washing/today`);
      if (res.data && res.data.success) {
        setTodayWashes(res.data.buses || []);
      }
    } catch (e) {
      console.error('Error loading today washing in centralized dashboard:', e);
    }
  };

  const fetchDashboardStats = async (isManual = false) => {
    if (isManual) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const res = await axios.get(`${API_URL}/api/centralized-dashboard-stats`);
      if (res.data) {
        setData(res.data);
      }
    } catch (err) {
      console.error('Error loading centralized stats:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleRefresh = () => {
    fetchDashboardStats(true);
    fetchTodayWashing();
  };

  return (
    <div className="centralized-dashboard-container">
      {/* 1. Header Banner */}
      <header className="centralized-header">
        <div className="centralized-header-content">
          <p className="centralized-kicker">
            <span className="live-indicator-dot"></span>
            Executive Operations Control Center
          </p>
          <h1 className="centralized-title">Centralized Transport Command Dashboard</h1>
          <p className="centralized-subtitle">
            Consolidated operational view of campus bus fleet, routes, drivers, passenger load, vehicle maintenance alerts, emergency notifications, and complaint resolutions.
          </p>
        </div>
        <button
          className="centralized-refresh-btn"
          onClick={handleRefresh}
          disabled={loading || refreshing}
          title="Refresh dashboard metrics"
        >
          <FaSyncAlt className={refreshing ? 'spin' : ''} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </header>

      {loading ? (
        <div className="centralized-loading-state">
          <div className="loading-spinner"></div>
          <span>Loading executive command metrics...</span>
        </div>
      ) : data && (
        <>
          {/* 2. Key Metrics Cards Grid */}
          <div className="centralized-metrics-grid">
            <div className="centralized-stat-card card-fleet">
              <div className="stat-card-body">
                <span className="stat-label">Fleet Vehicles</span>
                <h2 className="stat-value">{data.stats.totalBuses}</h2>
                <div className="stat-pill-wrapper">
                  <span className="stat-pill pill-blue">Active Fleet</span>
                </div>
              </div>
              <div className="stat-icon-wrapper icon-blue">
                <FaBus />
              </div>
            </div>

            <div className="centralized-stat-card card-routes">
              <div className="stat-card-body">
                <span className="stat-label">Active Bus Routes</span>
                <h2 className="stat-value">{data.stats.activeRoutes}</h2>
                <div className="stat-pill-wrapper">
                  <span className="stat-pill pill-green">{data.stats.totalStages} Bus Stops</span>
                </div>
              </div>
              <div className="stat-icon-wrapper icon-green">
                <FaRoute />
              </div>
            </div>

            <div className="centralized-stat-card card-drivers">
              <div className="stat-card-body">
                <span className="stat-label">Allocated Drivers</span>
                <h2 className="stat-value">{data.stats.totalDrivers}</h2>
                <div className="stat-pill-wrapper">
                  <span className="stat-pill pill-purple">Licensed Staff</span>
                </div>
              </div>
              <div className="stat-icon-wrapper icon-purple">
                <FaUserTie />
              </div>
            </div>

            <div className="centralized-stat-card card-passengers">
              <div className="stat-card-body">
                <span className="stat-label">Total Passengers</span>
                <h2 className="stat-value">{data.stats.totalPassengers}</h2>
                <div className="stat-pill-wrapper">
                  <span className="stat-pill pill-sky">Students & Faculty</span>
                </div>
              </div>
              <div className="stat-icon-wrapper icon-sky">
                <FaUsers />
              </div>
            </div>
          </div>

          {/* 3. Operational Status Widgets */}
          <div className="centralized-widgets-grid">
            {/* Service & Maintenance Alerts */}
            <div className="centralized-panel-card">
              <div className="panel-card-header">
                <div className="panel-icon-title">
                  <div className="panel-header-icon wrench-icon">
                    <FaWrench />
                  </div>
                  <div>
                    <h3>
                      Service & Maintenance Alerts{' '}
                      <span className="header-badge">{data.stats.activeMaintenances}</span>
                    </h3>
                    <p className="panel-subtitle">Upcoming vehicle services and active maintenance jobs.</p>
                  </div>
                </div>
              </div>
              <div className="panel-card-content">
                {data.recentMaintenances && data.recentMaintenances.length > 0 ? (
                  data.recentMaintenances.map((m) => (
                    <div key={m.id} className="status-item-card">
                      <div className="status-item-top">
                        <strong>Bus #{m.vehicleid} — {m.service_type}</strong>
                        <span className={`status-pill ${m.status ? m.status.toLowerCase().replace(/\s+/g, '-') : 'pending'}`}>
                          {m.status || 'Pending'}
                        </span>
                      </div>
                      <p className="status-item-sub">
                        Due Date: {m.next_due_date || 'N/A'} {m.vendor ? `| Vendor: ${m.vendor}` : ''}
                      </p>
                    </div>
                  ))
                ) : (
                  <div className="empty-panel-state">
                    <p>No active maintenance jobs or vehicle service alerts.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Buses Scheduled for Washing Today */}
            <div className="centralized-panel-card">
              <div className="panel-card-header">
                <div className="panel-icon-title">
                  <div className="panel-header-icon shower-icon">
                    <FaShower />
                  </div>
                  <div>
                    <h3>
                      Buses Scheduled for Washing Today{' '}
                      <span className="header-badge">{todayWashes.length}</span>
                    </h3>
                    <p className="panel-subtitle">Basic bus wash operations scheduled for today across bays.</p>
                  </div>
                </div>
              </div>
              <div className="panel-card-content">
                {todayWashes && todayWashes.length > 0 ? (
                  todayWashes.slice(0, 5).map((w) => (
                    <div key={w.id} className="status-item-card">
                      <div className="status-item-top">
                        <strong>Bus #{w.vehicleid} {w.registrationno ? `(${w.registrationno})` : ''}</strong>
                        <span className={`status-pill ${w.status === 'Completed' ? 'resolved' : w.status === 'In Progress' ? 'in-progress' : 'pending'}`}>
                          {w.status || 'Scheduled'}
                        </span>
                      </div>
                      <p className="status-item-sub">
                        Slot: {w.scheduled_time || 'N/A'} | Bay: {w.service_bay || 'N/A'} | Next Wash: {w.next_scheduled_date || 'N/A'}
                      </p>
                    </div>
                  ))
                ) : (
                  <div className="empty-panel-state">
                    <p>No buses scheduled for washing today.</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4. Recent Multi-Channel Dispatches */}
          <div className="centralized-panel-card centralized-dispatches-card">
            <div className="panel-card-header">
              <div className="panel-icon-title">
                <div className="panel-header-icon bell-icon">
                  <FaBell />
                </div>
                <div>
                  <h3>Recent Multi-Channel Dispatches (Email & SMS)</h3>
                  <p className="panel-subtitle">Live broadcast logs of route adjustments, vehicle replacements, and emergency alerts.</p>
                </div>
              </div>
            </div>
            <div className="centralized-table-wrapper">
              <table className="centralized-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Route</th>
                    <th>Substituted Vehicle</th>
                    <th>Message Sent</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentNotifications && data.recentNotifications.length > 0 ? (
                    data.recentNotifications.map((n) => (
                      <tr key={n.id}>
                        <td className="cell-date">{n.effective_date}</td>
                        <td><span className="route-badge">Route {n.routeid}</span></td>
                        <td><strong className="vehicle-highlight">{n.new_vehicleid}</strong></td>
                        <td className="cell-message">{n.message}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="4" className="empty-table-cell">
                        No recent multi-channel broadcast dispatches found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default CentralizedDashboard;
