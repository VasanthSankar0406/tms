import React from "react";
import { FaSearch, FaTimes } from "react-icons/fa";

const DashboardSearchBar = ({ searchText, onSearchChange, activeSection }) => {
  return (
    <div className="dashboard-search-bar">
      <FaSearch className="search-icon" />
      <input
        type="text"
        value={searchText}
        onChange={(event) => onSearchChange(event.target.value)}
        placeholder={`Search ${activeSection} by name, roll no, code, city, route...`}
      />
      {searchText && (
        <button
          type="button"
          className="search-clear-btn"
          onClick={() => onSearchChange("")}
          title="Clear search"
        >
          <FaTimes />
        </button>
      )}
    </div>
  );
};

export default DashboardSearchBar;
