import React from "react";
import { FaShower, FaSyncAlt, FaArrowRight, FaCalendarAlt } from "react-icons/fa";
import { formatScheduleDate } from "./dashboardUtils";

const UpcomingWashingSection = ({
  upcomingWashes,
  washToday,
  washingLoading,
  onRefresh,
  onViewFullSchedule
}) => {
  return (
    <section id="upcoming-washing-section" className="dashboard-upcoming-washing">
      <div className="dashboard-upcoming-header">
        <div>
          <span className="dashboard-upcoming-kicker">
            <FaShower /> Fleet Schedule
          </span>
          <h4>Upcoming Bus Washing</h4>
          <p>Bus washes due today and over the next seven days.</p>
        </div>
        <div className="dashboard-upcoming-actions">
          <button
            type="button"
            className="dashboard-mini-btn"
            onClick={onRefresh}
            disabled={washingLoading}
          >
            <FaSyncAlt /> {washingLoading ? "Loading..." : "Refresh"}
          </button>
          <button
            type="button"
            className="dashboard-view-all-washing-btn"
            onClick={onViewFullSchedule}
          >
            <span>View Full Schedule</span>
            <FaArrowRight />
          </button>
        </div>
      </div>

      {washingLoading ? (
        <p className="dashboard-upcoming-empty">Loading upcoming bus washes...</p>
      ) : upcomingWashes.length ? (
        <div className="dashboard-upcoming-days">
          {upcomingWashes.map((wash) => (
            <article className="dashboard-upcoming-wash-item" key={wash.id || wash.vehicleid}>
              <div className="dashboard-upcoming-date">
                <FaCalendarAlt />
                <strong>
                  {wash.scheduled_date === washToday ? "Today" : formatScheduleDate(wash.scheduled_date)}
                </strong>
              </div>
              <div className="dashboard-upcoming-bus">
                <strong>Bus {wash.vehicleid}</strong>
                <span>{wash.registrationno || "Registration not set"}</span>
              </div>
              <div className="dashboard-upcoming-route">
                {wash.routename || "Route not assigned"}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="dashboard-upcoming-empty">No bus washes are scheduled for the next seven days.</p>
      )}
    </section>
  );
};

export default UpcomingWashingSection;
