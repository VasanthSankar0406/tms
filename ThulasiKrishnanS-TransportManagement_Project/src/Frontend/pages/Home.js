import React, { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import axios from "axios";
import { API_URL } from "../config";
import Dashboard from "./Dashboard";

/**
 * Index page for /home. The sidebar, header and scrolling are handled
 * by <AppLayout />; this page only renders the operations dashboard.
 */
const Home = () => {
  const { openPage, openTracking } = useOutletContext();
  const [counts, setCounts] = useState({
    vehicle: 0,
    route: 0,
    traveller: 0,
    driver: 0,
    stage: 0
  });

  useEffect(() => {
    const fetchCounts = async () => {
      try {
        const [vehicleRes, routeRes, travellerRes, driverRes, stageRes] =
          await Promise.all([
            axios.get(`${API_URL}/count/vehicle`),
            axios.get(`${API_URL}/count/route`),
            axios.get(`${API_URL}/count/traveller`),
            axios.get(`${API_URL}/count/driver`),
            axios.get(`${API_URL}/count/stage`)
          ]);

        setCounts({
          vehicle: vehicleRes.data.count,
          route: routeRes.data.count,
          traveller: travellerRes.data.count,
          driver: driverRes.data.count,
          stage: stageRes.data.count
        });
      } catch (error) {
        console.error("Failed to fetch dashboard counts", error);
      }
    };

    fetchCounts();
  }, []);

  const handleDashboardCardClick = (type) => {
    switch (type) {
      case "vehicles":
        openPage("vehicle", "Vehicle Master", "vehiclemaster");
        break;
      case "routes":
        openPage("route", "Route Master", "viewroute");
        break;
      case "travellers":
        openPage("traveller", "View Travellers", "viewtraveller");
        break;
      case "drivers":
        openPage("driver", "Driver Records", "viewdriver");
        break;
      case "stages":
        openPage("route", "Stage Master", "viewstage");
        break;
      default:
        break;
    }
  };

  return (
    <Dashboard
      counts={counts}
      onCardClick={handleDashboardCardClick}
      onOpenTracking={openTracking}
    />
  );
};

export default Home;
