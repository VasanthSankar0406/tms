import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { io } from "socket.io-client";
import {
  RotateCcw,
  FileText,
  Calendar,
  Clock,
  Bus,
  User,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Check,
  X,
  ArrowLeft,
  MessageSquare,
  Send,
  HelpCircle,
  AlertTriangle,
  PhoneCall,
  MapPin,
  Route as RouteIcon,
  Navigation,
  ShieldAlert,
  Image as ImageIcon,
  CheckCheck
} from "lucide-react";
import { exportDriverQueriesToPDF } from "../ReportGenerator";
import { API_URL } from "../../config";
import "../../styles/DriverQuery.css";

const EMERGENCY_REASONS = [
  "Road Closure / Blockage",
  "Severe Traffic Congestion",
  "Accident on Route",
  "Flooding / Waterlogging",
  "Road Construction / Diversion",
  "Vehicle Mechanical Issue",
  "Other Emergency"
];

const DriverQuery = () => {
  const navigate = useNavigate();

  // Mode & Loading States
  const [isDriver, setIsDriver] = useState(false);
  const [driverStaffCode, setDriverStaffCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Queries Data (General Query)
  const [queries, setQueries] = useState([]);
  const [driverQueries, setDriverQueries] = useState([]);
  const [queryText, setQueryText] = useState("");
  const [submitLoading, setSubmitLoading] = useState(false);
  const [driverTab, setDriverTab] = useState("submit"); // 'submit' or 'history'

  // NEW: Assistance Type Option ('general' vs 'emergency')
  const [assistanceType, setAssistanceType] = useState("general");
  const [emergencyTab, setEmergencyTab] = useState("submit"); // 'submit' or 'history'

  // Driver Assigned Trip & Vehicle Data
  const [assignedTrip, setAssignedTrip] = useState(null);
  const [loadingTrip, setLoadingTrip] = useState(false);

  // Emergency Form State
  const [emergencyForm, setEmergencyForm] = useState({
    emergency_reason: "",
    current_location: "",
    proposed_route: "",
    description: "",
    attachment: null,
    attachmentPreview: null
  });
  const [emergencySubmitLoading, setEmergencySubmitLoading] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);

  // Driver Emergency Route Requests History
  const [driverEmergencyRequests, setDriverEmergencyRequests] = useState([]);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [previewImageModal, setPreviewImageModal] = useState(null);

  // Admin Filter States
  const [staffCodeFilter, setStaffCodeFilter] = useState("");
  const [staffNameFilter, setStaffNameFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Pagination for Admin View (Fixed 3 cards per page)
  const itemsPerPage = 3;
  const [currentPage, setCurrentPage] = useState(1);

  // Resolve Confirmation Dialog State
  const [queryToResolve, setQueryToResolve] = useState(null);
  const [isResolving, setIsResolving] = useState(false);

  // 3-Second Auto-Dismissing Flash Card Notification
  const [flashCard, setFlashCard] = useState(null);
  const flashTimerRef = useRef(null);

  const showFlash = (message, type = "success", title = "") => {
    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
    }
    const defaultTitle = type === "success" ? "Success" : type === "danger" ? "Error" : "Notice";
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

  // Fetch Driver Assigned Trip Details
  const fetchAssignedTrip = async (vehicleId, staffcode) => {
    try {
      setLoadingTrip(true);
      const res = await axios.get(`${API_URL}/api/driver-assigned-trip/${vehicleId || staffcode}`);
      if (res.data?.success && res.data.data) {
        setAssignedTrip(res.data.data);
      }
    } catch (err) {
      console.warn("Could not fetch assigned trip data:", err);
    } finally {
      setLoadingTrip(false);
    }
  };

  // Fetch Driver Emergency Requests History
  const fetchDriverEmergencyRequests = useCallback(async (staffcode) => {
    if (!staffcode) return;
    try {
      const res = await axios.get(`${API_URL}/api/emergency-route-requests/driver/${staffcode}`);
      if (res.data?.success) {
        setDriverEmergencyRequests(Array.isArray(res.data.data) ? res.data.data : []);
      }
    } catch (err) {
      console.warn("Error fetching emergency requests for driver:", err);
    }
  }, []);

  // Fetch all queries (Admin)
  const fetchAllQueries = async () => {
    try {
      setIsRefreshing(true);
      const response = await axios.get(`${API_URL}/getDriverQueries`);
      setQueries(Array.isArray(response.data) ? response.data : []);
    } catch (err) {
      console.error("Error fetching driver queries:", err);
      showFlash("Failed to fetch driver queries from server.", "danger", "Connection Error");
    } finally {
      setIsRefreshing(false);
    }
  };

  // Initialize
  useEffect(() => {
    const initialize = async () => {
      try {
        const vehicleId = localStorage.getItem("vehicleId");
        const isDriverUser = Boolean(vehicleId);
        setIsDriver(isDriverUser);

        if (!isDriverUser) {
          // Admin View: Fetch all driver queries
          await fetchAllQueries();
        } else {
          // Driver View: Fetch queries submitted by this driver
          const driverResponse = await axios.get(`${API_URL}/api/driver/${vehicleId}`);
          const staffcode = driverResponse.data?.staffcode || localStorage.getItem("staffcode");
          setDriverStaffCode(staffcode);

          // Fetch General Queries
          if (staffcode) {
            const queryResponse = await axios.get(`${API_URL}/getDriverQueriesByStaffcode/${staffcode}`);
            setDriverQueries(Array.isArray(queryResponse.data) ? queryResponse.data : []);
          }

          // Fetch Trip & Emergency Data
          await fetchAssignedTrip(vehicleId, staffcode);
          await fetchDriverEmergencyRequests(staffcode || vehicleId);
        }
      } catch (err) {
        console.error("Initialization error:", err);
        setError("Failed to initialize driver assistance. Please try again.");
      } finally {
        setLoading(false);
      }
    };

    initialize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchDriverEmergencyRequests]);

  // Socket.IO real-time notification listener
  useEffect(() => {
    let socket;
    try {
      socket = io(API_URL, { transports: ["websocket", "polling"], timeout: 5000 });
      socket.on("emergencyRouteRequestUpdated", (data) => {
        const vehicleId = localStorage.getItem("vehicleId");
        const staffcode = localStorage.getItem("staffcode") || driverStaffCode;
        if (
          String(data.vehicle_id) === String(vehicleId) ||
          String(data.driver_id) === String(staffcode)
        ) {
          showFlash(
            `Your Emergency Route Request (${data.request_id}) status was updated to "${data.status}".`,
            data.status === "Approved" ? "success" : "danger",
            "Emergency Request Update"
          );
          fetchDriverEmergencyRequests(staffcode || vehicleId);
        }
      });
    } catch (err) {
      console.warn("Socket connection failed:", err);
    }

    return () => {
      if (socket) socket.disconnect();
    };
  }, [driverStaffCode, fetchDriverEmergencyRequests]);

  // Driver Submission Handler for General Query
  const handleDriverSubmit = async (e) => {
    e.preventDefault();
    if (!queryText.trim()) {
      showFlash("Please provide your query message before submitting.", "danger", "Required Field");
      return;
    }

    setSubmitLoading(true);
    try {
      const vehicleId = localStorage.getItem("vehicleId");
      let staffcode = driverStaffCode;

      if (!staffcode) {
        const driverResponse = await axios.get(`${API_URL}/api/driver/${vehicleId}`);
        staffcode = driverResponse.data?.staffcode;
        setDriverStaffCode(staffcode);
      }

      const response = await axios.post(`${API_URL}/submitDriverQuery`, {
        staffcode,
        queryText: queryText.trim()
      });

      if (response.data.success) {
        showFlash("Your query has been submitted to transport administration.", "success", "Query Submitted");
        setQueryText("");

        // Refresh driver's query history
        const refreshed = await axios.get(`${API_URL}/getDriverQueriesByStaffcode/${staffcode}`);
        setDriverQueries(Array.isArray(refreshed.data) ? refreshed.data : []);
        setDriverTab("history");
      } else {
        showFlash(response.data.message || "Failed to submit query.", "danger");
      }
    } catch (err) {
      console.error("Error submitting query:", err);
      showFlash("Failed to submit query. Please try again.", "danger", "Submission Error");
    } finally {
      setSubmitLoading(false);
    }
  };

  // GPS Autofill Handler for Emergency Form
  const handleGetGPS = () => {
    if (!navigator.geolocation) {
      showFlash("Geolocation is not supported by your device browser.", "notice");
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const coordsText = `Lat: ${latitude.toFixed(5)}, Lng: ${longitude.toFixed(5)}`;
        setEmergencyForm((prev) => ({
          ...prev,
          current_location: prev.current_location ? `${prev.current_location} (${coordsText})` : coordsText
        }));
        setGpsLoading(false);
        showFlash("Current GPS coordinates retrieved.", "success", "Location Detected");
      },
      (err) => {
        console.warn("Geolocation error:", err);
        setGpsLoading(false);
        showFlash("Unable to detect GPS automatically. Please type your location manually.", "notice");
      },
      { timeout: 7000, enableHighAccuracy: true }
    );
  };

  // Driver Submission Handler for Emergency Route Change Request
  const handleEmergencySubmit = async (e) => {
    e.preventDefault();

    // Validation
    if (!emergencyForm.emergency_reason || !emergencyForm.emergency_reason.trim()) {
      showFlash("Please enter the Emergency Reason.", "danger", "Mandatory Field");
      return;
    }
    if (!emergencyForm.current_location.trim()) {
      showFlash("Please specify your Current Location.", "danger", "Mandatory Field");
      return;
    }
    if (!emergencyForm.proposed_route.trim()) {
      showFlash("Please provide Proposed Alternative Route / Road.", "danger", "Mandatory Field");
      return;
    }
    if (!emergencyForm.description.trim()) {
      showFlash("Please enter a Detailed Explanation of the situation.", "danger", "Mandatory Field");
      return;
    }

    setEmergencySubmitLoading(true);
    try {
      const vehicleId = localStorage.getItem("vehicleId") || assignedTrip?.vehicleid;
      const staffcode = driverStaffCode || assignedTrip?.staffcode;

      const payload = {
        driver_id: staffcode || "D001",
        driver_name: assignedTrip?.staffname || "Assigned Driver",
        vehicle_id: vehicleId || "1",
        original_route_id: assignedTrip?.routeid || "1",
        original_route_name: assignedTrip?.routename || "Assigned Route",
        emergency_reason: emergencyForm.emergency_reason,
        current_location: emergencyForm.current_location.trim(),
        proposed_route: emergencyForm.proposed_route.trim(),
        description: emergencyForm.description.trim(),
        attachment: emergencyForm.attachment
      };

      const res = await axios.post(`${API_URL}/api/emergency-route-request`, payload);

      if (res.data?.success) {
        showFlash(
          res.data.message || "Emergency request submitted to Transport Control!",
          "success",
          "Emergency Alert Dispatched"
        );
        // Reset form
        setEmergencyForm({
          emergency_reason: "",
          current_location: "",
          proposed_route: "",
          description: "",
          attachment: null,
          attachmentPreview: null
        });

        // Refresh driver's emergency request history and switch to history tab
        await fetchDriverEmergencyRequests(staffcode || vehicleId);
        setEmergencyTab("history");
      } else {
        showFlash(res.data?.message || "Failed to submit request.", "danger");
      }
    } catch (err) {
      console.error("Emergency submit error:", err);
      const msg = err.response?.data?.message || "Failed to submit emergency route request.";
      showFlash(msg, "danger", "Emergency Error");
    } finally {
      setEmergencySubmitLoading(false);
    }
  };

  // Driver Acknowledges Admin Decision
  const handleAcknowledgeEmergency = async (reqId) => {
    setActionLoadingId(reqId);
    try {
      await axios.put(`${API_URL}/api/emergency-route-request/${reqId}/acknowledge`);
      showFlash("Administrative decision acknowledged.", "success");
      const staffcode = driverStaffCode || localStorage.getItem("vehicleId");
      await fetchDriverEmergencyRequests(staffcode);
    } catch (err) {
      console.error("Acknowledge error:", err);
      showFlash("Failed to record acknowledgement.", "danger");
    } finally {
      setActionLoadingId(null);
    }
  };

  // Driver Confirms Completion of Route Detour
  const handleCompleteEmergency = async (reqId) => {
    setActionLoadingId(reqId);
    try {
      await axios.put(`${API_URL}/api/emergency-route-request/${reqId}/complete`, {
        restore_original_route: true
      });
      showFlash("Emergency route detour confirmed as completed.", "success", "Trip Completed");
      const staffcode = driverStaffCode || localStorage.getItem("vehicleId");
      await fetchDriverEmergencyRequests(staffcode);
    } catch (err) {
      console.error("Complete error:", err);
      showFlash("Failed to mark emergency route as completed.", "danger");
    } finally {
      setActionLoadingId(null);
    }
  };

  // Resolve Handler (Admin General Queries)
  const handleConfirmResolve = async () => {
    if (!queryToResolve) return;

    setIsResolving(true);
    try {
      const response = await axios.put(`${API_URL}/updateDriverQueryStatus/${queryToResolve.id}`, {
        status: "resolved"
      });

      if (response.data.success) {
        showFlash(
          `Query from ${queryToResolve.staffname || queryToResolve.staffcode} marked as resolved.`,
          "success",
          "Query Resolved"
        );
        setQueries((prev) =>
          prev.map((q) => (q.id === queryToResolve.id ? { ...q, status: "resolved" } : q))
        );
        setQueryToResolve(null);
      } else {
        showFlash(response.data.message || "Failed to update query status.", "danger");
      }
    } catch (err) {
      console.error("Error resolving query:", err);
      showFlash("Failed to resolve driver query. Please try again.", "danger", "Update Error");
    } finally {
      setIsResolving(false);
    }
  };

  // Filter options for Admin
  const uniqueStaffCodes = useMemo(() => {
    return Array.from(new Set(queries.map((q) => q.staffcode).filter(Boolean))).sort();
  }, [queries]);

  const uniqueStaffNames = useMemo(() => {
    return Array.from(new Set(queries.map((q) => q.staffname).filter(Boolean))).sort();
  }, [queries]);

  // Filter queries (Admin)
  const filteredQueries = useMemo(() => {
    return queries.filter((q) => {
      const matchCode = staffCodeFilter === "" || q.staffcode === staffCodeFilter;
      const matchName = staffNameFilter === "" || q.staffname === staffNameFilter;
      const matchStatus =
        statusFilter === "" || (q.status || "pending").toLowerCase() === statusFilter.toLowerCase();
      return matchCode && matchName && matchStatus;
    });
  }, [queries, staffCodeFilter, staffNameFilter, statusFilter]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [staffCodeFilter, staffNameFilter, statusFilter]);

  // Paginated queries
  const totalPages = Math.max(1, Math.ceil(filteredQueries.length / itemsPerPage));
  const paginatedQueries = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredQueries.slice(start, start + itemsPerPage);
  }, [filteredQueries, currentPage, itemsPerPage]);

  const isFiltersActive = staffCodeFilter !== "" || staffNameFilter !== "" || statusFilter !== "";

  const handleClearFilters = () => {
    setStaffCodeFilter("");
    setStaffNameFilter("");
    setStatusFilter("");
    setCurrentPage(1);
  };

  // Stats calculation (Admin)
  const stats = useMemo(() => {
    const total = queries.length;
    const pending = queries.filter((q) => (q.status || "pending").toLowerCase() === "pending").length;
    const resolved = queries.filter((q) => (q.status || "").toLowerCase() === "resolved").length;
    return { total, pending, resolved };
  }, [queries]);

  // Pending emergency count for badge
  const pendingEmergencyCount = useMemo(() => {
    return driverEmergencyRequests.filter((r) => r.status === "Pending").length;
  }, [driverEmergencyRequests]);

  // Loading Screen
  if (loading) {
    return (
      <div className="driver-unified-loading">
        <Loader2 className="spinner" size={32} />
        <span>Loading Driver Assistance & Queries...</span>
      </div>
    );
  }

  // Error Screen
  if (error && !queries.length && !driverQueries.length) {
    return (
      <div className="driver-unified-error">
        <AlertCircle size={36} color="#dc2626" />
        <h3>Failed to Load Data</h3>
        <p>{error}</p>
        <button
          className="driver-btn-secondary"
          onClick={() => window.location.reload()}
          style={{ marginTop: "14px" }}
        >
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="unified-driver-page">
      {/* Flash Notification */}
      {flashCard && (
        <div className={`driver-flash-card ${flashCard.type}`} role="alert">
          <div className="flash-card-indicator" />
          <div className="flash-card-content">
            <div className="flash-card-header">
              <span className="flash-card-title">{flashCard.title}</span>
              <button
                type="button"
                className="flash-card-dismiss"
                onClick={() => setFlashCard(null)}
                aria-label="Close notification"
              >
                <X size={14} />
              </button>
            </div>
            <p className="flash-card-message">{flashCard.message}</p>
          </div>
        </div>
      )}

      {/* Modal: View Full Attachment */}
      {previewImageModal && (
        <div className="driver-modal-backdrop" onClick={() => setPreviewImageModal(null)}>
          <div className="driver-image-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Supporting Attachment Evidence</h3>
              <button
                type="button"
                className="close-btn"
                onClick={() => setPreviewImageModal(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <img src={previewImageModal} alt="Emergency Supporting Document" className="full-preview-img" />
            </div>
          </div>
        </div>
      )}

      {/* Driver View */}
      {isDriver ? (
        <div className="driver-portal-submission-wrap">
          {/* Topbar */}
          <div className="driver-dashboard-content-topbar" style={{ width: "100%", marginBottom: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <button
                type="button"
                className="back-btn"
                onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/driver-dashboard"))}
                title="Back to Dashboard"
                aria-label="Back to Dashboard"
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <p className="driver-dashboard-content-eyebrow">Driver Assistance Center</p>
                <h2>Driver Assistance & Queries</h2>
              </div>
            </div>
          </div>

          {/* Option Selector: 1. General Query vs 2. Emergency Route Change */}
          <div className="driver-assistance-type-selector">
            <button
              type="button"
              className={`assistance-type-card ${assistanceType === "general" ? "active" : ""}`}
              onClick={() => setAssistanceType("general")}
            >
              <div className="type-icon general-icon">
                <MessageSquare size={22} />
              </div>
              <div className="type-meta">
                <h3 className="type-title">General Query</h3>
                <p className="type-desc">Inquiries, maintenance feedback, general requests</p>
              </div>
            </button>

            <button
              type="button"
              className={`assistance-type-card emergency-card ${assistanceType === "emergency" ? "active" : ""}`}
              onClick={() => setAssistanceType("emergency")}
            >
              <div className="type-icon emergency-icon">
                <AlertTriangle size={22} />
              </div>
              <div className="type-meta">
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <h3 className="type-title">Emergency Route Change</h3>
                  <span className="emergency-urgent-badge">High Priority</span>
                </div>
                <p className="type-desc">Road blocks, accidents, floods, immediate route detours</p>
              </div>
            </button>
          </div>

          {/* ===================================================================
              SECTION 1: GENERAL QUERY (Existing Functionality Preserved)
              =================================================================== */}
          {assistanceType === "general" && (
            <>
              <div className="driver-portal-nav-bar">
                <div className="driver-portal-tabs" style={{ marginLeft: "auto" }}>
                  <button
                    type="button"
                    className={`driver-tab-btn ${driverTab === "submit" ? "active" : ""}`}
                    onClick={() => setDriverTab("submit")}
                  >
                    <Send size={15} />
                    <span>Submit Query</span>
                  </button>
                  <button
                    type="button"
                    className={`driver-tab-btn ${driverTab === "history" ? "active" : ""}`}
                    onClick={() => setDriverTab("history")}
                  >
                    <MessageSquare size={15} />
                    <span>My Queries ({driverQueries.length})</span>
                  </button>
                </div>
              </div>

              {driverTab === "submit" ? (
                <div className="driver-portal-form-card">
                  <div className="portal-form-header">
                    <h2>Submit General Query</h2>
                    <p>Have an inquiry, vehicle issue, route question, or assistance request? Submit your query to transport dispatch below.</p>
                  </div>

                  <form onSubmit={handleDriverSubmit} className="driver-query-portal-form">
                    <div className="driver-form-group">
                      <label htmlFor="portalQueryText">
                        Your Query / Message <span className="req-star">*</span>
                      </label>
                      <textarea
                        id="portalQueryText"
                        rows="5"
                        className="driver-form-control driver-textarea"
                        placeholder="Enter detailed description of your query, issue, or question..."
                        value={queryText}
                        onChange={(e) => setQueryText(e.target.value)}
                        required
                      />
                      <span className="driver-field-hint">
                        {queryText.length} characters entered. Keep your message clear and specific.
                      </span>
                    </div>

                    <div className="portal-form-actions">
                      <button
                        type="submit"
                        className="driver-btn-primary driver-btn-submit"
                        disabled={submitLoading || !queryText.trim()}
                      >
                        {submitLoading ? (
                          <>
                            <Loader2 size={16} className="spinner" />
                            <span>Submitting...</span>
                          </>
                        ) : (
                          <>
                            <Send size={16} />
                            <span>Submit Query</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <div className="driver-portal-history-card">
                  <div className="portal-form-header">
                    <h2>Your Query History</h2>
                    <p>Track the real-time status of your queries submitted to management.</p>
                  </div>

                  {driverQueries.length === 0 ? (
                    <div className="driver-empty-state">
                      <HelpCircle size={40} className="empty-icon" />
                      <h4>No Queries Submitted</h4>
                      <p>You have not submitted any queries yet.</p>
                      <button
                        type="button"
                        className="driver-btn-primary"
                        onClick={() => setDriverTab("submit")}
                        style={{ marginTop: "12px" }}
                      >
                        Submit a Query
                      </button>
                    </div>
                  ) : (
                    <div className="driver-queries-history-list">
                      {driverQueries.map((item) => {
                        const isPending = (item.status || "pending").toLowerCase() === "pending";
                        return (
                          <div key={item.id} className="driver-history-query-card">
                            <div className="history-query-top">
                              <span className={`status-pill ${isPending ? "status-pending" : "status-approved"}`}>
                                {isPending ? (
                                  <>
                                    <Clock size={12} />
                                    <span>Pending</span>
                                  </>
                                ) : (
                                  <>
                                    <Check size={12} />
                                    <span>Resolved</span>
                                  </>
                                )}
                              </span>
                              <span className="history-query-date">
                                <Calendar size={13} />
                                {item.submitted_at ? new Date(item.submitted_at).toLocaleString() : "Recently"}
                              </span>
                            </div>
                            <div className="history-query-body">
                              <p className="history-query-text">{item.query_text}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* ===================================================================
              SECTION 2: EMERGENCY ROUTE CHANGE (New Dedicated Module)
              =================================================================== */}
          {assistanceType === "emergency" && (
            <div className="driver-emergency-portal-wrap">
              {/* Emergency Safety & Control Room Advisory */}
              <div className="emergency-control-room-card">
                <div className="control-room-icon">
                  <ShieldAlert size={26} />
                </div>
                <div className="control-room-info">
                  <h4>Immediate Safety Protocol & Control Room</h4>
                  <p>
                    In life-threatening situations or severe accidents, bring the vehicle to a safe stop and dial emergency services or contact the Transport Control Room immediately before submitting this form.
                  </p>
                </div>
                <div className="control-room-actions">
                  <a href="tel:04632222502" className="control-room-btn">
                    <PhoneCall size={14} />
                    <span>04632 - 222502</span>
                  </a>
                  <a href="tel:+919486000000" className="control-room-btn secondary">
                    <PhoneCall size={14} />
                    <span>Control Mobile</span>
                  </a>
                </div>
              </div>

              {/* Sub-Navigation: Submit vs History */}
              <div className="driver-portal-nav-bar" style={{ marginTop: "14px" }}>
                <div className="driver-portal-tabs" style={{ marginLeft: "auto" }}>
                  <button
                    type="button"
                    className={`driver-tab-btn emergency-tab-btn ${emergencyTab === "submit" ? "active" : ""}`}
                    onClick={() => setEmergencyTab("submit")}
                  >
                    <AlertTriangle size={15} />
                    <span>Submit Route Deviation</span>
                  </button>
                  <button
                    type="button"
                    className={`driver-tab-btn emergency-tab-btn ${emergencyTab === "history" ? "active" : ""}`}
                    onClick={() => setEmergencyTab("history")}
                  >
                    <Clock size={15} />
                    <span>
                      Emergency History ({driverEmergencyRequests.length})
                      {pendingEmergencyCount > 0 && (
                        <span className="emergency-inline-pill">{pendingEmergencyCount}</span>
                      )}
                    </span>
                  </button>
                </div>
              </div>

              {/* Emergency Request Form */}
              {emergencyTab === "submit" ? (
                <div className="driver-portal-form-card emergency-form-card">
                  <div className="portal-form-header emergency-header">
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <AlertTriangle size={20} className="pulse-icon text-red" />
                      <h2>Emergency Route Change Request</h2>
                    </div>
                    <p>
                      Submit immediate road deviation requests due to road blockage, accidents, weather, or critical safety concerns. Transport Administration will be alerted in real time.
                    </p>
                  </div>

                  {/* Auto-Retrieved Driver, Vehicle & Route Information */}
                  <div className="auto-retrieved-trip-card">
                    <div className="trip-card-header">
                      <span className="trip-badge">Authenticated Session Details</span>
                      <span className="trip-status-dot">Live Route Data</span>
                    </div>
                    {loadingTrip ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "12px", color: "#64748b" }}>
                        <Loader2 size={16} className="spinner" />
                        <span>Retrieving assigned route and vehicle details...</span>
                      </div>
                    ) : (
                      <div className="trip-details-grid">
                        <div className="trip-detail-item">
                          <User size={15} className="detail-icon" />
                          <div>
                            <span className="detail-label">Driver Name & Staff Code</span>
                            <strong className="detail-val">
                              {assignedTrip?.staffname || "Assigned Driver"} ({assignedTrip?.staffcode || driverStaffCode || "D001"})
                            </strong>
                          </div>
                        </div>

                        <div className="trip-detail-item">
                          <Bus size={15} className="detail-icon" />
                          <div>
                            <span className="detail-label">Assigned Vehicle</span>
                            <strong className="detail-val">
                              Bus #{assignedTrip?.vehicleid || localStorage.getItem("vehicleId") || "1"}
                              {assignedTrip?.registrationno ? ` (${assignedTrip.registrationno})` : ""}
                            </strong>
                          </div>
                        </div>

                        <div className="trip-detail-item">
                          <RouteIcon size={15} className="detail-icon" />
                          <div>
                            <span className="detail-label">Current Assigned Route</span>
                            <strong className="detail-val">
                              Route #{assignedTrip?.routeid || "1"} - {assignedTrip?.routename || "Campus Route"}
                            </strong>
                          </div>
                        </div>

                        <div className="trip-detail-item">
                          <MapPin size={15} className="detail-icon" />
                          <div>
                            <span className="detail-label">Route Coverage</span>
                            <strong className="detail-val">
                              {assignedTrip?.city || "Kovilpatti"} | {assignedTrip?.totalstages || "8"} Stages ({assignedTrip?.totaldistance || "35"} km)
                            </strong>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Form */}
                  <form onSubmit={handleEmergencySubmit} className="driver-query-portal-form">
                    <div className="emergency-form-grid">
                      {/* Emergency Reason */}
                      <div className="driver-form-group">
                        <label htmlFor="emergencyReason">
                          Emergency Reason <span className="req-star">*</span>
                        </label>
                        <input
                          id="emergencyReason"
                          type="text"
                          name="emergency_reason"
                          className="driver-form-control"
                          list="emergency-reasons-list"
                          placeholder="e.g. Road closure, Heavy traffic jam, Accident, Tree fallen..."
                          value={emergencyForm.emergency_reason}
                          onChange={(e) =>
                            setEmergencyForm((prev) => ({ ...prev, emergency_reason: e.target.value }))
                          }
                          required
                        />
                        <datalist id="emergency-reasons-list">
                          {EMERGENCY_REASONS.map((r) => (
                            <option key={r} value={r} />
                          ))}
                        </datalist>
                      </div>

                      {/* Current Location */}
                      <div className="driver-form-group">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <label htmlFor="emergencyLocation">
                            Current Location <span className="req-star">*</span>
                          </label>
                          <button
                            type="button"
                            className="btn-gps-autofill"
                            onClick={handleGetGPS}
                            disabled={gpsLoading}
                            title="Auto-detect current GPS coordinates"
                          >
                            <Navigation size={12} className={gpsLoading ? "spinner" : ""} />
                            <span>{gpsLoading ? "Detecting GPS..." : "Auto-fill GPS"}</span>
                          </button>
                        </div>
                        <input
                          id="emergencyLocation"
                          type="text"
                          className="driver-form-control"
                          placeholder="e.g. NH-7 Overbridge near Inam Maniyachi / Bypass Road"
                          value={emergencyForm.current_location}
                          onChange={(e) =>
                            setEmergencyForm((prev) => ({ ...prev, current_location: e.target.value }))
                          }
                          required
                        />
                      </div>
                    </div>

                    {/* Proposed Alternative Route */}
                    <div className="driver-form-group">
                      <label htmlFor="proposedRoute">
                        Proposed Alternative Route / Road <span className="req-star">*</span>
                      </label>
                      <input
                        id="proposedRoute"
                        type="text"
                        className="driver-form-control"
                        placeholder="e.g. Divert via Old NH-7 through Thoppur to rejoin main route at Stage 5"
                        value={emergencyForm.proposed_route}
                        onChange={(e) =>
                          setEmergencyForm((prev) => ({ ...prev, proposed_route: e.target.value }))
                        }
                        required
                      />
                      <span className="driver-field-hint">
                        Clearly state which detour or alternative roads you plan to take to reach the destination safely.
                      </span>
                    </div>

                    {/* Detailed Explanation */}
                    <div className="driver-form-group">
                      <label htmlFor="emergencyDescription">
                        Detailed Explanation & Road Condition <span className="req-star">*</span>
                      </label>
                      <textarea
                        id="emergencyDescription"
                        rows="4"
                        className="driver-form-control driver-textarea"
                        placeholder="Provide details on why the normal route is impassable (e.g., severe waterlogging, tree fall, heavy traffic jam, road blocked by authorities)..."
                        value={emergencyForm.description}
                        onChange={(e) =>
                          setEmergencyForm((prev) => ({ ...prev, description: e.target.value }))
                        }
                        required
                      />
                    </div>

                    {/* Form Actions */}
                    <div className="portal-form-actions">
                      <button
                        type="submit"
                        className="driver-btn-emergency-submit"
                        disabled={
                          emergencySubmitLoading ||
                          !emergencyForm.emergency_reason.trim() ||
                          !emergencyForm.current_location.trim() ||
                          !emergencyForm.proposed_route.trim() ||
                          !emergencyForm.description.trim()
                        }
                      >
                        {emergencySubmitLoading ? (
                          <>
                            <Loader2 size={18} className="spinner" />
                            <span>Broadcasting Emergency Request...</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={18} />
                            <span>Submit Emergency Request</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                /* Emergency Request History */
                <div className="driver-portal-history-card">
                  <div className="portal-form-header">
                    <h2>Your Emergency Route Change History</h2>
                    <p>Track administrative reviews, approvals, suggested alternative routes, and closure status in real-time.</p>
                  </div>

                  {driverEmergencyRequests.length === 0 ? (
                    <div className="driver-empty-state">
                      <CheckCircle2 size={40} className="empty-icon text-green" />
                      <h4>No Emergency Requests</h4>
                      <p>You have not submitted any emergency route deviation requests.</p>
                      <button
                        type="button"
                        className="driver-btn-primary"
                        onClick={() => setEmergencyTab("submit")}
                        style={{ marginTop: "12px" }}
                      >
                        Submit a Request
                      </button>
                    </div>
                  ) : (
                    <div className="driver-emergency-history-list">
                      {driverEmergencyRequests.map((req) => {
                        const isPending = req.status === "Pending";
                        const isApproved = req.status === "Approved";
                        const isRejected = req.status === "Rejected";
                        const isCompleted = req.status === "Completed";

                        return (
                          <div
                            key={req.id || req.request_id}
                            className={`emergency-history-card ${isPending ? "border-amber" : isApproved ? "border-green" : isRejected ? "border-red" : "border-teal"}`}
                          >
                            {/* Top Header of Card */}
                            <div className="emergency-history-card-top">
                              <div className="card-top-left">
                                <span className="emergency-req-id">{req.request_id}</span>
                                <span className={`emergency-status-badge ${req.status.toLowerCase()}`}>
                                  {isPending && <Clock size={12} className="pulse-icon" />}
                                  {isApproved && <Check size={12} />}
                                  {isRejected && <X size={12} />}
                                  {isCompleted && <CheckCheck size={12} />}
                                  <span>{req.status}</span>
                                </span>
                              </div>
                              <span className="history-query-date">
                                <Calendar size={13} />
                                {new Date(req.created_at).toLocaleString()}
                              </span>
                            </div>

                            {/* Card Body */}
                            <div className="emergency-history-card-body">
                              <div className="emergency-summary-row">
                                <div className="summary-block">
                                  <span className="summary-label">Emergency Reason</span>
                                  <strong className="summary-value text-red">{req.emergency_reason}</strong>
                                </div>
                                <div className="summary-block">
                                  <span className="summary-label">Current Location</span>
                                  <strong className="summary-value">{req.current_location}</strong>
                                </div>
                                <div className="summary-block">
                                  <span className="summary-label">Original Route</span>
                                  <strong className="summary-value">
                                    Route #{req.original_route_id} ({req.original_route_name || "Assigned"})
                                  </strong>
                                </div>
                              </div>

                              <div className="proposed-route-box">
                                <span className="route-box-label">Proposed Detour / Alternative Route:</span>
                                <p className="route-box-text">{req.proposed_route}</p>
                              </div>

                              <div className="emergency-desc-box">
                                <span className="desc-box-label">Explanation:</span>
                                <p className="desc-box-text">{req.description}</p>
                              </div>

                              {req.attachment && (
                                <div className="evidence-attachment-pill">
                                  <ImageIcon size={14} />
                                  <span>Photo Evidence Attached</span>
                                  <button
                                    type="button"
                                    className="btn-view-evidence"
                                    onClick={() => setPreviewImageModal(req.attachment)}
                                  >
                                    <FileText size={12} />
                                    <span>View Photo</span>
                                  </button>
                                </div>
                              )}

                              {/* Administrative Decision & Remarks Banner */}
                              {(isApproved || isRejected || req.admin_remarks || req.suggested_route) && (
                                <div className={`admin-decision-banner ${isApproved ? "decision-approved" : isRejected ? "decision-rejected" : "decision-info"}`}>
                                  <div className="decision-header">
                                    <strong>
                                      Administrative Decision: {req.status}
                                    </strong>
                                    {req.reviewed_at && (
                                      <span className="reviewed-time">
                                        Reviewed at {new Date(req.reviewed_at).toLocaleTimeString()} by {req.reviewed_by || "Admin"}
                                      </span>
                                    )}
                                  </div>

                                  {req.admin_remarks && (
                                    <div className="admin-remarks-text">
                                      <span>Remarks: </span>
                                      <em>{req.admin_remarks}</em>
                                    </div>
                                  )}

                                  {req.suggested_route && (
                                    <div className="suggested-route-box">
                                      <strong>Suggested Alternate Route by Dispatch:</strong>
                                      <p>{req.suggested_route}</p>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Driver Interactive Actions */}
                              <div className="driver-emergency-actions-row">
                                {!req.driver_acknowledged_at && (isApproved || isRejected) && (
                                  <button
                                    type="button"
                                    className="btn-action-acknowledge"
                                    disabled={actionLoadingId === req.id}
                                    onClick={() => handleAcknowledgeEmergency(req.id)}
                                  >
                                    <Check size={14} />
                                    <span>Acknowledge Decision</span>
                                  </button>
                                )}

                                {req.driver_acknowledged_at && (
                                  <span className="acknowledged-tag">
                                    <CheckCheck size={13} />
                                    <span>Acknowledged on {new Date(req.driver_acknowledged_at).toLocaleTimeString()}</span>
                                  </span>
                                )}

                                {isApproved && !isCompleted && (
                                  <button
                                    type="button"
                                    className="btn-action-complete"
                                    disabled={actionLoadingId === req.id}
                                    onClick={() => handleCompleteEmergency(req.id)}
                                    title="Click once you have reached your destination and completed the detour"
                                  >
                                    <CheckCheck size={14} />
                                    <span>Confirm Route Detour Completed</span>
                                  </button>
                                )}

                                {isCompleted && (
                                  <span className="completed-tag">
                                    <CheckCircle2 size={13} />
                                    <span>Deviation Completed at {new Date(req.completed_at || req.updated_at).toLocaleTimeString()}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Admin View (Preserved Existing Driver Query List) */
        <div className="unified-master-container">
          {/* Header Card */}
          <div className="master-header-card">
            <div className="master-header-left">
              <div className="master-breadcrumb">
                <span className="breadcrumb-muted">Dashboard</span>
                <span className="breadcrumb-sep">/</span>
                <span className="breadcrumb-muted">Driver Administration</span>
                <span className="breadcrumb-sep">/</span>
                <span className="breadcrumb-current">Driver Queries</span>
              </div>
              <div className="master-title-row">
                <h1 className="master-title">Driver Queries</h1>
                <span className="driver-count-badge">
                  Total: {queries.length} {queries.length === 1 ? "Query" : "Queries"}
                </span>
                {stats.pending > 0 && (
                  <span className="driver-pending-badge">
                    {stats.pending} Pending
                  </span>
                )}
              </div>
              <p className="master-subtitle">
                Review, track, and resolve general inquiries and feedback submitted by drivers.
              </p>
            </div>

            <div className="master-header-actions">
              <button
                type="button"
                className="driver-btn-secondary"
                onClick={fetchAllQueries}
                disabled={isRefreshing}
                title="Refresh query records"
              >
                <RotateCcw size={15} className={isRefreshing ? "spinner" : ""} />
                <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
              </button>

              <button
                type="button"
                className="driver-btn-secondary"
                onClick={() => exportDriverQueriesToPDF(filteredQueries)}
                title="Export filtered queries to PDF report"
              >
                <FileText size={15} />
                <span>PDF Report</span>
              </button>
            </div>
          </div>

          {/* Filters Toolbar */}
          <div className="master-filter-card">
            <div className="driver-filter-row">
              <div className="driver-filter-group">
                <label htmlFor="filterStaffCode" className="driver-filter-label">
                  Driver ID
                </label>
                <select
                  id="filterStaffCode"
                  className="driver-filter-select"
                  value={staffCodeFilter}
                  onChange={(e) => setStaffCodeFilter(e.target.value)}
                >
                  <option value="">All</option>
                  {uniqueStaffCodes.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>

              <div className="driver-filter-group">
                <label htmlFor="filterStaffName" className="driver-filter-label">
                  Driver Name
                </label>
                <select
                  id="filterStaffName"
                  className="driver-filter-select"
                  value={staffNameFilter}
                  onChange={(e) => setStaffNameFilter(e.target.value)}
                >
                  <option value="">All</option>
                  {uniqueStaffNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="driver-filter-group">
                <label htmlFor="filterStatus" className="driver-filter-label">
                  Status
                </label>
                <select
                  id="filterStatus"
                  className="driver-filter-select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All</option>
                  <option value="pending">Pending</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>

              <div className="driver-filter-group filter-actions-group" style={{ display: "flex", gap: "8px", alignItems: "flex-end" }}>
                <button
                  type="button"
                  className="driver-btn-secondary"
                  onClick={handleClearFilters}
                  disabled={!isFiltersActive}
                  title="Clear all filters"
                >
                  <RotateCcw size={14} />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </div>

          {/* Queries List */}
          <div className="driver-queries-grid">
            {paginatedQueries.length === 0 ? (
              <div className="driver-empty-state" style={{ gridColumn: "1 / -1" }}>
                <HelpCircle size={44} className="empty-icon" />
                <h4>No Queries Found</h4>
                <p>No queries match your current filter criteria.</p>
                {isFiltersActive && (
                  <button
                    type="button"
                    className="driver-btn-secondary"
                    onClick={handleClearFilters}
                    style={{ marginTop: "12px" }}
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              paginatedQueries.map((q) => {
                const isPending = (q.status || "pending").toLowerCase() === "pending";
                return (
                  <div key={q.id} className="driver-query-card">
                    <div className="query-card-header">
                      <div className="query-driver-meta">
                        <div className="query-avatar">
                          <User size={16} />
                        </div>
                        <div>
                          <strong className="query-driver-name">{q.staffname || "Assigned Driver"}</strong>
                          <span className="query-driver-code">ID: {q.staffcode}</span>
                        </div>
                      </div>
                      <span className={`status-pill ${isPending ? "status-pending" : "status-approved"}`}>
                        {isPending ? (
                          <>
                            <Clock size={12} />
                            <span>Pending</span>
                          </>
                        ) : (
                          <>
                            <Check size={12} />
                            <span>Resolved</span>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="query-card-body">
                      <p className="query-body-text">{q.query_text}</p>
                    </div>

                    <div className="query-card-footer">
                      <span className="query-time">
                        <Clock size={12} />
                        {q.submitted_at ? new Date(q.submitted_at).toLocaleString() : "Recently"}
                      </span>
                      {isPending && (
                        <button
                          type="button"
                          className="driver-btn-resolve"
                          onClick={() => setQueryToResolve(q)}
                        >
                          <Check size={13} />
                          <span>Resolve</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Admin Pagination */}
          {totalPages > 1 && (
            <div className="driver-pagination-footer" style={{ marginTop: "18px" }}>
              <span className="pagination-info">
                Showing page {currentPage} of {totalPages}
              </span>
              <div className="pagination-buttons">
                <button
                  type="button"
                  className="page-btn"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                >
                  <ChevronLeft size={15} />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  className="page-btn"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                >
                  <span>Next</span>
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Modal for Resolving Admin General Query */}
      {queryToResolve && (
        <div className="driver-modal-backdrop" onClick={() => !isResolving && setQueryToResolve(null)}>
          <div className="driver-confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">
              <CheckCircle2 size={24} color="#16a34a" />
              <h3>Resolve Driver Query</h3>
            </div>
            <p className="dialog-text">
              Mark query from <strong>{queryToResolve.staffname || queryToResolve.staffcode}</strong> as resolved?
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="driver-btn-secondary"
                disabled={isResolving}
                onClick={() => setQueryToResolve(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="driver-btn-primary"
                disabled={isResolving}
                onClick={handleConfirmResolve}
              >
                {isResolving ? (
                  <>
                    <Loader2 size={15} className="spinner" />
                    <span>Resolving...</span>
                  </>
                ) : (
                  <span>Confirm Resolve</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DriverQuery;
