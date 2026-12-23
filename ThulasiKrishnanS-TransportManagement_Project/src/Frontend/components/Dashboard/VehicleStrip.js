import React from "react";
import { FaBus } from "react-icons/fa";
import { getItemKey, isSelected } from "./dashboardUtils";

const VehicleStrip = ({ items, selectedItem, onSelectItem, activeSection }) => {
  return (
    <div className="dashboard-vehicle-strip">
      {items.map((item) => (
        <button
          key={getItemKey(activeSection, item)}
          type="button"
          className={`dashboard-vehicle-card ${isSelected(activeSection, selectedItem, item) ? "active" : ""}`}
          onClick={() => onSelectItem(item)}
        >
          <FaBus />
          <strong>{item.vehicleid}</strong>
          <span>{item.registrationno || "No reg no"}</span>
          <small>{item.routeid || "No route"}</small>
        </button>
      ))}
    </div>
  );
};

export default VehicleStrip;
