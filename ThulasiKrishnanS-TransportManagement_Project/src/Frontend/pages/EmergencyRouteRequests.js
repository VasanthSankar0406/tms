import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import {
  RotateCcw,
  Clock,
  Bus,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Check,
  X,
  AlertTriangle,
  MapPin,
  Route as RouteIcon,
  Search,
  Eye,
  ShieldAlert,
  CheckCheck,
  FileCheck2,
  CornerDownRight
} from "lucide-react";
import { API_URL } from "../config";
import "../styles/EmergencyRouteRequests.css";

const EMERGENCY_REASONS = [
  "Road Closure / Blockage",
  "Severe Traffic Congestion",
  "Accident on Route",
  "Flooding / Waterlogging",
  "Road Construction / Diversion",
  "Vehicle Mechanical Issue",
  "Other Emergency"
];

const EmergencyRouteRequests = () => {
  // Data States
  const [requests, setRequests] = useState([]);
  const [routesList, setRoutesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filter States
  const [statusFilter, setStatusFilter] = useState("");
  const [reasonFilter, setReasonFilter] = useState("");
  const [routeFilter, setRouteFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [searchFilter, setSearchFilter] = useState("");

  // Pagination (8 items per page)
  const itemsPerPage = 8;
  const [currentPage, setCurrentPage] = useState(1);

  // Review & Detail Modal State
  const [activeModalRequest, setActiveModalRequest] = useState(null);
  const [decisionMode, setDecisionMode] = useState("Approve"); // 'Approve', 'Reject', 'Suggest'
  const [adminRemarks, setAdminRemarks] = useState("");
  const [suggestedRouteInput, setSuggestedRouteInput] = useState("");
  const [selectedAltRouteId, setSelectedAltRouteId] = useState("");
  const [applyRouteChange, setApplyRouteChange] = useState(true);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState("");

  // Full Attachment Preview Modal
  const [previewAttachment, setPreviewAttachment] = useState(null);

  // Flash Notifications
  const [flashCard, setFlashCard] = useState(null);
  const flashTimerRef = useRef(null);

  const showFlash = (message, type = "success", title = "") => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    const defaultTitle = type === "success" ? "Success" : type === "danger" ? "Notice" : "Info";
    setFlashCard({
      message,
      type,
      title: title || defaultTitle,
      id: Date.now()
    });
    flashTimerRef.current = setTimeout(() => {
      setFlashCard(null);
    }, 4000);
  };

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Fetch all requests
  const fetchRequests = useCallback(async (isSilent = false) => {
    if (!isSilent) setRefreshing(true);
    try {
      const [reqRes, routeRes] = await Promise.all([
        axios.get(`${API_URL}/api/emergency-route-requests`),
        axios.get(`${API_URL}/getroutes`).catch(() => ({ data: [] }))
      ]);

      if (reqRes.data?.success) {
        setRequests(Array.isArray(reqRes.data.data) ? reqRes.data.data : []);
      }
      setRoutesList(Array.isArray(routeRes.data) ? routeRes.data : []);
    } catch (err) {
      console.error("Error fetching emergency requests:", err);
      if (!isSilent) {
        showFlash("Failed to fetch emergency route requests.", "danger", "Network Error");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests(false);
  }, [fetchRequests]);

  // Socket.IO real-time notification
  useEffect(() => {
    let socket;
    try {
      socket = io(API_URL, { transports: ["websocket", "polling"], timeout: 5000 });

      socket.on("emergencyRouteRequestCreated", (newReq) => {
        showFlash(
          `URGENT: Driver ${newReq.driver_name || newReq.driver_id} (Bus #${newReq.vehicle_id}) requested an emergency route change! Reason: ${newReq.emergency_reason}.`,
          "danger",
          "🚨 New Emergency Request"
        );
        fetchRequests(true);
      });

      socket.on("emergencyRouteRequestCompleted", (data) => {
        showFlash(`Emergency Route Deviation for Request ${data.request_id} confirmed as completed.`, "success");
        fetchRequests(true);
      });
    } catch (err) {
      console.warn("Socket.io connection warning:", err);
    }

    return () => {
      if (socket) socket.disconnect();
    };
  }, [fetchRequests]);

  // Dynamic Statistics
  const stats = useMemo(() => {
    const total = requests.length;
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let completed = 0;

    requests.forEach((r) => {
      const s = (r.status || "").toLowerCase();
      if (s === "pending") pending++;
      else if (s === "approved") approved++;
      else if (s === "rejected") rejected++;
      else if (s === "completed") completed++;
    });

    return { total, pending, approved, rejected, completed };
  }, [requests]);

  // Distinct Routes in Requests
  const uniqueRoutes = useMemo(() => {
    const set = new Set();
    requests.forEach((r) => {
      if (r.original_route_id) set.add(String(r.original_route_id));
    });
    return Array.from(set).sort();
  }, [requests]);

  // Distinct Emergency Reasons in Requests
  const uniqueReasons = useMemo(() => {
    const set = new Set(EMERGENCY_REASONS);
    requests.forEach((r) => {
      if (r.emergency_reason && r.emergency_reason.trim()) {
        set.add(r.emergency_reason.trim());
      }
    });
    return Array.from(set).sort();
  }, [requests]);

  // Filter Computation
  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      // Status Filter
      if (statusFilter && (r.status || "").toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      // Reason Filter
      if (reasonFilter && (r.emergency_reason || "").toLowerCase() !== reasonFilter.toLowerCase()) {
        return false;
      }
      // Route Filter
      if (routeFilter && String(r.original_route_id).toLowerCase() !== routeFilter.toLowerCase()) {
        return false;
      }
      // Date Filter
      if (dateFilter) {
        const itemDate = new Date(r.created_at).toISOString().slice(0, 10);
        if (itemDate !== dateFilter) return false;
      }
      // Search
      if (searchFilter.trim()) {
        const term = searchFilter.toLowerCase().trim();
        const reqId = (r.request_id || "").toLowerCase();
        const dName = (r.driver_name || "").toLowerCase();
        const dId = (r.driver_id || "").toLowerCase();
        const vId = (r.vehicle_id || "").toLowerCase();
        const loc = (r.current_location || "").toLowerCase();
        const rsn = (r.emergency_reason || "").toLowerCase();
        if (
          !reqId.includes(term) &&
          !dName.includes(term) &&
          !dId.includes(term) &&
          !vId.includes(term) &&
          !loc.includes(term) &&
          !rsn.includes(term)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [requests, statusFilter, reasonFilter, routeFilter, dateFilter, searchFilter]);

  // Reset to page 1 on filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, reasonFilter, routeFilter, dateFilter, searchFilter]);

  // Pagination Calculation
  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / itemsPerPage));
  const paginatedRequests = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredRequests.slice(start, start + itemsPerPage);
  }, [filteredRequests, currentPage, itemsPerPage]);

  const hasActiveFilters = Boolean(
    statusFilter || reasonFilter || routeFilter || dateFilter || searchFilter.trim()
  );

  const handleResetFilters = () => {
    setStatusFilter("");
    setReasonFilter("");
    setRouteFilter("");
    setDateFilter("");
    setSearchFilter("");
    setCurrentPage(1);
  };

  // Open Modal for Review or View
  const handleOpenReviewModal = (req) => {
    setActiveModalRequest(req);
    setDecisionMode(req.status === "Pending" ? "Approve" : req.status);
    setAdminRemarks(req.admin_remarks || "");
    setSuggestedRouteInput(req.suggested_route || "");
    setSelectedAltRouteId("");
    setApplyRouteChange(true);
    setReviewError("");
  };

  const handleCloseReviewModal = () => {
    if (submittingReview) return;
    setActiveModalRequest(null);
    setReviewError("");
  };

  // Submit Administrative Review Decision
  const handleSubmitDecision = async () => {
    if (!activeModalRequest) return;
    setReviewError("");

    let finalDecision = "Approved";
    if (decisionMode === "Reject") {
      finalDecision = "Rejected";
    }

    // Require remarks for rejection
    if (finalDecision === "Rejected" && !adminRemarks.trim()) {
      setReviewError("Admin remarks are required when rejecting an emergency request.");
      return;
    }

    // Determine suggested route text
    let altRouteDetails = null;
    if (decisionMode === "Suggest" || suggestedRouteInput.trim() || selectedAltRouteId) {
      finalDecision = "Approved"; // Suggesting an alternative route approves deviation under specified terms
      if (selectedAltRouteId) {
        const foundRoute = routesList.find((r) => String(r.routeid) === String(selectedAltRouteId));
        const routeTitle = foundRoute ? `Route #${foundRoute.routeid} - ${foundRoute.routename}` : `Route #${selectedAltRouteId}`;
        altRouteDetails = suggestedRouteInput.trim()
          ? `${routeTitle}: ${suggestedRouteInput.trim()}`
          : routeTitle;
      } else {
        altRouteDetails = suggestedRouteInput.trim();
      }
    }

    setSubmittingReview(true);
    try {
      const payload = {
        decision: finalDecision,
        admin_remarks: adminRemarks.trim(),
        suggested_route: altRouteDetails,
        apply_route_change: applyRouteChange && finalDecision === "Approved",
        new_route_id: selectedAltRouteId || null,
        reviewed_by: localStorage.getItem("adminEmail") || "Transport Admin"
      };

      const res = await axios.put(
        `${API_URL}/api/emergency-route-request/${activeModalRequest.id}/review`,
        payload
      );

      if (res.data?.success) {
        showFlash(
          res.data.message || `Request ${activeModalRequest.request_id} reviewed successfully.`,
          "success",
          "Decision Dispatched"
        );
        handleCloseReviewModal();
        await fetchRequests(true);
      } else {
        setReviewError(res.data?.message || "Failed to update request.");
      }
    } catch (err) {
      console.error("Review submit error:", err);
      const msg = err.response?.data?.message || "Failed to submit review decision.";
      setReviewError(msg);
    } finally {
      setSubmittingReview(false);
    }
  };

  // Mark deviation as completed from admin dashboard
  const handleAdminMarkCompleted = async (reqId) => {
    try {
      await axios.put(`${API_URL}/api/emergency-route-request/${reqId}/complete`, {
        restore_original_route: true
      });
      showFlash("Emergency detour marked as completed.", "success");
      await fetchRequests(true);
      if (activeModalRequest && activeModalRequest.id === reqId) {
        handleCloseReviewModal();
      }
    } catch (err) {
      console.error("Mark completed error:", err);
      showFlash("Failed to complete request.", "danger");
    }
  };

  return (
    <div className="emergency-admin-container">
      {/* 4-Second Auto Dismissing Flash Alert */}
      {flashCard && (
        <div className={`err-flash-card ${flashCard.type}`} role="alert">
          <div className="err-flash-indicator" />
          <div className="err-flash-content">
            <div className="err-flash-header">
              <span className="err-flash-title">{flashCard.title}</span>
              <button
                type="button"
                className="err-flash-close"
                onClick={() => setFlashCard(null)}
                aria-label="Close alert"
              >
                <X size={14} />
              </button>
            </div>
            <p className="err-flash-message">{flashCard.message}</p>
          </div>
        </div>
      )}

      {/* Image Preview Modal */}
      {previewAttachment && (
        <div className="err-modal-backdrop" onClick={() => setPreviewAttachment(null)}>
          <div className="err-image-modal" onClick={(e) => e.stopPropagation()}>
            <div className="err-modal-header">
              <h3>Supporting Photo Evidence</h3>
              <button
                type="button"
                className="err-close-btn"
                onClick={() => setPreviewAttachment(null)}
                aria-label="Close preview"
              >
                <X size={18} />
              </button>
            </div>
            <div className="err-image-modal-body">
              <img src={previewAttachment} alt="Emergency Evidence" className="err-full-image" />
            </div>
          </div>
        </div>
      )}

      {/* Page Header Card */}
      <div className="err-header-card">
        <div className="err-header-left">
          <div className="err-breadcrumb">
            <span className="breadcrumb-muted">Dashboard</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-muted">Driver Administration</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">Emergency Route Requests</span>
          </div>

          <div className="err-title-row">
            <div className="err-title-with-badge">
              <AlertTriangle size={24} className="err-pulse-icon text-red" />
              <h1 className="err-page-title">Emergency Route Requests</h1>
            </div>
            <span className="err-count-pill">
              {stats.total} Total {stats.total === 1 ? "Request" : "Requests"}
            </span>
            {stats.pending > 0 && (
              <span className="err-pending-live-badge">
                <span className="live-dot" />
                {stats.pending} Needs Immediate Attention
              </span>
            )}
          </div>

          <p className="err-subtitle">
            Real-time emergency route deviation and road blockage response center. Review, evaluate, authorize alternate detours, and notify drivers immediately.
          </p>
        </div>

        <div className="err-header-actions">
          <button
            type="button"
            className="err-btn-secondary"
            onClick={() => fetchRequests(false)}
            disabled={refreshing}
            title="Refresh emergency requests"
          >
            <RotateCcw size={15} className={refreshing ? "err-spin" : ""} />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* 5 Dashboard Stat Cards */}
      <div className="err-stats-grid">
        {/* Total */}
        <div
          className={`err-stat-card total-card ${statusFilter === "" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("")}
        >
          <div className="stat-icon-wrap total-icon">
            <RouteIcon size={20} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.total}</span>
            <span className="stat-name">Total Requests</span>
          </div>
        </div>

        {/* Pending */}
        <div
          className={`err-stat-card pending-card ${statusFilter.toLowerCase() === "pending" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("Pending")}
        >
          <div className="stat-icon-wrap pending-icon">
            <Clock size={20} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.pending}</span>
            <span className="stat-name">Pending Review</span>
          </div>
          {stats.pending > 0 && <span className="stat-pulse-chip">Urgent</span>}
        </div>

        {/* Approved */}
        <div
          className={`err-stat-card approved-card ${statusFilter.toLowerCase() === "approved" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("Approved")}
        >
          <div className="stat-icon-wrap approved-icon">
            <CheckCircle2 size={20} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.approved}</span>
            <span className="stat-name">Approved Detours</span>
          </div>
        </div>

        {/* Rejected */}
        <div
          className={`err-stat-card rejected-card ${statusFilter.toLowerCase() === "rejected" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("Rejected")}
        >
          <div className="stat-icon-wrap rejected-icon">
            <AlertCircle size={20} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.rejected}</span>
            <span className="stat-name">Rejected Requests</span>
          </div>
        </div>

        {/* Completed */}
        <div
          className={`err-stat-card completed-card ${statusFilter.toLowerCase() === "completed" ? "selected-stat" : ""}`}
          onClick={() => setStatusFilter("Completed")}
        >
          <div className="stat-icon-wrap completed-icon">
            <CheckCheck size={20} />
          </div>
          <div className="stat-content">
            <span className="stat-num">{stats.completed}</span>
            <span className="stat-name">Completed Detours</span>
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="err-filter-toolbar">
        {/* Status Filter */}
        <div className="err-filter-field">
          <label htmlFor="err-filter-status">Status</label>
          <select
            id="err-filter-status"
            className="err-filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="Pending">Pending ({stats.pending})</option>
            <option value="Approved">Approved ({stats.approved})</option>
            <option value="Rejected">Rejected ({stats.rejected})</option>
            <option value="Completed">Completed ({stats.completed})</option>
          </select>
        </div>

        {/* Emergency Reason Filter */}
        <div className="err-filter-field">
          <label htmlFor="err-filter-reason">Emergency Reason</label>
          <select
            id="err-filter-reason"
            className="err-filter-select"
            value={reasonFilter}
            onChange={(e) => setReasonFilter(e.target.value)}
          >
            <option value="">All Reasons</option>
            {uniqueReasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {/* Route Filter */}
        <div className="err-filter-field">
          <label htmlFor="err-filter-route">Route</label>
          <select
            id="err-filter-route"
            className="err-filter-select"
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
          >
            <option value="">All Routes</option>
            {uniqueRoutes.map((rt) => (
              <option key={rt} value={rt}>
                Route #{rt}
              </option>
            ))}
          </select>
        </div>

        {/* Date Filter */}
        <div className="err-filter-field">
          <label htmlFor="err-filter-date">Date</label>
          <input
            id="err-filter-date"
            type="date"
            className="err-filter-input"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
        </div>

        {/* Search */}
        <div className="err-filter-field search-field">
          <label htmlFor="err-filter-search">Search</label>
          <div className="err-search-wrap">
            <Search size={14} className="search-icon" />
            <input
              id="err-filter-search"
              type="text"
              placeholder="Search ID, Driver, Bus, Location..."
              className="err-filter-input with-icon"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
            />
          </div>
        </div>

        {/* Reset Action */}
        <div className="err-filter-actions">
          <button
            type="button"
            className={`err-btn-reset ${hasActiveFilters ? "active" : ""}`}
            onClick={handleResetFilters}
            disabled={!hasActiveFilters}
            title={hasActiveFilters ? "Clear all active filters" : "No filters active"}
          >
            <RotateCcw size={13} />
            <span>Reset Filters</span>
          </button>
        </div>
      </div>

      {/* Emergency Requests Table */}
      <div className="err-table-wrapper">
        <table className="err-table">
          <thead>
            <tr>
              <th className="col-id">REQUEST ID</th>
              <th className="col-driver">DRIVER</th>
              <th className="col-bus">VEHICLE</th>
              <th className="col-route">CURRENT ROUTE</th>
              <th className="col-reason">EMERGENCY REASON</th>
              <th className="col-time">SUBMITTED TIME</th>
              <th className="col-status">STATUS</th>
              <th className="col-actions">ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="8" className="err-table-empty">
                  <Loader2 size={24} className="err-spin" style={{ color: "#0f2744", marginBottom: "6px" }} />
                  <p style={{ margin: 0, fontWeight: 600 }}>Loading emergency route requests...</p>
                </td>
              </tr>
            ) : paginatedRequests.length === 0 ? (
              <tr>
                <td colSpan="8" className="err-table-empty">
                  <CheckCircle2 size={32} style={{ color: "#16a34a", marginBottom: "6px" }} />
                  <p style={{ margin: 0, fontWeight: 700, color: "#1e293b", fontSize: "0.95rem" }}>
                    No Emergency Requests Found
                  </p>
                  <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: "0.82rem" }}>
                    {hasActiveFilters
                      ? "No emergency requests match your active filter criteria."
                      : "There are currently no emergency route deviation requests."}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      className="err-btn-reset inline"
                      onClick={handleResetFilters}
                      style={{ marginTop: "10px" }}
                    >
                      Clear Active Filters
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              paginatedRequests.map((req) => {
                const isPending = req.status === "Pending";
                const isApproved = req.status === "Approved";
                const isRejected = req.status === "Rejected";
                const isCompleted = req.status === "Completed";

                return (
                  <tr
                    key={req.id || req.request_id}
                    className={isPending ? "row-urgent" : ""}
                    onClick={() => handleOpenReviewModal(req)}
                    style={{ cursor: "pointer" }}
                  >
                    {/* Request ID */}
                    <td>
                      <div className="err-req-id-wrap">
                        {isPending && <span className="urgent-indicator-dot" />}
                        <strong className="err-req-id-text">{req.request_id}</strong>
                      </div>
                    </td>

                    {/* Driver Name & Code */}
                    <td>
                      <div className="err-driver-cell">
                        <strong className="err-driver-name">{req.driver_name || "Assigned Driver"}</strong>
                        <span className="err-driver-code">ID: {req.driver_id}</span>
                      </div>
                    </td>

                    {/* Vehicle ID */}
                    <td>
                      <span className="err-bus-badge">
                        <Bus size={12} />
                        <span>Bus #{req.vehicle_id}</span>
                      </span>
                    </td>

                    {/* Current Route */}
                    <td>
                      <div className="err-route-cell">
                        <strong className="err-route-id">Route #{req.original_route_id}</strong>
                        <span className="err-route-name">{req.original_route_name || "Assigned Route"}</span>
                      </div>
                    </td>

                    {/* Emergency Reason */}
                    <td>
                      <span className="err-reason-chip">
                        <AlertTriangle size={11} className="text-red" />
                        <span>{req.emergency_reason}</span>
                      </span>
                    </td>

                    {/* Submitted Time */}
                    <td>
                      <div className="err-time-cell">
                        <span className="time-primary">
                          {new Date(req.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        <span className="time-date">
                          {new Date(req.created_at).toLocaleDateString([], { month: "short", day: "numeric" })}
                        </span>
                      </div>
                    </td>

                    {/* Status */}
                    <td>
                      <span className={`err-status-pill ${req.status.toLowerCase()}`}>
                        {isPending && <Clock size={11} className="pulse-icon" />}
                        {isApproved && <Check size={11} />}
                        {isRejected && <X size={11} />}
                        {isCompleted && <CheckCheck size={11} />}
                        <span>{req.status}</span>
                      </span>
                    </td>

                    {/* Actions */}
                    <td>
                      <div
                        className="err-actions-cell"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className={`btn-table-action ${isPending ? "btn-urgent-review" : "btn-view"}`}
                          onClick={() => handleOpenReviewModal(req)}
                          title={isPending ? "Review and authorize request" : "View request details"}
                        >
                          {isPending ? (
                            <>
                              <FileCheck2 size={13} />
                              <span>Review & Decide</span>
                            </>
                          ) : (
                            <>
                              <Eye size={13} />
                              <span>View Details</span>
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="err-pagination-bar">
          <span className="err-pagination-info">
            Showing Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong> (
            <strong>{filteredRequests.length}</strong> matching requests)
          </span>

          <div className="err-pagination-controls">
            <button
              type="button"
              className="err-page-nav-btn"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
            >
              <ChevronLeft size={14} />
              <span>Previous</span>
            </button>

            {Array.from({ length: totalPages }, (_, idx) => (
              <button
                key={idx + 1}
                type="button"
                className={`err-page-num-btn ${currentPage === idx + 1 ? "active" : ""}`}
                onClick={() => setCurrentPage(idx + 1)}
              >
                {idx + 1}
              </button>
            ))}

            <button
              type="button"
              className="err-page-nav-btn"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          INTERACTIVE REVIEW & EVALUATION MODAL (Sections C & E)
          ===================================================================== */}
      {activeModalRequest && (
        <div className="err-modal-backdrop" onClick={handleCloseReviewModal}>
          <div className="err-review-dialog" onClick={(e) => e.stopPropagation()}>
            {/* Modal Top Header */}
            <div className="err-dialog-header">
              <div className="dialog-header-left">
                <span className="dialog-req-chip">{activeModalRequest.request_id}</span>
                <span className={`err-status-pill ${activeModalRequest.status.toLowerCase()}`}>
                  <span>{activeModalRequest.status}</span>
                </span>
                {activeModalRequest.status === "Pending" && (
                  <span className="dialog-urgent-pill">🚨 Action Required</span>
                )}
              </div>
              <button
                type="button"
                className="err-close-btn"
                onClick={handleCloseReviewModal}
                disabled={submittingReview}
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Scrollable Content */}
            <div className="err-dialog-body">
              {/* Review Error Banner */}
              {reviewError && (
                <div className="err-dialog-alert" role="alert">
                  <AlertCircle size={16} />
                  <span>{reviewError}</span>
                </div>
              )}

              {/* Trip & Driver Information Strip */}
              <div className="dialog-meta-strip">
                <div className="meta-strip-item">
                  <span className="strip-label">Driver</span>
                  <strong className="strip-value">
                    {activeModalRequest.driver_name} ({activeModalRequest.driver_id})
                  </strong>
                </div>

                <div className="meta-strip-item">
                  <span className="strip-label">Vehicle</span>
                  <strong className="strip-value">Bus #{activeModalRequest.vehicle_id}</strong>
                </div>

                <div className="meta-strip-item">
                  <span className="strip-label">Current Route</span>
                  <strong className="strip-value">
                    Route #{activeModalRequest.original_route_id} - {activeModalRequest.original_route_name || "Campus Route"}
                  </strong>
                </div>

                <div className="meta-strip-item">
                  <span className="strip-label">Submitted At</span>
                  <strong className="strip-value">
                    {new Date(activeModalRequest.created_at).toLocaleString()}
                  </strong>
                </div>
              </div>

              {/* Incident & Location Section */}
              <div className="dialog-info-card">
                <h4 className="info-card-heading">
                  <AlertTriangle size={16} className="text-red" />
                  <span>Incident & Location Assessment</span>
                </h4>

                <div className="info-card-grid">
                  <div className="info-grid-block">
                    <span className="block-label">Emergency Reason</span>
                    <strong className="block-val text-red">{activeModalRequest.emergency_reason}</strong>
                  </div>

                  <div className="info-grid-block">
                    <span className="block-label">Current Location Reported</span>
                    <strong className="block-val">
                      <MapPin size={13} style={{ display: "inline", marginRight: "4px" }} />
                      {activeModalRequest.current_location}
                    </strong>
                  </div>
                </div>

                <div className="detour-proposal-box">
                  <span className="proposal-title">Driver's Proposed Alternative Detour / Road:</span>
                  <p className="proposal-text">{activeModalRequest.proposed_route}</p>
                </div>

                <div className="explanation-box">
                  <span className="explanation-title">Detailed Road Condition & Explanation:</span>
                  <p className="explanation-text">{activeModalRequest.description}</p>
                </div>

                {/* Supporting Attachment Viewer */}
                {activeModalRequest.attachment ? (
                  <div className="attachment-viewer-strip">
                    <img
                      src={activeModalRequest.attachment}
                      alt="Supporting proof"
                      className="viewer-thumb"
                      onClick={() => setPreviewAttachment(activeModalRequest.attachment)}
                    />
                    <div className="viewer-meta">
                      <strong>Photo Evidence Submitted</strong>
                      <span>Click thumbnail to inspect full photograph</span>
                    </div>
                    <button
                      type="button"
                      className="err-btn-view-evidence"
                      onClick={() => setPreviewAttachment(activeModalRequest.attachment)}
                    >
                      <Eye size={13} />
                      <span>View Full Image</span>
                    </button>
                  </div>
                ) : (
                  <p className="no-attachment-note">No supporting photo attached by driver.</p>
                )}
              </div>

              {/* Current Decision State or Previous Decision History */}
              {activeModalRequest.status !== "Pending" && (
                <div className="previous-decision-box">
                  <div className="decision-top-meta">
                    <h4>Administrative Decision on Record: {activeModalRequest.status}</h4>
                    {activeModalRequest.reviewed_at && (
                      <span>
                        Reviewed on {new Date(activeModalRequest.reviewed_at).toLocaleString()} by{" "}
                        {activeModalRequest.reviewed_by || "Transport Admin"}
                      </span>
                    )}
                  </div>
                  {activeModalRequest.admin_remarks && (
                    <div className="decision-remarks-show">
                      <span className="label">Admin Remarks:</span>
                      <p>{activeModalRequest.admin_remarks}</p>
                    </div>
                  )}
                  {activeModalRequest.suggested_route && (
                    <div className="decision-suggested-route-show">
                      <span className="label">Authorized Alternate Route:</span>
                      <p>{activeModalRequest.suggested_route}</p>
                    </div>
                  )}
                  {activeModalRequest.status === "Approved" && (
                    <div style={{ marginTop: "10px", display: "flex", justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className="btn-mark-completed-admin"
                        onClick={() => handleAdminMarkCompleted(activeModalRequest.id)}
                      >
                        <CheckCheck size={14} />
                        <span>Confirm Deviation Completed & Revert to Base Route</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Administrative Actions Form (Always allows updating decision or initial approval) */}
              <div className="dialog-action-card">
                <h4 className="info-card-heading">
                  <ShieldAlert size={16} />
                  <span>
                    {activeModalRequest.status === "Pending"
                      ? "Administrative Decision & Action"
                      : "Modify / Update Decision"}
                  </span>
                </h4>

                {/* 3 Decision Option Tabs */}
                <div className="decision-mode-tabs">
                  <button
                    type="button"
                    className={`decision-tab-btn btn-approve ${decisionMode === "Approve" ? "active" : ""}`}
                    onClick={() => {
                      setDecisionMode("Approve");
                      setReviewError("");
                    }}
                  >
                    <Check size={16} />
                    <span>Approve Proposed Route</span>
                  </button>

                  <button
                    type="button"
                    className={`decision-tab-btn btn-suggest ${decisionMode === "Suggest" ? "active" : ""}`}
                    onClick={() => {
                      setDecisionMode("Suggest");
                      setReviewError("");
                    }}
                  >
                    <CornerDownRight size={16} />
                    <span>Suggest Alternative Route</span>
                  </button>

                  <button
                    type="button"
                    className={`decision-tab-btn btn-reject ${decisionMode === "Reject" ? "active" : ""}`}
                    onClick={() => {
                      setDecisionMode("Reject");
                      setReviewError("");
                    }}
                  >
                    <X size={16} />
                    <span>Reject Request</span>
                  </button>
                </div>

                {/* Suggest Alternative Route Fields */}
                {decisionMode === "Suggest" && (
                  <div className="suggest-alternative-section">
                    <div className="dialog-field-group">
                      <label htmlFor="selectAltRoute">Select Alternate Route Master (Optional):</label>
                      <select
                        id="selectAltRoute"
                        className="err-dialog-control"
                        value={selectedAltRouteId}
                        onChange={(e) => setSelectedAltRouteId(e.target.value)}
                      >
                        <option value="">-- Custom Detour Instructions / No Direct Master Route --</option>
                        {routesList.map((r) => (
                          <option key={r.routeid} value={r.routeid}>
                            Route #{r.routeid} - {r.routename} ({r.city})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="dialog-field-group">
                      <label htmlFor="suggestedRouteDetails">
                        Alternative Route / Detour Instructions for Driver:
                      </label>
                      <textarea
                        id="suggestedRouteDetails"
                        rows="2"
                        className="err-dialog-control"
                        placeholder="e.g. Do not use Bypass NH-7. Instead, divert via Old NH-7 through Kovilpatti Town and rejoin route at Stage 4..."
                        value={suggestedRouteInput}
                        onChange={(e) => setSuggestedRouteInput(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {/* Admin Remarks */}
                <div className="dialog-field-group">
                  <label htmlFor="adminRemarksInput">
                    Admin Remarks & Guidance{" "}
                    {decisionMode === "Reject" ? (
                      <span className="req-star">* (Mandatory for rejection)</span>
                    ) : (
                      "(Optional)"
                    )}
                  </label>
                  <textarea
                    id="adminRemarksInput"
                    rows="3"
                    className="err-dialog-control"
                    placeholder={
                      decisionMode === "Reject"
                        ? "State clear reasons why the route change cannot be approved (e.g. Alternative roads are safe, stay on current road until clearance)..."
                        : "Enter guidance, speed advisories, or safety remarks for the driver..."
                    }
                    value={adminRemarks}
                    onChange={(e) => {
                      setAdminRemarks(e.target.value);
                      if (reviewError) setReviewError("");
                    }}
                    required={decisionMode === "Reject"}
                  />
                </div>

                {/* Route Management Integration Checkbox */}
                {(decisionMode === "Approve" || decisionMode === "Suggest") && selectedAltRouteId && (
                  <div className="route-integration-checkbox">
                    <input
                      id="applyRouteChangeCb"
                      type="checkbox"
                      checked={applyRouteChange}
                      onChange={(e) => setApplyRouteChange(e.target.checked)}
                    />
                    <label htmlFor="applyRouteChangeCb">
                      Apply Route #{selectedAltRouteId} to Vehicle #{activeModalRequest.vehicle_id} in Route Master
                      (Preserves original Route #{activeModalRequest.original_route_id} in audit log)
                    </label>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Actions Footer */}
            <div className="err-dialog-footer">
              <button
                type="button"
                className="err-btn-cancel"
                onClick={handleCloseReviewModal}
                disabled={submittingReview}
              >
                Cancel
              </button>

              <button
                type="button"
                className={`err-btn-submit-decision ${decisionMode === "Reject" ? "btn-submit-reject" : "btn-submit-approve"}`}
                onClick={handleSubmitDecision}
                disabled={submittingReview}
              >
                {submittingReview ? (
                  <>
                    <Loader2 size={16} className="err-spin" />
                    <span>Broadcasting Decision...</span>
                  </>
                ) : (
                  <>
                    <Check size={16} />
                    <span>
                      {decisionMode === "Reject"
                        ? "Confirm Rejection"
                        : decisionMode === "Suggest"
                        ? "Authorize Alternative Route"
                        : "Authorize Proposed Route"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmergencyRouteRequests;
