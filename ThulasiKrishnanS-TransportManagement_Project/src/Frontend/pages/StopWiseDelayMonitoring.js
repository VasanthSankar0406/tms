import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import axios from "axios";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  Circle,
  useMap
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import {
  RotateCcw,
  Clock,
  Bus,
  CheckCircle2,
  Loader2,
  X,
  AlertTriangle,
  MapPin,
  Search,
  Eye,
  Bell,
  Activity,
  TrendingUp,
  FileSpreadsheet,
  FileText
} from "lucide-react";
import { API_URL, SOCKET_URL } from "../config";
import { connectSocket } from "../auth";
import "../styles/StopWiseDelayMonitoring.css";

// Fix Leaflet Default Icon URLs for Webpack
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png"
});

// Map Controller for smooth flyTo
const MapController = ({ targetCoords }) => {
  const map = useMap();
  useEffect(() => {
    if (targetCoords && targetCoords[0] && targetCoords[1]) {
      map.flyTo(targetCoords, 14.5, { duration: 1 });
    }
  }, [targetCoords, map]);
  return null;
};

// Custom Marker Creators
const createBusMarkerIcon = (busId, delayStatus) => {
  const isMajor = delayStatus === "Major Delay";
  const isDelayed = delayStatus === "Delayed" || delayStatus === "Minor Delay";
  const bg = isMajor ? "#dc2626" : isDelayed ? "#ea580c" : "#16a34a";

  return L.divIcon({
    className: "custom-bus-marker-icon",
    html: `
      <div style="
        background: ${bg};
        color: #ffffff;
        border: 2.5px solid #ffffff;
        border-radius: 50%;
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 800;
        font-size: 11px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.35);
        font-family: sans-serif;
      ">
        B#${busId}
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16]
  });
};

const createStopMarkerIcon = (seq, isArrived, isNext) => {
  const bg = isArrived ? "#16a34a" : isNext ? "#2563eb" : "#64748b";
  return L.divIcon({
    className: "custom-stop-marker-icon",
    html: `
      <div style="
        background: ${bg};
        color: #ffffff;
        border: 2px solid #ffffff;
        border-radius: 8px;
        padding: 2px 6px;
        font-size: 11px;
        font-weight: 700;
        box-shadow: 0 2px 6px rgba(0,0,0,0.25);
        display: inline-flex;
        align-items: center;
        gap: 3px;
        white-space: nowrap;
      ">
        <span>${seq}</span>
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
};

const StopWiseDelayMonitoring = () => {
  // Navigation & Tabs
  const [activeTab, setActiveTab] = useState("live"); // 'live', 'reports', 'notifications'

  // Live Monitoring State
  const [buses, setBuses] = useState([]);
  const [stats, setStats] = useState({
    total_active_buses: 0,
    buses_on_time: 0,
    buses_delayed: 0,
    buses_major_delay: 0,
    average_delay_minutes: 0
  });
  const [routesList, setRoutesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [routeFilter, setRouteFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [sortBy, setSortBy] = useState("delay-desc");

  // Detailed Modal State
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Reports State
  const [reportRange, setReportRange] = useState("weekly");
  const [reportsData, setReportsData] = useState({
    stop_stats: [],
    route_stats: [],
    frequently_delayed_stops: []
  });
  const [loadingReports, setLoadingReports] = useState(false);

  // Live Notifications State
  const [adminNotifications, setAdminNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Flash Alert Toast
  const [flashCard, setFlashCard] = useState(null);
  const flashTimerRef = useRef(null);

  const showFlash = (message, type = "success", title = "") => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    const defaultTitle = type === "success" ? "Success" : type === "danger" ? "Urgent Alert" : "Notice";
    setFlashCard({
      message,
      type,
      title: title || defaultTitle,
      id: Date.now()
    });
    flashTimerRef.current = setTimeout(() => {
      setFlashCard(null);
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // 1. Fetch Dashboard Data
  const fetchDashboardData = useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      else setRefreshing(true);

      const params = {};
      if (routeFilter) params.route_id = routeFilter;
      if (statusFilter) params.status = statusFilter;
      if (searchFilter.trim()) params.search = searchFilter.trim();

      const res = await axios.get(`${API_URL}/api/delay-monitoring/dashboard`, { params });

      if (res.data?.success) {
        setBuses(res.data.buses || []);
        setStats(res.data.stats || {});
        setRoutesList(res.data.routes || []);
      }
    } catch (err) {
      console.error("Error fetching delay dashboard:", err);
      if (!isSilent) {
        showFlash("Failed to load live delay monitoring data.", "danger");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [routeFilter, statusFilter, searchFilter]);

  // 2. Fetch Notifications
  const fetchNotifications = useCallback(async () => {
    try {
      const res = await axios.get(`${API_URL}/api/delay-monitoring/notifications?recipient_type=admin`);
      if (res.data?.success) {
        const notifs = res.data.notifications || [];
        setAdminNotifications(notifs);
        setUnreadCount(notifs.filter((n) => !n.is_read).length);
      }
    } catch (err) {
      console.warn("Error fetching admin notifications:", err);
    }
  }, []);

  // 3. Fetch Reports
  const fetchReports = useCallback(async () => {
    try {
      setLoadingReports(true);
      const params = { range: reportRange };
      if (routeFilter) params.route_id = routeFilter;

      const res = await axios.get(`${API_URL}/api/delay-monitoring/reports`, { params });
      if (res.data?.success) {
        setReportsData({
          stop_stats: res.data.stop_stats || [],
          route_stats: res.data.route_stats || [],
          frequently_delayed_stops: res.data.frequently_delayed_stops || []
        });
      }
    } catch (err) {
      console.error("Error fetching reports:", err);
    } finally {
      setLoadingReports(false);
    }
  }, [reportRange, routeFilter]);

  // Initial Data Load
  useEffect(() => {
    fetchDashboardData(false);
    fetchNotifications();
  }, [fetchDashboardData, fetchNotifications]);

  useEffect(() => {
    if (activeTab === "reports") {
      fetchReports();
    }
  }, [activeTab, fetchReports]);

  // Socket.IO Real-time Subscriptions
  useEffect(() => {
    const socketUrl = SOCKET_URL || "http://localhost:5000";
    const socket = connectSocket(socketUrl, { timeout: 6000 });

    // Live Location Update
    socket.on("busTripLocationUpdate", () => {
      fetchDashboardData(true);
    });

    // Stop Arrival Event
    socket.on("busStopArrival", (data) => {
      showFlash(
        `Bus #${data.vehicle_id} arrived at ${data.stop_name} (${data.delay_minutes > 0 ? `+${data.delay_minutes}m delay` : "On Time"}).`,
        data.delay_minutes > 5 ? "danger" : "success",
        "Stop Arrival Confirmed"
      );
      fetchDashboardData(true);
    });

    // Admin Delay Alert
    socket.on("adminDelayAlert", (alertData) => {
      showFlash(
        alertData.message,
        alertData.delay_status === "Major Delay" ? "danger" : "notice",
        alertData.title
      );
      fetchNotifications();
      fetchDashboardData(true);
    });

    // Trip Started / Completed
    socket.on("busTripStarted", () => fetchDashboardData(true));
    socket.on("busTripCompleted", () => fetchDashboardData(true));

    return () => {
      socket.disconnect();
    };
  }, [fetchDashboardData, fetchNotifications]);

  // 4. Open Detailed View for a Trip
  const handleViewTripDetail = async (tripId) => {
    try {
      setLoadingDetail(true);
      const res = await axios.get(`${API_URL}/api/delay-monitoring/trip/${tripId}`);
      if (res.data?.success && res.data.trip) {
        setSelectedTrip(res.data.trip);
      }
    } catch (err) {
      console.error("Error loading trip detail:", err);
      showFlash("Unable to load trip details.", "danger");
    } finally {
      setLoadingDetail(false);
    }
  };

  // 5. Sorted & Filtered Buses
  const sortedBuses = useMemo(() => {
    const list = [...buses];
    if (sortBy === "delay-desc") {
      list.sort((a, b) => (Number(b.current_delay_minutes) || 0) - (Number(a.current_delay_minutes) || 0));
    } else if (sortBy === "delay-asc") {
      list.sort((a, b) => (Number(a.current_delay_minutes) || 0) - (Number(b.current_delay_minutes) || 0));
    } else if (sortBy === "bus-asc") {
      list.sort((a, b) => String(a.vehicle_id).localeCompare(String(b.vehicle_id)));
    }
    return list;
  }, [buses, sortBy]);

  // Format 12-hour AM/PM
  const format12 = (timeStr) => {
    if (!timeStr) return "--:--";
    const parts = String(timeStr).split(":");
    let h = parseInt(parts[0], 10);
    const m = parts[1] || "00";
    const ampm = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    return `${String(h).padStart(2, "0")}:${m} ${ampm}`;
  };

  // 6. Export to Excel
  const handleExportExcel = () => {
    try {
      const dataToExport = sortedBuses.map((b) => ({
        "Bus ID": `Bus #${b.vehicle_id}`,
        "Registration No": b.registrationno || "N/A",
        Driver: b.driver_name || "N/A",
        "Route ID": b.route_id,
        "Route Name": b.route_name || "N/A",
        "Current Stop": b.current_stop_name || "Departing",
        "Next Stop": b.next_stop_name || "Destination",
        "Delay (Minutes)": b.current_delay_minutes || 0,
        "Delay Status": b.delay_status || "On Time",
        "Last GPS Time": b.last_gps_timestamp ? new Date(b.last_gps_timestamp).toLocaleString("en-IN") : "N/A"
      }));

      const ws = XLSX.utils.json_to_sheet(dataToExport);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Bus_Delay_Monitoring");
      XLSX.writeFile(wb, `Bus_Delay_Monitoring_${new Date().toISOString().slice(0, 10)}.xlsx`);
      showFlash("Excel report generated and downloaded.", "success");
    } catch (err) {
      console.error("Excel export error:", err);
      showFlash("Failed to export Excel report.", "danger");
    }
  };

  // 7. Export to PDF
  const handleExportPDF = () => {
    try {
      const doc = new jsPDF("landscape", "pt", "a4");
      doc.setFontSize(16);
      doc.setTextColor(15, 39, 68);
      doc.text("National Engineering College - Live Bus Delay Monitoring Report", 40, 40);

      doc.setFontSize(10);
      doc.setTextColor(100);
      doc.text(
        `Generated: ${new Date().toLocaleString("en-IN")} | Total Active Buses: ${stats.total_active_buses} | Average Delay: ${stats.average_delay_minutes} mins`,
        40,
        58
      );

      let y = 85;
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setFillColor(15, 39, 68);
      doc.rect(40, y - 12, 760, 20, "F");
      doc.setTextColor(255, 255, 255);

      doc.text("Bus ID", 45, y);
      doc.text("Driver", 110, y);
      doc.text("Route", 220, y);
      doc.text("Current Stop", 340, y);
      doc.text("Next Stop", 480, y);
      doc.text("Delay", 620, y);
      doc.text("Status", 700, y);

      doc.setFont("helvetica", "normal");
      doc.setTextColor(30, 41, 59);

      sortedBuses.forEach((b) => {
        y += 20;
        if (y > 540) {
          doc.addPage();
          y = 50;
        }
        doc.text(`Bus #${b.vehicle_id}`, 45, y);
        doc.text(String(b.driver_name || "Driver").slice(0, 18), 110, y);
        doc.text(`${b.route_id} - ${String(b.route_name || "").slice(0, 16)}`, 220, y);
        doc.text(String(b.current_stop_name || "Departing").slice(0, 20), 340, y);
        doc.text(String(b.next_stop_name || "Destination").slice(0, 20), 480, y);
        doc.text(`${b.current_delay_minutes || 0} min`, 620, y);
        doc.text(b.delay_status || "On Time", 700, y);
      });

      doc.save(`Bus_Delay_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
      showFlash("PDF report generated and downloaded.", "success");
    } catch (err) {
      console.error("PDF export error:", err);
      showFlash("Failed to export PDF report.", "danger");
    }
  };

  // Map Polyline coords for modal
  const tripPolyline = useMemo(() => {
    if (!selectedTrip || !selectedTrip.stops) return [];
    return selectedTrip.stops
      .filter((s) => s.latitude && s.longitude)
      .map((s) => [Number(s.latitude), Number(s.longitude)]);
  }, [selectedTrip]);

  return (
    <div className="delay-monitoring-container">
      {/* Flash Alert Banner */}
      {flashCard && (
        <div className={`err-flash-content ${flashCard.type}`} role="alert">
          <div className="err-flash-indicator">
            {flashCard.type === "success" ? <CheckCircle2 /> : <AlertTriangle />}
          </div>
          <div className="err-flash-header">
            <span className="err-flash-title">{flashCard.title}:</span>
            <span className="err-flash-message">{flashCard.message}</span>
          </div>
          <button className="err-flash-close" onClick={() => setFlashCard(null)}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Top Header Card */}
      <div className="dm-header-card">
        <div className="dm-header-left">
          <div className="dm-breadcrumb">
            <span className="breadcrumb-muted">Transport Management</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">Stop-wise Bus Delay Monitoring</span>
          </div>
          <div className="dm-title-row">
            <div className="dm-title-wrap">
              <Activity className="title-icon text-blue" />
              <h1>Automatic Stop-wise Bus Delay Monitoring</h1>
            </div>
            {stats.buses_major_delay > 0 && (
              <span className="dm-urgent-badge">
                <AlertTriangle size={13} />
                <span>{stats.buses_major_delay} Major Delays</span>
              </span>
            )}
          </div>
          <p className="dm-subtitle">
            GPS geofencing stop arrival detection, real-time delay tracking, and automated student/admin notifications.
          </p>
        </div>

        <div className="dm-header-actions">
          {/* View Mode Tabs */}
          <div className="dm-view-mode-tabs">
            <button
              className={`dm-tab-btn ${activeTab === "live" ? "active" : ""}`}
              onClick={() => setActiveTab("live")}
            >
              <Activity size={14} />
              <span>Live Monitoring</span>
            </button>
            <button
              className={`dm-tab-btn ${activeTab === "reports" ? "active" : ""}`}
              onClick={() => setActiveTab("reports")}
            >
              <TrendingUp size={14} />
              <span>Delay Reports</span>
            </button>
            <button
              className={`dm-tab-btn ${activeTab === "notifications" ? "active" : ""}`}
              onClick={() => setActiveTab("notifications")}
            >
              <Bell size={14} />
              <span>Alerts {unreadCount > 0 && `(${unreadCount})`}</span>
            </button>
          </div>

          <button
            type="button"
            className="err-btn-secondary"
            onClick={() => fetchDashboardData(true)}
            disabled={refreshing}
            title="Refresh Live Data"
          >
            <RotateCcw size={14} className={refreshing ? "err-spin" : ""} />
            <span>{refreshing ? "Syncing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* 5 Summary Stat Cards */}
      <div className="dm-stats-grid">
        {/* Total Active Buses */}
        <div className="stat-card" onClick={() => setStatusFilter("")}>
          <div className="stat-icon-wrap total-icon">
            <Bus size={22} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.total_active_buses}</span>
            <span className="stat-name">Active Buses</span>
          </div>
        </div>

        {/* Running On Time */}
        <div
          className={`stat-card ${statusFilter === "On Time" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("On Time")}
        >
          <div className="stat-icon-wrap approved-icon">
            <CheckCircle2 size={22} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.buses_on_time}</span>
            <span className="stat-name">Running On Time</span>
          </div>
        </div>

        {/* Buses Delayed */}
        <div
          className={`stat-card ${statusFilter === "Delayed" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("Delayed")}
        >
          <div className="stat-icon-wrap pending-icon">
            <Clock size={22} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.buses_delayed}</span>
            <span className="stat-name">Buses Delayed</span>
          </div>
        </div>

        {/* Major Delays */}
        <div
          className={`stat-card pending-card ${statusFilter === "Major Delay" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("Major Delay")}
        >
          <div className="stat-icon-wrap rejected-icon">
            <AlertTriangle size={22} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.buses_major_delay}</span>
            <span className="stat-name">Major Delays (&gt;10m)</span>
          </div>
          {stats.buses_major_delay > 0 && <span className="stat-pulse-chip">Urgent</span>}
        </div>

        {/* Average Delay */}
        <div className="stat-card">
          <div className="stat-icon-wrap completed-icon">
            <Activity size={22} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.average_delay_minutes} min</span>
            <span className="stat-name">Avg Route Delay</span>
          </div>
        </div>
      </div>

      {/* ====================================================================
          TAB 1: LIVE BUS MONITORING TABLE & CONTROLS
          ==================================================================== */}
      {activeTab === "live" && (
        <>
          {/* Filter Toolbar */}
          <div className="dm-filter-toolbar">
            {/* Search */}
            <div className="err-filter-field search-field">
              <label htmlFor="dm-search">Search Fleet</label>
              <div className="err-search-wrap">
                <Search size={15} className="search-icon" />
                <input
                  id="dm-search"
                  type="text"
                  className="err-filter-input with-icon"
                  placeholder="Search by Bus ID, Driver, Route ID..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                />
              </div>
            </div>

            {/* Route Filter */}
            <div className="err-filter-field">
              <label htmlFor="dm-route-filter">Route</label>
              <select
                id="dm-route-filter"
                className="err-filter-select"
                value={routeFilter}
                onChange={(e) => setRouteFilter(e.target.value)}
              >
                <option value="">All Routes</option>
                {routesList.map((rt) => (
                  <option key={rt.routeid} value={rt.routeid}>
                    {rt.routeid} - {rt.routename}
                  </option>
                ))}
              </select>
            </div>

            {/* Delay Status Filter */}
            <div className="err-filter-field">
              <label htmlFor="dm-status-filter">Delay Status</label>
              <select
                id="dm-status-filter"
                className="err-filter-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Delay Statuses</option>
                <option value="On Time">On Time (0-2m)</option>
                <option value="Minor Delay">Minor Delay (3-5m)</option>
                <option value="Delayed">Delayed (6-10m)</option>
                <option value="Major Delay">Major Delay (&gt;10m)</option>
              </select>
            </div>

            {/* Sort Order */}
            <div className="err-filter-field">
              <label htmlFor="dm-sort-filter">Sort By</label>
              <select
                id="dm-sort-filter"
                className="err-filter-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="delay-desc">Highest Delay First</option>
                <option value="delay-asc">Lowest Delay First</option>
                <option value="bus-asc">Bus ID (Ascending)</option>
              </select>
            </div>

            {/* Export Actions */}
            <div className="dm-export-actions">
              <button
                type="button"
                className="btn-export-excel"
                onClick={handleExportExcel}
                title="Export active table to Excel"
              >
                <FileSpreadsheet size={14} />
                <span>Excel</span>
              </button>
              <button
                type="button"
                className="btn-export-pdf"
                onClick={handleExportPDF}
                title="Export active table to PDF"
              >
                <FileText size={14} />
                <span>PDF</span>
              </button>
            </div>
          </div>

          {/* Live Monitoring Table */}
          <div className="err-table-wrapper">
            <table className="err-table">
              <thead>
                <tr>
                  <th>Bus ID</th>
                  <th>Driver</th>
                  <th>Route ID</th>
                  <th>Current Location</th>
                  <th>Current Stop</th>
                  <th>Next Stop</th>
                  <th>Scheduled Arrival</th>
                  <th>Estimated Arrival (ETA)</th>
                  <th>Delay (Min)</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={11} className="err-table-empty">
                      <Loader2 size={24} className="err-spin" style={{ margin: "0 auto 8px" }} />
                      <p>Loading active bus delay data...</p>
                    </td>
                  </tr>
                ) : sortedBuses.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="err-table-empty">
                      <Bus size={30} style={{ opacity: 0.4, margin: "0 auto 8px" }} />
                      <p>No active buses found matching filter criteria.</p>
                      <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                        (Ensure drivers have started trips via the Driver Application)
                      </span>
                    </td>
                  </tr>
                ) : (
                  sortedBuses.map((bus) => {
                    const delayMins = Number(bus.current_delay_minutes) || 0;
                    const isMajor = bus.delay_status === "Major Delay";
                    const isDelayed = bus.delay_status === "Delayed" || bus.delay_status === "Minor Delay";
                    const statusClass = isMajor
                      ? "major-delay"
                      : isDelayed
                      ? "delayed"
                      : "on-time";

                    return (
                      <tr
                        key={bus.trip_id}
                        className={isMajor ? "urgent-pending-row" : ""}
                      >
                        {/* Bus ID */}
                        <td className="col-bus">
                          <div className="err-bus-badge">
                            <Bus size={13} />
                            <span>Bus #{bus.vehicle_id}</span>
                          </div>
                        </td>

                        {/* Driver */}
                        <td className="col-driver">
                          <div className="err-driver-cell">
                            <span className="err-driver-name">{bus.driver_name || "Assigned Driver"}</span>
                            <span className="err-driver-code">{bus.driver_id}</span>
                          </div>
                        </td>

                        {/* Route ID */}
                        <td className="col-route">
                          <div className="err-route-cell">
                            <span className="err-route-id">{bus.route_id}</span>
                            <span className="err-route-name">{bus.route_name || "College Route"}</span>
                          </div>
                        </td>

                        {/* Current Location */}
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                            <span style={{ fontSize: "0.82rem", fontWeight: "600", color: "#1e3a5f" }}>
                              {bus.last_latitude && bus.last_longitude
                                ? `${Number(bus.last_latitude).toFixed(4)}°N, ${Number(bus.last_longitude).toFixed(4)}°E`
                                : "Awaiting GPS"}
                            </span>
                            <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
                              {bus.speed ? `${bus.speed} km/h` : "Stationary"}
                            </span>
                          </div>
                        </td>

                        {/* Current Stop */}
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <CheckCircle2 size={13} className="text-green" />
                            <span style={{ fontWeight: "600", color: "#0f2744" }}>
                              {bus.current_stop_name || "Departing Origin"}
                            </span>
                          </div>
                        </td>

                        {/* Next Stop */}
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <MapPin size={13} className="text-blue" />
                            <span style={{ fontWeight: "700", color: "#1e40af" }}>
                              {bus.next_stop_name || "Final Destination"}
                            </span>
                          </div>
                        </td>

                        {/* Scheduled Arrival */}
                        <td>
                          <span style={{ fontWeight: "600", color: "#475569" }}>
                            {format12(bus.scheduled_arrival)}
                          </span>
                        </td>

                        {/* Estimated Arrival (ETA) */}
                        <td>
                          <span style={{ fontWeight: "700", color: "#2563eb" }}>
                            {format12(bus.estimated_arrival)}
                          </span>
                        </td>

                        {/* Delay */}
                        <td>
                          <strong style={{ color: isMajor ? "#dc2626" : isDelayed ? "#ea580c" : "#16a34a" }}>
                            {delayMins > 0 ? `+${delayMins} min` : "0 min"}
                          </strong>
                        </td>

                        {/* Status */}
                        <td>
                          <span className={`dm-status-badge ${statusClass}`}>
                            {bus.delay_status || "On Time"}
                          </span>
                        </td>

                        {/* Actions */}
                        <td>
                          <button
                            type="button"
                            className="btn-view-timeline"
                            onClick={() => handleViewTripDetail(bus.trip_id)}
                            disabled={loadingDetail}
                            title="Inspect complete stop-wise timeline and live map"
                          >
                            {loadingDetail ? <Loader2 size={13} className="err-spin" /> : <Eye size={13} />}
                            <span>View Stop Timeline</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ====================================================================
          TAB 2: HISTORICAL DELAY REPORTS & ANALYTICS
          ==================================================================== */}
      {activeTab === "reports" && (
        <div className="dm-reports-view">
          <div className="reports-topbar">
            <div className="range-selector-group">
              <span className="lbl">Report Period:</span>
              <button
                className={`range-btn ${reportRange === "daily" ? "active" : ""}`}
                onClick={() => setReportRange("daily")}
              >
                Daily
              </button>
              <button
                className={`range-btn ${reportRange === "weekly" ? "active" : ""}`}
                onClick={() => setReportRange("weekly")}
              >
                Weekly
              </button>
              <button
                className={`range-btn ${reportRange === "monthly" ? "active" : ""}`}
                onClick={() => setReportRange("monthly")}
              >
                Monthly
              </button>
            </div>

            <div className="reports-actions">
              {loadingReports && (
                <span style={{ fontSize: "12px", color: "#64748b", display: "inline-flex", alignItems: "center", gap: "6px", marginRight: "12px" }}>
                  <Loader2 size={13} className="err-spin" /> Loading reports...
                </span>
              )}
              <button className="btn-export-excel" onClick={handleExportExcel}>
                <FileSpreadsheet size={14} /> Export Report
              </button>
            </div>
          </div>

          <div className="reports-grid">
            {/* Stop-wise Average Delay */}
            <div className="report-card">
              <div className="report-card-header">
                <h3>Stop-wise Average Delay Breakdown</h3>
                <span className="card-badge">Arrival History</span>
              </div>
              <div className="report-table-wrap">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Stop Name</th>
                      <th>Route</th>
                      <th>Arrivals Recorded</th>
                      <th>Delayed Trips</th>
                      <th>Avg Delay</th>
                      <th>Max Delay</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportsData.stop_stats.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: "center", padding: "20px", color: "#94a3b8" }}>
                          No arrival history recorded for this period.
                        </td>
                      </tr>
                    ) : (
                      reportsData.stop_stats.map((s, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: "700" }}>{s.stop_name}</td>
                          <td>{s.route_id}</td>
                          <td>{s.total_arrivals}</td>
                          <td style={{ color: s.delayed_arrivals > 0 ? "#dc2626" : "inherit" }}>
                            {s.delayed_arrivals}
                          </td>
                          <td style={{ fontWeight: "700", color: Number(s.avg_delay_minutes) > 5 ? "#dc2626" : "#16a34a" }}>
                            {s.avg_delay_minutes} min
                          </td>
                          <td>{s.max_delay_minutes} min</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Most Frequently Delayed Stops */}
            <div className="report-card">
              <div className="report-card-header">
                <h3>Frequently Delayed Bottlenecks</h3>
                <span className="card-badge urgent">High Priority</span>
              </div>
              <div className="bottlenecks-list">
                {reportsData.frequently_delayed_stops.length === 0 ? (
                  <p style={{ color: "#94a3b8", textAlign: "center", padding: "30px 0" }}>
                    No recurring stop delays detected.
                  </p>
                ) : (
                  reportsData.frequently_delayed_stops.map((stop, idx) => (
                    <div key={idx} className="bottleneck-item">
                      <div className="bottleneck-info">
                        <strong>{stop.stop_name}</strong>
                        <span>Route {stop.route_id} • {stop.total_arrivals} Total Arrivals</span>
                      </div>
                      <div className="bottleneck-stat">
                        <span className="delay-num">+{stop.avg_delay_minutes}m</span>
                        <span className="delay-lbl">Avg Delay</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          TAB 3: ADMIN DELAY NOTIFICATIONS
          ==================================================================== */}
      {activeTab === "notifications" && (
        <div className="dm-notifications-view">
          <div className="notifs-header">
            <h3>Transport Admin Delay Alerts & Notifications</h3>
            <span className="notifs-count">{adminNotifications.length} Total Alerts</span>
          </div>

          <div className="notifs-list">
            {adminNotifications.length === 0 ? (
              <div className="notifs-empty">
                <Bell size={32} style={{ opacity: 0.3, marginBottom: "8px" }} />
                <p>No delay notifications recorded yet.</p>
              </div>
            ) : (
              adminNotifications.map((notif) => (
                <div key={notif.id} className={`notif-card ${notif.is_read ? "read" : "unread"}`}>
                  <div className="notif-icon-col">
                    <AlertTriangle size={18} className="text-red" />
                  </div>
                  <div className="notif-content-col">
                    <div className="notif-title-row">
                      <strong className="notif-title">{notif.title}</strong>
                      <span className="notif-time">
                        {new Date(notif.created_at).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit"
                        })}
                      </span>
                    </div>
                    <p className="notif-message">{notif.message}</p>
                    <div className="notif-meta-row">
                      <span>Trip: <strong>{notif.trip_id}</strong></span>
                      <span>Route: <strong>{notif.route_id}</strong></span>
                      <span>Stop: <strong>{notif.stop_name}</strong></span>
                      <span className="notif-delay-pill">+{notif.delay_minutes} min</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL: DETAILED STOP-WISE TIMELINE & LIVE LEAFLET MAP
          ==================================================================== */}
      {selectedTrip && (
        <div className="dm-modal-backdrop" onClick={() => setSelectedTrip(null)}>
          <div className="dm-modal-dialog" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="dm-modal-header">
              <div className="dm-modal-header-left">
                <Bus size={20} />
                <div>
                  <h3 style={{ margin: 0 }}>
                    Route {selectedTrip.route_id} – Bus #{selectedTrip.vehicle_id} Detailed Stop Timeline
                  </h3>
                  <span style={{ fontSize: "0.78rem", color: "#93c5fd" }}>
                    Driver: {selectedTrip.driver_name} • Status: {selectedTrip.delay_status} ({selectedTrip.current_delay_minutes} min delay)
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="dm-modal-close-btn"
                onClick={() => setSelectedTrip(null)}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="dm-modal-body">
              {/* Interactive Leaflet Map */}
              <div className="dm-modal-map-wrap">
                <MapContainer
                  center={[
                    selectedTrip.last_latitude ? Number(selectedTrip.last_latitude) : 9.1764,
                    selectedTrip.last_longitude ? Number(selectedTrip.last_longitude) : 77.8694
                  ]}
                  zoom={14}
                  style={{ width: "100%", height: "260px", borderRadius: "12px" }}
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />

                  {selectedTrip.last_latitude && selectedTrip.last_longitude && (
                    <MapController
                      targetCoords={[
                        Number(selectedTrip.last_latitude),
                        Number(selectedTrip.last_longitude)
                      ]}
                    />
                  )}

                  {/* Route Polyline */}
                  {tripPolyline.length > 1 && (
                    <Polyline positions={tripPolyline} color="#2563eb" weight={4} opacity={0.8} />
                  )}

                  {/* Live Bus Marker */}
                  {selectedTrip.last_latitude && selectedTrip.last_longitude && (
                    <Marker
                      position={[Number(selectedTrip.last_latitude), Number(selectedTrip.last_longitude)]}
                      icon={createBusMarkerIcon(selectedTrip.vehicle_id, selectedTrip.delay_status)}
                    >
                      <Popup>
                        <strong>Bus #{selectedTrip.vehicle_id}</strong>
                        <br />
                        Driver: {selectedTrip.driver_name}
                        <br />
                        Speed: {selectedTrip.speed} km/h
                        <br />
                        Delay: {selectedTrip.current_delay_minutes} min ({selectedTrip.delay_status})
                      </Popup>
                    </Marker>
                  )}

                  {/* Stop Markers & Geofences */}
                  {(selectedTrip.stops || []).map((stop) => {
                    if (!stop.latitude || !stop.longitude) return null;
                    const pos = [Number(stop.latitude), Number(stop.longitude)];
                    const isArrived = stop.status === "arrived";
                    const isNext = stop.status === "pending" && stop.stop_id === selectedTrip.next_stop_id;

                    return (
                      <React.Fragment key={stop.stop_id}>
                        <Marker position={pos} icon={createStopMarkerIcon(stop.stop_sequence, isArrived, isNext)}>
                          <Popup>
                            <strong>{stop.stop_name}</strong>
                            <br />
                            Scheduled: {format12(stop.scheduled_arrival)}
                            <br />
                            {isArrived
                              ? `Actual Arrival: ${format12(stop.actual_arrival ? String(stop.actual_arrival).slice(11, 19) : stop.scheduled_arrival)}`
                              : `Estimated (ETA): ${format12(stop.estimated_arrival)}`}
                            <br />
                            Delay: +{stop.delay_minutes || 0} min ({stop.delay_status})
                          </Popup>
                        </Marker>

                        {/* Geofence Circle for Next Stop */}
                        {isNext && (
                          <Circle
                            center={pos}
                            radius={120}
                            pathOptions={{ color: "#2563eb", fillColor: "#3b82f6", fillOpacity: 0.15, weight: 1.5 }}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </MapContainer>
              </div>

              {/* Stop-wise Comparison Table */}
              <div className="dm-stop-comparison-table-wrap">
                <table className="dm-stop-table">
                  <thead>
                    <tr>
                      <th>Seq</th>
                      <th>Scheduled Bus Stop</th>
                      <th>Scheduled Arrival</th>
                      <th>Actual Arrival</th>
                      <th>Delay</th>
                      <th>Status & ETA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedTrip.stops || []).map((s) => {
                      const isArrived = s.status === "arrived";
                      const isNext = s.status === "pending" && s.stop_id === selectedTrip.next_stop_id;
                      const delayVal = Number(s.delay_minutes) || 0;

                      return (
                        <tr key={s.stop_id} className={isArrived ? "row-arrived" : isNext ? "row-next" : ""}>
                          <td style={{ fontWeight: "700" }}>{s.stop_sequence}</td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                              {isArrived ? (
                                <CheckCircle2 size={14} className="text-green" />
                              ) : isNext ? (
                                <MapPin size={14} className="text-blue" />
                              ) : (
                                <span className="upcoming-dot"></span>
                              )}
                              <strong>{s.stop_name}</strong>
                              {isNext && <span className="next-badge">Next Stop</span>}
                            </div>
                          </td>
                          <td>{format12(s.scheduled_arrival)}</td>
                          <td>
                            {isArrived ? (
                              <strong className="text-green">
                                {format12(s.actual_arrival ? String(s.actual_arrival).slice(11, 19) : s.scheduled_arrival)}
                              </strong>
                            ) : (
                              <span style={{ color: "#94a3b8" }}>Pending</span>
                            )}
                          </td>
                          <td>
                            <strong style={{ color: delayVal > 5 ? "#dc2626" : delayVal > 2 ? "#ea580c" : "#16a34a" }}>
                              {delayVal > 0 ? `+${delayVal} min` : "0 min"}
                            </strong>
                          </td>
                          <td>
                            {isArrived ? (
                              <span className="status-pill arrived">Confirmed Arrival</span>
                            ) : (
                              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                <span className="status-pill estimated">Estimated</span>
                                <span style={{ fontSize: "0.82rem", fontWeight: "700", color: "#2563eb" }}>
                                  ETA: {format12(s.estimated_arrival)}
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StopWiseDelayMonitoring;
