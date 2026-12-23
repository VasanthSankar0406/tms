import React from "react";

const DashboardHero = ({ activeLabel = "Routes" }) => {
  return (
    <section className="dashboard-hero">
      <div>
        <p className="dashboard-kicker">Admin Workspace</p>
        <h3>Interactive Dashboard</h3>
        <p>
          Click any section below to move through cities, routes, stages, buses, travellers, drivers, and daily washing schedules without leaving the dashboard.
        </p>
      </div>
      <div className="dashboard-active-pill">
        <span>Now Viewing</span>
        <strong>{activeLabel}</strong>
      </div>
    </section>
  );
};

export default DashboardHero;
