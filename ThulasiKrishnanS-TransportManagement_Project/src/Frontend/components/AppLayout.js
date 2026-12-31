import React, { useEffect, useState, useMemo } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";
// Lucide React VS Code Sidebar Icons
import {
  LayoutDashboard,
  BusFront,
  Route as RouteIcon,
  Users,
  UserRound,
  Wrench,
  CalendarDays,
  CreditCard,
  ChartNoAxesCombined,
  MapPin,
  Bell,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  ChevronRight,
  Search,
  LogOut,
  FileText,
  PlusCircle,
  X
} from "lucide-react";
import "../styles/Home.css";
import "../styles/AppLayout.css";
import useEmergencyAlerts from "./emergency/useEmergencyAlerts";
import { signOut } from "../auth";
import { EmergencyBanner, EmergencyBell } from "./emergency/EmergencyAlertCenter";
import EmergencyAlertDrawer from "./emergency/EmergencyAlertDrawer";

/**
 * Shared admin shell: a full-height sidebar that never moves, and a main
 * area that is the only scrolling region. Every admin page renders inside
 * the <Outlet /> below via nested routes under /home.
 */
const AppLayout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [time, setTime] = useState(new Date());
  const [activeView, setActiveView] = useState("Dashboard");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [activeSection, setActiveSection] = useState("overview");
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [searchFilter, setSearchFilter] = useState("");

  // Live emergency alerts from drivers (Socket.IO + 10 s polling fallback)
  const emergency = useEmergencyAlerts();
  const [openAlertId, setOpenAlertId] = useState(null);

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Keyboard shortcut Ctrl+B or Cmd+B to toggle side panel
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setIsSidebarOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const openView = (label, path) => {
    setActiveView(label);
    if (path) {
      navigate(`/home/${path}`);
    }
  };

  const showDashboard = () => {
    setActiveView("Dashboard");
    navigate("/home");
  };

  // Used by child pages (e.g. dashboard cards) to jump to a section
  const openPage = (sectionId, label, path) => {
    setActiveSection(sectionId);
    setIsSidebarOpen(true);
    openView(label, path);
  };

  const handleOpenTracking = () => openPage("tracking", "Live Bus Location", "buslocation");

  const formattedDate = time.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });

  const formattedTime = time.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });

  const isSubRoute = location.pathname !== "/home" && location.pathname !== "/home/";
  const isUnifiedMasterPage =
    location.pathname.includes("vehiclemaster") ||
    location.pathname.includes("routemaster") ||
    location.pathname.includes("viewroute") ||
    location.pathname.includes("stagemaster") ||
    location.pathname.includes("viewstage") ||
    location.pathname.includes("cost") ||
    location.pathname.includes("viewtraveller") ||
    location.pathname.includes("addtraveller") ||
    location.pathname.includes("bus-lookup") ||
    location.pathname.includes("student-attendance") ||
    location.pathname.includes("internship-placement") ||
    location.pathname.includes("viewdriver") ||
    location.pathname.includes("adddriver") ||
    location.pathname.includes("leave-request") ||
    location.pathname.includes("driver-query") ||
    location.pathname.includes("maintenance") ||
    location.pathname.includes("breakdown") ||
    location.pathname.includes("bus-washing") ||
    location.pathname.includes("bus-seating") ||
    location.pathname.includes("bus-fees") ||
    location.pathname.includes("bus-pending-fees") ||
    location.pathname.includes("capacity") ||
    location.pathname.includes("buslocation") ||
    location.pathname.includes("complaints") ||
    location.pathname.includes("emergency-route-requests") ||
    location.pathname.includes("emergency-logs") ||
    location.pathname.includes("/home/privacy") ||
    activeView === "Vehicle Master" ||
    activeView === "Permit Master" ||
    activeView === "Insurance Master" ||
    activeView === "Fitness Certificate Master" ||
    activeView === "Route Master" ||
    activeView === "Stage Master" ||
    activeView === "Cost Details" ||
    activeView === "Traveller Records" ||
    activeView === "View Travellers" ||
    activeView === "Add Traveller" ||
    activeView === "Student & Staff Lookup" ||
    activeView === "Student Attendance" ||
    activeView === "Internship & Placement Students" ||
    activeView === "Driver Records" ||
    activeView === "View Drivers" ||
    activeView === "Driver Management" ||
    activeView === "Leave Requests" ||
    activeView === "Driver Queries" ||
    activeView === "Service History & Schedule" ||
    activeView === "Bus Maintenance & Service Management" ||
    activeView === "Auto Replacement & Dispatches" ||
    activeView === "Bus Breakdown – Automatic Replacement Engine" ||
    activeView === "Bus Washing & Cleaning Schedule" ||
    activeView === "Bus Washing Schedule & Bay Management" ||
    activeView === "Bus Seating Chart & Layout" ||
    activeView === "Bus Seating Allocation & Digital Chart" ||
    activeView === "Bus Fees & Excel Format" ||
    activeView === "Bus Fees Management & Excel Format" ||
    activeView === "Bus Fees Pending Defaulters List" ||
    activeView === "Bus Seating & Route Load" ||
    activeView === "Bus Capacity & Route Utilization Portal" ||
    activeView === "Capacity Management" ||
    activeView === "Live Bus Location" ||
    activeView === "Live Bus Tracking" ||
    activeView === "Passenger Feedback Portal" ||
    activeView === "Complaint & Feedback Management Portal" ||
    activeView === "Complaint Management" ||
    activeView === "Emergency Logs" ||
    activeView === "Privacy Center";

  const isLiveTracking =
    location.pathname.includes("buslocation") || activeView === "Live Bus Location";

  const navigationSections = useMemo(
    () => [
      {
        id: "overview",
        title: "Overview",
        tooltip: "Dashboard & Overview",
        icon: LayoutDashboard,
        groups: [
          {
            groupTitle: "Dashboards",
            items: [
              { label: "Dashboard", action: showDashboard, type: "view", path: "" },
              {
                label: "Centralized Transport Command",
                action: () =>
                  openView("Centralized Transport Command Dashboard", "centralized-dashboard"),
                type: "view",
                path: "centralized-dashboard"
              }
            ]
          }
        ]
      },
      {
        id: "vehicle",
        title: "Bus & Fleet Master",
        tooltip: "Bus Management",
        icon: BusFront,
        groups: [
          {
            groupTitle: "Vehicles",
            items: [
              {
                label: "Vehicle Master",
                action: () => openView("Vehicle Master", "vehiclemaster"),
                type: "view",
                path: "vehiclemaster"
              }
            ]
          },
          {
            groupTitle: "Permits",
            items: [
              {
                label: "Permit Master",
                action: () => openView("Permit Master", "vehiclemaster/viewpermit"),
                type: "view",
                path: "vehiclemaster/viewpermit"
              }
            ]
          },
          {
            groupTitle: "Insurance",
            items: [
              {
                label: "Insurance Master",
                action: () => openView("Insurance Master", "vehiclemaster/viewinsurance"),
                type: "view",
                path: "vehiclemaster/viewinsurance"
              }
            ]
          },
          {
            groupTitle: "Fitness Certificate",
            items: [
              {
                label: "Fitness Certificate Master",
                action: () => openView("Fitness Certificate Master", "vehiclemaster/viewfc"),
                type: "view",
                path: "vehiclemaster/viewfc"
              }
            ]
          }
        ]
      },
      {
        id: "route",
        title: "Route & Stage Management",
        tooltip: "Route Management",
        icon: RouteIcon,
        groups: [
          {
            groupTitle: "Routes",
            items: [
              {
                label: "Route Master",
                action: () => openView("Route Master", "viewroute"),
                type: "view",
                path: "viewroute"
              }
            ]
          },
          {
            groupTitle: "Stages",
            items: [
              {
                label: "Stage Master",
                action: () => openView("Stage Master", "viewstage"),
                type: "view",
                path: "viewstage"
              }
            ]
          },
          {
            groupTitle: "Route Costing",
            items: [
              {
                label: "Cost Details",
                action: () => openView("Cost Details", "cost"),
                type: "view",
                path: "cost"
              }
            ]
          },
          {
            groupTitle: "Emergency Detours",
            items: [
              {
                label: "Emergency Logs",
                action: () => openView("Emergency Logs", "emergency-logs"),
                type: "view",
                path: "emergency-logs"
              }
            ]
          }
        ]
      },
      {
        id: "traveller",
        title: "Traveller & Passenger",
        tooltip: "Traveller / Passenger Management",
        icon: Users,
        groups: [
          {
            groupTitle: "Travellers",
            items: [
              {
                label: "View Travellers",
                action: () => openView("View Travellers", "viewtraveller"),
                type: "view",
                path: "viewtraveller"
              }
            ]
          },
          {
            groupTitle: "Intelligence & Attendance",
            items: [
              {
                label: "Student & Staff Lookup",
                action: () => openView("Student & Staff Lookup", "bus-lookup"),
                type: "view",
                path: "bus-lookup"
              },
              {
                label: "Student Attendance",
                action: () => openView("Student Attendance", "student-attendance"),
                type: "view",
                path: "student-attendance"
              },
              {
                label: "Internship & Placement Students",
                action: () => openView("Internship & Placement Students", "internship-placement"),
                type: "view",
                path: "internship-placement"
              }
            ]
          }
        ]
      },
      {
        id: "driver",
        title: "Driver Administration",
        tooltip: "Driver Management",
        icon: UserRound,
        groups: [
          {
            groupTitle: "Driver Records",
            items: [
              {
                label: "View Drivers",
                action: () => openView("Driver Management", "viewdriver"),
                type: "view",
                path: "viewdriver"
              },
              {
                label: "Leave Requests",
                action: () => openView("Leave Requests", "leave-request"),
                type: "view",
                path: "leave-request"
              },
              {
                label: "Driver Queries",
                action: () => openView("Driver Queries", "driver-query"),
                type: "view",
                path: "driver-query"
              },
              {
                label: "Emergency Logs",
                action: () => openView("Emergency Logs", "emergency-logs"),
                type: "view",
                path: "emergency-logs"
              }
            ]
          }
        ]
      },
      {
        id: "maintenance",
        title: "Vehicle Maintenance",
        tooltip: "Vehicle Maintenance",
        icon: Wrench,
        groups: [
          {
            groupTitle: "Service & Maintenance",
            items: [
              {
                label: "Service History & Schedule",
                action: () => openView("Service History & Schedule", "maintenance"),
                type: "view",
                path: "maintenance"
              },
              {
                label: "Auto Replacement & Dispatches",
                action: () => openView("Auto Replacement & Dispatches", "breakdown"),
                type: "view",
                path: "breakdown"
              },
              {
                label: "Bus Washing & Cleaning Schedule",
                action: () => openView("Bus Washing & Cleaning Schedule", "bus-washing"),
                type: "view",
                path: "bus-washing"
              }
            ]
          }
        ]
      },
      {
        id: "seating",
        title: "Scheduling & Seating",
        tooltip: "Scheduling",
        icon: CalendarDays,
        groups: [
          {
            groupTitle: "Seating Allocation",
            items: [
              {
                label: "Bus Seating Chart & Layout",
                action: () => openView("Bus Seating Allocation & Digital Chart", "bus-seating"),
                type: "view",
                path: "bus-seating"
              }
            ]
          }
        ]
      },
      {
        id: "fees",
        title: "Bus Fees Management",
        tooltip: "Fees & Accounts",
        icon: CreditCard,
        groups: [
          {
            groupTitle: "Fee Collections",
            items: [
              {
                label: "Bus Fees & Excel Format",
                action: () => openView("Bus Fees Management & Excel Format", "bus-fees"),
                type: "view",
                path: "bus-fees"
              }
            ]
          }
        ]
      },
      {
        id: "analytics",
        title: "Capacity & Analytics",
        tooltip: "Reports and Analytics",
        icon: ChartNoAxesCombined,
        groups: [
          {
            groupTitle: "Route Utilization",
            items: [
              {
                label: "Bus Seating & Route Load",
                action: () => openView("Bus Seating & Route Load", "capacity"),
                type: "view",
                path: "capacity"
              }
            ]
          }
        ]
      },
      {
        id: "tracking",
        title: "Live Tracking",
        tooltip: "Live Tracking",
        icon: MapPin,
        groups: [
          {
            groupTitle: "Fleet GPS",
            items: [
              {
                label: "Live Bus Location",
                action: handleOpenTracking,
                type: "view",
                path: "buslocation"
              }
            ]
          }
        ]
      },
      {
        id: "privacy",
        title: "Privacy & Compliance",
        tooltip: "Privacy & Compliance (DPDP)",
        icon: ShieldCheck,
        groups: [
          {
            groupTitle: "Data Protection",
            items: [
              {
                label: "Privacy Center",
                action: () => openView("Privacy Center", "privacy"),
                type: "view",
                path: "privacy"
              }
            ]
          }
        ]
      },
      {
        id: "complaints",
        title: "Feedback & Complaints",
        tooltip: "Notifications & Feedback",
        icon: Bell,
        groups: [
          {
            groupTitle: "Passenger Portal",
            items: [
              {
                label: "Passenger Feedback Portal",
                action: () => openView("Passenger Feedback Portal", "complaints"),
                type: "view",
                path: "complaints"
              }
            ]
          }
        ]
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Sync activeSection and activeView with current route
  useEffect(() => {
    const rawPath = location.pathname.replace(/^\/home\/?/, "");

    if (!rawPath) {
      setActiveSection("overview");
      setActiveView("Dashboard");
      return;
    }

    // 1. Prioritize exact route match
    for (const sec of navigationSections) {
      for (const group of sec.groups) {
        for (const item of group.items) {
          if (item.path && rawPath === item.path) {
            setActiveSection(sec.id);
            setActiveView(item.label);
            return;
          }
        }
      }
    }

    // 2. Fallback to prefix matching for sub-routes
    for (const sec of navigationSections) {
      for (const group of sec.groups) {
        for (const item of group.items) {
          if (item.path && rawPath.startsWith(item.path + "/")) {
            setActiveSection(sec.id);
            setActiveView(item.label);
            return;
          }
        }
      }
    }
  }, [location.pathname, navigationSections]);

  const handleActivityIconClick = (sectionId) => {
    const targetSection = navigationSections.find((s) => s.id === sectionId);
    if (!targetSection) return;

    setActiveSection(sectionId);
    setIsSidebarOpen(true);
    setSearchFilter("");

    // Trigger the section's primary view action to navigate directly to that tab
    const firstItem = targetSection.groups?.[0]?.items?.[0];
    if (firstItem && typeof firstItem.action === "function") {
      firstItem.action();
    }

    if (window.innerWidth <= 840) {
      setIsSidebarOpen(false);
    }
  };

  const toggleGroup = (groupTitle) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupTitle]: !prev[groupTitle]
    }));
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/login");
  };

  const currentSection =
    navigationSections.find((s) => s.id === activeSection) || navigationSections[0];

  const outletContext = {
    openPage,
    openTracking: handleOpenTracking,
    emergency: { lastChangeAt: emergency.lastChangeAt, openAlert: setOpenAlertId }
  };

  return (
    <div className="app-layout">
      {/* Mobile Backdrop */}
      {isSidebarOpen && (
        <div
          className="vscode-backdrop"
          onClick={() => setIsSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ================= SIDEBAR (full height, never scrolls with the page) ================= */}
      <aside className="vscode-sidebar app-sidebar" aria-label="Main Navigation">
        {/* Narrow Activity Bar (Icon-only) */}
        <nav className="vscode-activity-bar" aria-label="Activity Bar">
          <div className="activity-bar-top">
            {navigationSections.map((section) => {
              const IconComponent = section.icon;
              const isSectionActive = activeSection === section.id;

              return (
                <button
                  key={section.id}
                  type="button"
                  className={`activity-icon-btn ${isSectionActive ? "active" : ""}`}
                  onClick={() => handleActivityIconClick(section.id)}
                  aria-label={section.tooltip}
                  aria-pressed={isSectionActive}
                >
                  <IconComponent size={20} strokeWidth={1.8} className="activity-icon" />
                  <span className="activity-tooltip" role="tooltip">
                    {section.tooltip}
                  </span>
                </button>
              );
            })}

            <div className="activity-bar-separator" />

            <button
              type="button"
              className="activity-icon-btn logout-activity-btn"
              onClick={handleSignOut}
              aria-label="Sign Out"
            >
              <LogOut size={20} strokeWidth={1.8} className="activity-icon" />
              <span className="activity-tooltip" role="tooltip">
                Sign Out
              </span>
            </button>
          </div>
        </nav>

        {/* Secondary Submenu Panel */}
        <section
          className={`vscode-secondary-panel ${isSidebarOpen ? "open" : "collapsed"}`}
          aria-label={`${currentSection.title} submenu`}
          aria-hidden={!isSidebarOpen}
        >
          {/* Panel Header */}
          <div className="secondary-panel-header">
            <div className="panel-title-block">
              <span className="panel-title-kicker">Section</span>
              <h2 className="panel-title">{currentSection.title}</h2>
            </div>
            <button
              type="button"
              className="panel-close-btn"
              onClick={() => setIsSidebarOpen(false)}
              aria-label="Close section panel"
              title="Close panel"
            >
              <PanelLeftClose size={16} strokeWidth={2} />
            </button>
          </div>

          {/* Quick Filter Search */}
          <div className="submenu-search-container">
            <div className="submenu-search-box">
              <Search size={14} strokeWidth={2} className="search-icon" />
              <input
                type="text"
                placeholder="Filter actions & records..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="submenu-search-input"
                aria-label="Filter submenu items"
              />
              {searchFilter && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => setSearchFilter("")}
                  aria-label="Clear filter"
                >
                  <X size={12} strokeWidth={2} />
                </button>
              )}
            </div>
          </div>

          {/* Submenu Groups & Links (scrolls on its own if taller than the screen) */}
          <div className="secondary-panel-content">
            {currentSection.groups.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.groupTitle]);
              const filteredItems = group.items.filter((item) =>
                item.label.toLowerCase().includes(searchFilter.toLowerCase())
              );

              if (searchFilter && filteredItems.length === 0) {
                return null;
              }

              return (
                <div key={group.groupTitle} className="submenu-group">
                  <button
                    type="button"
                    className="submenu-group-header"
                    onClick={() => toggleGroup(group.groupTitle)}
                    aria-expanded={!isCollapsed}
                  >
                    <span className="submenu-chevron">
                      {isCollapsed ? (
                        <ChevronRight size={13} strokeWidth={2.2} />
                      ) : (
                        <ChevronDown size={13} strokeWidth={2.2} />
                      )}
                    </span>
                    <span className="submenu-group-title">{group.groupTitle}</span>
                    <span className="submenu-group-count">{filteredItems.length}</span>
                  </button>

                  {!isCollapsed && (
                    <div className="submenu-items-list">
                      {filteredItems.map((item) => {
                        const isActive = activeView === item.label;

                        return (
                          <button
                            key={item.label}
                            type="button"
                            className={`submenu-item-btn ${isActive ? "active" : ""}`}
                            onClick={() => {
                              item.action();
                              if (window.innerWidth <= 840) {
                                setIsSidebarOpen(false);
                              }
                            }}
                          >
                            <span className="submenu-item-icon">
                              {item.type === "add" ? (
                                <PlusCircle size={14} strokeWidth={2} />
                              ) : (
                                <FileText size={14} strokeWidth={2} />
                              )}
                            </span>
                            <span className="submenu-item-label">{item.label}</span>
                            {isActive && <span className="active-indicator" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </aside>

      {/* ================= MAIN AREA (the ONLY scrolling region) ================= */}
      <main className="app-main">
        {/* Emergency banner + top header (stick together at the top of the scrolling area) */}
        <div className="app-main-top">
        <EmergencyBanner alerts={emergency.alerts} onOpen={setOpenAlertId} />
        <header className="home-header">
          <div className="home-header-left">
            <button
              type="button"
              className="sidebar-toggle-btn header-toggle"
              onClick={() => setIsSidebarOpen((prev) => !prev)}
              aria-label={isSidebarOpen ? "Collapse navigation panel" : "Expand navigation panel"}
              title={isSidebarOpen ? "Collapse navigation (Ctrl+B)" : "Expand navigation (Ctrl+B)"}
            >
              {isSidebarOpen ? (
                <PanelLeftClose size={20} strokeWidth={1.8} />
              ) : (
                <PanelLeftOpen size={20} strokeWidth={1.8} />
              )}
            </button>
            <div className="home-header-copy">
              <p className="home-header-kicker">National Engineering College</p>
              <h1 className="home-header-title">Transport Management Portal</h1>
              <p className="home-header-subtitle">
                Academic mobility operations, fleet records, and daily administration
              </p>
            </div>
          </div>

          <div className="home-header-meta">
            <EmergencyBell alerts={emergency.alerts} newAlert={emergency.newAlert} onOpen={setOpenAlertId} />
            <div className="live-clock">
              <span className="clock-label">Campus Time</span>
              <strong>{formattedTime}</strong>
              <span>{formattedDate}</span>
            </div>
            <button type="button" className="logout-btn" onClick={handleSignOut}>
              <LogOut size={16} strokeWidth={2} />
              <span>Sign Out</span>
            </button>
          </div>
        </header>
        </div>

        <div
          className={`content-area ${!isSidebarOpen ? "expanded-view" : ""} ${
            isLiveTracking ? "live-tracking-mode" : ""
          }`}
        >
          {!isUnifiedMasterPage && (
            <div className="content-topbar">
              <div className="topbar-title-block">
                <div className="topbar-breadcrumb">
                  <span className="breadcrumb-link" onClick={showDashboard}>Dashboard</span>
                  {isSubRoute ? (
                    <>
                      <span className="breadcrumb-separator">/</span>
                      <span className="breadcrumb-section">
                        {navigationSections.find((s) => s.id === activeSection)?.title || "Vehicle Master"}
                      </span>
                      <span className="breadcrumb-separator">/</span>
                      <span className="breadcrumb-current">{activeView}</span>
                    </>
                  ) : (
                    <>
                      <span className="breadcrumb-separator">/</span>
                      <span className="breadcrumb-current">Operational Overview</span>
                    </>
                  )}
                </div>
                <h2 className="topbar-heading">
                  {isSubRoute ? activeView : "Operations Dashboard"}
                </h2>
              </div>
              <div className="topbar-actions">
                {isSubRoute ? (
                  <button type="button" className="secondary-action" onClick={showDashboard}>
                    <LayoutDashboard size={15} style={{ marginRight: "6px" }} />
                    <span>Back to Dashboard</span>
                  </button>
                ) : (
                  <span className="topbar-badge-live">
                    <span className="badge-pulse-dot" />
                    Live Fleet Active
                  </span>
                )}
              </div>
            </div>
          )}

          <section className="content-panel">
            <div className="portal-view-transition" key={location.pathname}>
              {isSubRoute ? (
                <div className="form-container">
                  <Outlet context={outletContext} />
                </div>
              ) : (
                <Outlet context={outletContext} />
              )}
            </div>
          </section>
        </div>
      </main>

      {openAlertId && (
        <EmergencyAlertDrawer
          alertId={openAlertId}
          onClose={() => setOpenAlertId(null)}
          onChanged={emergency.upsert}
        />
      )}
    </div>
  );
};

export default AppLayout;
