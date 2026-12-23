import React from "react";

const DashboardSummaryGrid = ({ summaryCards, activeSection, onCardClick }) => {
  return (
    <section className="dashboard-summary-grid">
      {summaryCards.map(({ key, label, value, icon: Icon, description }) => (
        <button
          key={key}
          type="button"
          className={`dashboard-summary-card ${activeSection === key ? "active" : ""}`}
          onClick={() => onCardClick(key)}
        >
          <span className="dashboard-summary-icon">
            <Icon />
          </span>
          <div>
            <p className="dashboard-summary-label">{label}</p>
            <strong className="dashboard-summary-value">{value}</strong>
            <p className="dashboard-summary-description">{description}</p>
          </div>
        </button>
      ))}
    </section>
  );
};

export default DashboardSummaryGrid;
