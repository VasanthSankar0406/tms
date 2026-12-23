import React from "react";
import { FaMapMarkerAlt, FaCity, FaTimes } from "react-icons/fa";

const CitySelector = ({ cityOptions, selectedCity, activeSection, onSelectCity }) => {
  const totalCount = cityOptions.reduce((acc, curr) => acc + (curr.count || 0), 0);
  const selectedCount = selectedCity
    ? cityOptions.find((c) => c.label === selectedCity)?.count || 0
    : totalCount;

  return (
    <div className="dashboard-city-filter-bar">
      <div className="city-filter-left">
        <div className="city-filter-icon">
          <FaMapMarkerAlt />
        </div>
        <div className="city-filter-text">
          <label htmlFor="city-select-dropdown" className="city-filter-label">
            Filter by City
          </label>
          <span className="city-filter-sub">
            {selectedCity
              ? `Showing ${activeSection} in ${selectedCity}`
              : `Showing all ${activeSection} across ${cityOptions.length} cities`}
          </span>
        </div>
      </div>

      <div className="city-filter-right">
        <div className="city-dropdown-wrapper">
          <FaCity className="dropdown-prefix-icon" />
          <select
            id="city-select-dropdown"
            className="city-select-dropdown"
            value={selectedCity}
            onChange={(e) => onSelectCity(e.target.value)}
          >
            <option value="">All Cities ({totalCount} {activeSection})</option>
            {cityOptions.map((cityItem) => (
              <option key={cityItem.label} value={cityItem.label}>
                {cityItem.label} ({cityItem.count} {activeSection})
              </option>
            ))}
          </select>
        </div>

        {selectedCity && (
          <button
            type="button"
            className="city-reset-btn"
            onClick={() => onSelectCity("")}
            title="Reset to All Cities"
          >
            <FaTimes />
            <span>All Cities</span>
          </button>
        )}

        <div className="city-filter-badge">
          <span className="badge-count">{selectedCount}</span>
          <span className="badge-label">{activeSection}</span>
        </div>
      </div>
    </div>
  );
};

export default CitySelector;
