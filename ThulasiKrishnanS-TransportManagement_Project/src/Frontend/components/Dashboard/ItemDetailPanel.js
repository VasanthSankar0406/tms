import React from "react";
import {
  FaRoute,
  FaMapMarkerAlt,
  FaBus,
  FaUsers,
  FaUserTie,
  FaClipboardList,
  FaInfoCircle,
  FaIdCard
} from "react-icons/fa";
import {
  getDetailTitle,
  getDetailRows,
  getPrimaryLabel,
  getDetailMetrics
} from "./dashboardUtils";

const getDetailIcon = (section) => {
  switch (section) {
    case "routes":
      return <FaRoute />;
    case "stages":
      return <FaMapMarkerAlt />;
    case "vehicles":
      return <FaBus />;
    case "travellers":
      return <FaUsers />;
    case "drivers":
      return <FaUserTie />;
    default:
      return <FaClipboardList />;
  }
};

const ItemDetailPanel = ({ activeSection, selectedItem, routeAssignments }) => {
  const metrics = selectedItem ? getDetailMetrics(activeSection, selectedItem) : [];
  const rows = selectedItem ? getDetailRows(activeSection, selectedItem, routeAssignments) : [];

  const generalRows = rows.filter((r) => !r.isAssignment);
  const assignmentRows = rows.filter((r) => r.isAssignment);

  return (
    <div className="dashboard-explorer-card dashboard-details-panel">
      <div className="dashboard-detail-header">
        <div className="detail-header-title">
          <FaIdCard className="header-icon-accent" />
          <div>
            <h4>{getDetailTitle(activeSection)}</h4>
            <p className="detail-header-sub">Operational specifications & assignments</p>
          </div>
        </div>
        <span className={`status-tag ${selectedItem ? "active" : "waiting"}`}>
          {selectedItem ? "Active Selection" : "No Selection"}
        </span>
      </div>

      {selectedItem ? (
        <div className="dashboard-detail-content">
          {/* Hero Profile Block */}
          <div className="detail-hero-banner">
            <div className={`detail-hero-avatar avatar-${activeSection}`}>
              {getDetailIcon(activeSection)}
            </div>
            <div className="detail-hero-info">
              <h3>{getPrimaryLabel(activeSection, selectedItem)}</h3>
              <div className="detail-hero-pills">
                {selectedItem.routeid && (
                  <span className="hero-pill pill-route">Route {selectedItem.routeid}</span>
                )}
                {selectedItem.city && (
                  <span className="hero-pill pill-city">{selectedItem.city}</span>
                )}
                {selectedItem.registrationno && (
                  <span className="hero-pill pill-reg">{selectedItem.registrationno}</span>
                )}
              </div>
            </div>
          </div>

          {/* Quick Metrics Tiles */}
          {metrics.length > 0 && (
            <div className="detail-metrics-grid">
              {metrics.map((m, idx) => (
                <div key={idx} className="metric-tile">
                  <span className="metric-tile-label">{m.label}</span>
                  <strong className="metric-tile-value">{m.value}</strong>
                </div>
              ))}
            </div>
          )}

          {/* Structured Details Sections */}
          <div className="detail-groups-container">
            {/* General Specs */}
            <div className="detail-group">
              <h5 className="group-heading">
                <FaInfoCircle /> Specifications
              </h5>
              <div className="detail-table-card">
                {generalRows.map((row) => (
                  <div key={row.label} className="detail-card-row">
                    <span className="row-label">{row.label}</span>
                    <strong className={`row-value ${row.isCode ? "code-value" : ""}`}>
                      {row.value}
                    </strong>
                  </div>
                ))}
              </div>
            </div>

            {/* Assignments Section (if any) */}
            {assignmentRows.length > 0 && (
              <div className="detail-group">
                <h5 className="group-heading">
                  <FaBus /> Fleet & Crew Assignment
                </h5>
                <div className="detail-table-card">
                  {assignmentRows.map((row) => {
                    const isUnassigned = !row.value || row.value === "N/A" || row.value.toLowerCase().includes("not assigned");
                    return (
                      <div key={row.label} className="detail-card-row">
                        <span className="row-label">{row.label}</span>
                        <div>
                          {isUnassigned ? (
                            <span className="assignment-badge unassigned">Not Assigned</span>
                          ) : (
                            <span className="assignment-badge assigned">{row.value}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="dashboard-detail-empty">
          <div className="empty-icon-wrap">
            <FaClipboardList />
          </div>
          <h4>No Record Selected</h4>
          <p>Choose any record from the list on the left to inspect its detailed specifications and assigned resources.</p>
        </div>
      )}
    </div>
  );
};

export default ItemDetailPanel;
