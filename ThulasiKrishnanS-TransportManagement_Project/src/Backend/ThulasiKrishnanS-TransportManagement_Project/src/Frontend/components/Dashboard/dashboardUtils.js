export const getLocalDateString = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const getDateAfter = (dateString, days) => {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const formatScheduleDate = (dateString) =>
  new Date(`${dateString}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short"
  });

export const formatTime = (value) => {
  if (!value) {
    return "N/A";
  }

  const timeString = value.toString();
  if (timeString.includes(":")) {
    const parts = timeString.split(":");
    return `${parts[0]}:${parts[1]}`;
  }

  return timeString;
};

export const buildCityGroups = (items, getCity) => {
  const cityMap = new Map();

  items.forEach((item) => {
    const city = getCity(item) || "Unknown City";
    cityMap.set(city, (cityMap.get(city) || 0) + 1);
  });

  return Array.from(cityMap.entries())
    .map(([city, count]) => ({
      label: city,
      count
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
};

export const filterBySearch = (items, searchText, keys) => {
  const normalizedSearch = searchText.trim().toLowerCase();

  if (!normalizedSearch) {
    return items;
  }

  return items.filter((item) =>
    keys.some((key) => String(item[key] || "").toLowerCase().includes(normalizedSearch))
  );
};

export const getItemKey = (section, item) => {
  switch (section) {
    case "routes":
      return item.routeid;
    case "stages":
      return item.stageid || `${item.routeid}-${item.stagename}`;
    case "vehicles":
      return item.vehicleid;
    case "travellers":
      return item.rollno;
    case "drivers":
      return item.staffcode;
    default:
      return JSON.stringify(item);
  }
};

export const getExplorerTitle = (section, selectedCity) => {
  if (section === "routes") {
    return selectedCity ? `${selectedCity} Routes` : "Route Cities";
  }

  if (section === "stages") {
    return selectedCity ? `${selectedCity} Stages` : "Stage Cities";
  }

  if (section === "vehicles") {
    return "Buses";
  }

  if (section === "travellers") {
    return "Traveller Records";
  }

  return "Driver Records";
};

export const getDetailTitle = (section) => {
  switch (section) {
    case "routes":
      return "Route Detail";
    case "stages":
      return "Stage Detail";
    case "vehicles":
      return "Bus Detail";
    case "travellers":
      return "Traveller Detail";
    case "drivers":
      return "Driver Detail";
    default:
      return "Detail";
  }
};

export const getPrimaryLabel = (section, item) => {
  switch (section) {
    case "routes":
      return item.routename || item.routeid;
    case "stages":
      return item.stagename || "Unnamed Stage";
    case "travellers":
      return item.name || item.rollno;
    case "drivers":
      return item.staffname || item.staffcode;
    default:
      return "Item";
  }
};

export const getSecondaryLabel = (section, item) => {
  switch (section) {
    case "routes":
      return `${item.routeid} | ${item.totaldistance || "N/A"} km`;
    case "stages":
      return `${item.routeid || "No route"} | ${item.city || "No city"}`;
    case "travellers":
      return `${item.rollno} | ${item.branch || "No branch"}`;
    case "drivers":
      return `${item.staffcode} | ${item.vehicleid || "No vehicle"}`;
    default:
      return "";
  }
};

export const getSecondaryBadges = (section, item) => {
  switch (section) {
    case "routes":
      return [
        { label: item.routeid, type: "code" },
        item.totaldistance ? { label: `${item.totaldistance} km`, type: "distance" } : null,
        item.totalstages ? { label: `${item.totalstages} stages`, type: "stages" } : null
      ].filter(Boolean);
    case "stages":
      return [
        item.routeid ? { label: `Route ${item.routeid}`, type: "code" } : null,
        item.city ? { label: item.city, type: "city" } : null,
        item.arrivaltime ? { label: `Arr: ${formatTime(item.arrivaltime)}`, type: "time" } : null
      ].filter(Boolean);
    case "travellers":
      return [
        { label: item.rollno, type: "code" },
        item.branch ? { label: item.branch, type: "branch" } : null,
        item.role ? { label: item.role, type: "role" } : null
      ].filter(Boolean);
    case "drivers":
      return [
        { label: item.staffcode, type: "code" },
        item.vehicleid ? { label: `Bus ${item.vehicleid}`, type: "vehicle" } : null,
        item.city ? { label: item.city, type: "city" } : null
      ].filter(Boolean);
    default:
      return [];
  }
};

export const formatAssignments = (assignments, key) => {
  if (!assignments || assignments.length === 0) {
    return "N/A";
  }

  return assignments.map((assignment) => assignment[key]).join(", ");
};

export const getDetailMetrics = (section, item) => {
  switch (section) {
    case "routes":
      return [
        { label: "Total Stages", value: item.totalstages || "N/A" },
        { label: "Distance", value: item.totaldistance ? `${item.totaldistance} km` : "N/A" },
        { label: "Base City", value: item.city || "N/A" }
      ];
    case "stages":
      return [
        { label: "Arrival", value: formatTime(item.arrivaltime) },
        { label: "Departure", value: formatTime(item.departureTime || item.departuretime) },
        { label: "Fee", value: item.fee != null ? `₹${item.fee}` : "N/A" }
      ];
    case "vehicles":
      return [
        { label: "Capacity", value: item.seatcapacity || "N/A" },
        { label: "Available", value: item.available_seats != null ? item.available_seats : "N/A" },
        { label: "Type", value: item.vehicletype || "Standard" }
      ];
    case "travellers":
      return [
        { label: "Roll No", value: item.rollno || "N/A" },
        { label: "Role", value: item.role || "N/A" },
        { label: "Department", value: item.branch || "General" }
      ];
    case "drivers":
      return [
        { label: "Staff Code", value: item.staffcode || "N/A" },
        { label: "Bus ID", value: item.vehicleid || "Unassigned" },
        { label: "City", value: item.city || "N/A" }
      ];
    default:
      return [];
  }
};

export const getDetailRows = (section, item, routeAssignments = new Map()) => {
  const assignments = routeAssignments.get(item.routeid) || [];

  switch (section) {
    case "routes":
      return [
        { label: "Route ID", value: item.routeid || "N/A", isCode: true },
        { label: "Route Name", value: item.routename || "N/A" },
        { label: "City", value: item.city || "N/A" },
        { label: "Total Stages", value: item.totalstages || "N/A" },
        { label: "Distance", value: item.totaldistance ? `${item.totaldistance} km` : "N/A" },
        { label: "Assigned Bus No", value: formatAssignments(assignments, "busNo"), isAssignment: true },
        { label: "Bus Reg No", value: formatAssignments(assignments, "busRegNo"), isAssignment: true },
        { label: "Assigned Driver", value: formatAssignments(assignments, "driverName"), isAssignment: true }
      ];
    case "stages":
      return [
        { label: "Stage ID", value: item.stageid || "N/A", isCode: true },
        { label: "Stage Name", value: item.stagename || "N/A" },
        { label: "City", value: item.city || "N/A" },
        { label: "Route ID", value: item.routeid || "N/A", isCode: true },
        { label: "Arrival Time", value: formatTime(item.arrivaltime) },
        { label: "Departure Time", value: formatTime(item.departureTime || item.departuretime) },
        { label: "Stage Fee", value: item.fee ?? "N/A" },
        { label: "Assigned Bus No", value: formatAssignments(assignments, "busNo"), isAssignment: true },
        { label: "Bus Reg No", value: formatAssignments(assignments, "busRegNo"), isAssignment: true },
        { label: "Assigned Driver", value: formatAssignments(assignments, "driverName"), isAssignment: true }
      ];
    case "vehicles":
      return [
        { label: "Vehicle ID", value: item.vehicleid || "N/A", isCode: true },
        { label: "Registration No", value: item.registrationno || "N/A" },
        { label: "Vehicle Type", value: item.vehicletype || "N/A" },
        { label: "Route ID", value: item.routeid || "N/A", isCode: true },
        { label: "Seat Capacity", value: item.seatcapacity || "N/A" },
        { label: "Available Seats", value: item.available_seats ?? "N/A" },
        { label: "RC Number", value: item.rcno || "N/A" },
        { label: "Registration Place", value: item.registrationplace || "N/A" }
      ];
    case "travellers":
      return [
        { label: "Full Name", value: item.name || "N/A" },
        { label: "Roll Number", value: item.rollno || "N/A", isCode: true },
        { label: "Role", value: item.role || "N/A" },
        { label: "Year / Staff Type", value: item.role === "Staff" ? item.stafftype || "N/A" : item.year || "N/A" },
        { label: "Department / Branch", value: item.branch || "N/A" },
        { label: "Contact Phone", value: item.phoneno || "N/A" },
        { label: "City / Location", value: item.city || item.place || "N/A" },
        { label: "Assigned Route", value: item.routename || item.routeid || "N/A" },
        { label: "Bus Number", value: item.busno || "N/A", isAssignment: true },
        { label: "Boarding Stage", value: item.stage || item.point || "N/A" }
      ];
    case "drivers":
      return [
        { label: "Staff Code", value: item.staffcode || "N/A", isCode: true },
        { label: "Staff Name", value: item.staffname || "N/A" },
        { label: "Assigned Bus", value: item.vehicleid || "N/A", isAssignment: true },
        { label: "Assigned Route", value: item.routename || "N/A" },
        { label: "Base City", value: item.city || "N/A" },
        { label: "Mobile Number", value: item.mobileno || "N/A" },
        { label: "Email Address", value: item.email || "N/A" }
      ];
    default:
      return [];
  }
};

export const isSelected = (section, selectedItem, item) => {
  if (!selectedItem) {
    return false;
  }

  return getItemKey(section, selectedItem) === getItemKey(section, item);
};
