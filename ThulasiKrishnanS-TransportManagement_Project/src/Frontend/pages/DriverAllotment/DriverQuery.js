import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  RotateCcw,
  FileText,
  Calendar,
  Clock,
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
  AlertTriangle
} from "lucide-react";
import { exportDriverQueriesToPDF } from "../ReportGenerator";
import { API_URL } from "../../config";
import "../../styles/DriverQuery.css";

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
  }, []);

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
              className="assistance-type-card active"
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
              className="assistance-type-card emergency-card"
              onClick={() => navigate("/driver-emergency")}
              title="Opens the Report Emergency page"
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
