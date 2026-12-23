import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  FaBus,
  FaMapMarkerAlt,
  FaRoute,
  FaUserTie,
  FaUsers,
  FaShower
} from "react-icons/fa";
import { API_URL } from "../config";
import "../styles/Dashboard.css";
import {
  DashboardHero,
  DashboardSummaryGrid,
  CitySelector,
  DashboardSearchBar,
  VehicleStrip,
  ExplorerList,
  ItemDetailPanel,
  UpcomingWashingSection,
  getLocalDateString,
  getDateAfter,
  buildCityGroups,
  filterBySearch,
  getItemKey,
  getExplorerTitle
} from "../components/Dashboard";

const Dashboard = ({ counts }) => {
  const navigate = useNavigate();
  const [overviewData, setOverviewData] = useState({
    vehicles: [],
    routes: [],
    stages: [],
    drivers: [],
    travellers: []
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeSection, setActiveSection] = useState("routes");
  const [selectedCity, setSelectedCity] = useState("");
  const [selectedItem, setSelectedItem] = useState(null);
  const [searchText, setSearchText] = useState("");

  // Upcoming Bus Washing Schedule
  const [washSchedules, setWashSchedules] = useState([]);
  const [washToday, setWashToday] = useState(getLocalDateString(new Date()));
  const [washingLoading, setWashingLoading] = useState(true);

  const fetchWashSchedules = async () => {
    try {
      setWashingLoading(true);
      const res = await axios.get(`${API_URL}/api/bus-washing`);
      if (res.data && res.data.success) {
        setWashSchedules(res.data.schedules || []);
        if (res.data.todayDate) setWashToday(res.data.todayDate);
      }
    } catch (error) {
      console.error("Error fetching upcoming bus washing schedule:", error);
    } finally {
      setWashingLoading(false);
    }
  };

  useEffect(() => {
    fetchWashSchedules();
  }, []);

  const upcomingWashes = useMemo(() => {
    const endDate = getDateAfter(washToday, 7);
    return washSchedules
      .filter((schedule) => schedule.scheduled_date >= washToday && schedule.scheduled_date <= endDate)
      .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date) || String(a.vehicleid).localeCompare(String(b.vehicleid)));
  }, [washSchedules, washToday]);

  useEffect(() => {
    const fetchOverviewData = async () => {
      try {
        setLoading(true);
        const [vehicleRes, routeRes, stageRes, driverRes, travellerRes] = await Promise.all([
          axios.get(`${API_URL}/getVehicle`),
          axios.get(`${API_URL}/getRoute`),
          axios.get(`${API_URL}/getStage`),
          axios.get(`${API_URL}/getdrivers`),
          axios.get(`${API_URL}/getTraveller`)
        ]);

        setOverviewData({
          vehicles: Array.isArray(vehicleRes.data) ? vehicleRes.data : [],
          routes: Array.isArray(routeRes.data) ? routeRes.data : [],
          stages: Array.isArray(stageRes.data) ? stageRes.data : [],
          drivers: Array.isArray(driverRes.data) ? driverRes.data : [],
          travellers: Array.isArray(travellerRes.data) ? travellerRes.data : []
        });
        setError("");
      } catch (fetchError) {
        console.error("Failed to fetch overview data", fetchError);
        setOverviewData({
          vehicles: [],
          routes: [],
          stages: [],
          drivers: [],
          travellers: []
        });
        setError("");
      } finally {
        setLoading(false);
      }
    };

    fetchOverviewData();
  }, []);

  const summaryCards = [
    {
      key: "routes",
      label: "Routes",
      value: counts?.route ?? overviewData.routes.length,
      icon: FaRoute,
      description: "Browse route cities and open city-wise route details."
    },
    {
      key: "stages",
      label: "Stages",
      value: counts?.stage ?? overviewData.stages.length,
      icon: FaMapMarkerAlt,
      description: "Open cities first, then inspect the stages for that city."
    },
    {
      key: "vehicles",
      label: "Vehicles",
      value: counts?.vehicle ?? overviewData.vehicles.length,
      icon: FaBus,
      description: "See buses horizontally and open each bus profile."
    },
    {
      key: "travellers",
      label: "Travellers",
      value: counts?.traveller ?? overviewData.travellers.length,
      icon: FaUsers,
      description: "Search travellers and click any record to view details."
    },
    {
      key: "drivers",
      label: "Drivers",
      value: counts?.driver ?? overviewData.drivers.length,
      icon: FaUserTie,
      description: "Search drivers and open each driver detail card."
    },
    {
      key: "washing",
      label: "Upcoming Washes",
      value: upcomingWashes.length,
      icon: FaShower,
      description: "Buses scheduled for washing over the next seven days."
    }
  ];

  const cityOptions = useMemo(() => {
    if (activeSection === "routes") {
      return buildCityGroups(overviewData.routes, (item) => item.city);
    }
    if (activeSection === "stages") {
      return buildCityGroups(overviewData.stages, (item) => item.city);
    }
    return [];
  }, [activeSection, overviewData.routes, overviewData.stages]);

  const routeAssignments = useMemo(() => {
    const driversByVehicle = new Map(
      overviewData.drivers.map((driver) => [driver.vehicleid, driver])
    );

    const assignments = new Map();

    overviewData.vehicles.forEach((vehicle) => {
      const routeId = vehicle.routeid;
      if (!routeId) return;

      const existingAssignments = assignments.get(routeId) || [];
      const assignedDriver = driversByVehicle.get(vehicle.vehicleid);

      existingAssignments.push({
        busNo: vehicle.vehicleid || "N/A",
        busRegNo: vehicle.registrationno || "N/A",
        driverName: assignedDriver?.staffname || "Driver not assigned",
        driverCode: assignedDriver?.staffcode || "N/A"
      });

      assignments.set(routeId, existingAssignments);
    });

    return assignments;
  }, [overviewData.drivers, overviewData.vehicles]);

  const itemsBySection = useMemo(() => {
    switch (activeSection) {
      case "routes":
        return overviewData.routes
          .filter((item) => !selectedCity || item.city === selectedCity)
          .sort((a, b) => String(a.routename || "").localeCompare(String(b.routename || "")));
      case "stages":
        return overviewData.stages
          .filter((item) => !selectedCity || item.city === selectedCity)
          .sort((a, b) => String(a.stagename || "").localeCompare(String(b.stagename || "")));
      case "vehicles":
        return [...overviewData.vehicles].sort((a, b) => String(a.vehicleid || "").localeCompare(String(b.vehicleid || "")));
      case "travellers":
        return filterBySearch(overviewData.travellers, searchText, ["name", "rollno", "branch", "city", "routeid", "stage"]);
      case "drivers":
        return filterBySearch(overviewData.drivers, searchText, ["staffname", "staffcode", "vehicleid", "routename", "city"]);
      default:
        return [];
    }
  }, [activeSection, overviewData, searchText, selectedCity]);

  useEffect(() => {
    const nextItem = itemsBySection[0] || null;

    if (!selectedItem) {
      setSelectedItem(nextItem);
      return;
    }

    const stillExists = itemsBySection.some((item) => getItemKey(activeSection, item) === getItemKey(activeSection, selectedItem));
    if (!stillExists) {
      setSelectedItem(nextItem);
    }
  }, [activeSection, itemsBySection, selectedItem]);

  const activeSummary = summaryCards.find((card) => card.key === activeSection);

  const handleSummaryCardClick = (key) => {
    if (key === "washing") {
      document.getElementById("upcoming-washing-section")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    setActiveSection(key);
    setSelectedCity("");
    setSelectedItem(null);
    setSearchText("");
  };

  const handleCityClick = (city) => {
    setSelectedCity(city);
    setSelectedItem(null);
  };

  return (
    <div className="dashboard-page">
      <DashboardHero activeLabel={activeSummary?.label || "Routes"} />

      <DashboardSummaryGrid
        summaryCards={summaryCards}
        activeSection={activeSection}
        onCardClick={handleSummaryCardClick}
      />

      {loading ? <p className="dashboard-state-message">Loading overview details...</p> : null}
      {error ? <p className="dashboard-state-message error">{error}</p> : null}

      {!loading && !error ? (
        <section className="dashboard-workspace">
          {(activeSection === "routes" || activeSection === "stages") && (
            <CitySelector
              cityOptions={cityOptions}
              selectedCity={selectedCity}
              activeSection={activeSection}
              onSelectCity={handleCityClick}
            />
          )}

          {(activeSection === "travellers" || activeSection === "drivers") && (
            <DashboardSearchBar
              searchText={searchText}
              onSearchChange={setSearchText}
              activeSection={activeSection}
            />
          )}

          <div className="dashboard-browser-layout">
            <div className="dashboard-explorer-card">
              <div className="dashboard-detail-header">
                <h4>{getExplorerTitle(activeSection, selectedCity)}</h4>
                <span>{itemsBySection.length} records</span>
              </div>

              {activeSection === "vehicles" ? (
                <VehicleStrip
                  items={itemsBySection}
                  selectedItem={selectedItem}
                  onSelectItem={setSelectedItem}
                  activeSection={activeSection}
                />
              ) : (
                <ExplorerList
                  items={itemsBySection}
                  selectedItem={selectedItem}
                  onSelectItem={setSelectedItem}
                  activeSection={activeSection}
                />
              )}
            </div>

            <ItemDetailPanel
              activeSection={activeSection}
              selectedItem={selectedItem}
              routeAssignments={routeAssignments}
            />
          </div>
        </section>
      ) : null}

      <UpcomingWashingSection
        upcomingWashes={upcomingWashes}
        washToday={washToday}
        washingLoading={washingLoading}
        onRefresh={fetchWashSchedules}
        onViewFullSchedule={() => navigate("/home/bus-washing")}
      />
    </div>
  );
};

export default Dashboard;
