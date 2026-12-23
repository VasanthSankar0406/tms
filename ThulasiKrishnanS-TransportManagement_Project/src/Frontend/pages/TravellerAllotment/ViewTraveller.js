import React, { useEffect, useMemo, useState, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import axios from "axios";
import * as XLSX from "xlsx";
import {
  RotateCcw,
  FileSpreadsheet,
  FileText,
  Trash2,
  Pencil,
  X,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Route as RouteIcon,
  Bus,
  Users,
  Plus,
  UploadCloud,
  Download,
  Loader2,
  Check,
  Lock,
  List,
  LayoutGrid
} from "lucide-react";
import "../../styles/ViewTraveller.css";
import "../../styles/InternshipPlacement.css";
import { exportToExcel, exportTravellersToPDF } from "../ReportGenerator";
import { API_URL } from "../../config";

const yearCategories = [
  { value: "all", label: "All Passengers" },
  { value: "1styear", label: "1st Year" },
  { value: "2ndyear", label: "2nd Year" },
  { value: "3rdyear", label: "3rd Year" },
  { value: "4thyear", label: "4th Year" },
  { value: "staff", label: "Staff Members" }
];

const studentYearOptions = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year"
];

const staffTypeOptions = [
  "Teaching",
  "Non Teaching"
];

const DEFAULT_CITIES = [
  "Kovilpatti",
  "Thoothukudi",
  "Tirunelveli",
  "Sattur",
  "Virudhunagar",
  "Vilathikulam",
  "Sivakasi",
  "Kayathar",
  "Sankarankovil",
  "Kalugumalai"
];

const emptyFormData = {
  name: "",
  rollno: "",
  role: "Student",
  year: "",
  stafftype: "",
  branch: "",
  phoneno: "",
  city: "",
  routeid: "",
  stage: ""
};

const normalizeKey = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// Normalization helper for year comparisons
const normalize = (str) => String(str || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const yearLevel = (value) => {
  const normalized = normalize(value);
  const aliases = {
    "1": "1styear", "1st": "1styear", "1styear": "1styear", first: "1styear", firstyear: "1styear", i: "1styear", iyear: "1styear",
    "2": "2ndyear", "2nd": "2ndyear", "2ndyear": "2ndyear", second: "2ndyear", secondyear: "2ndyear", ii: "2ndyear", iiyear: "2ndyear",
    "3": "3rdyear", "3rd": "3rdyear", "3rdyear": "3rdyear", third: "3rdyear", thirdyear: "3rdyear", iii: "3rdyear", iiiyear: "3rdyear",
    "4": "4thyear", "4th": "4thyear", "4thyear": "4thyear", fourth: "4thyear", fourthyear: "4thyear", iv: "4thyear", ivyear: "4thyear"
  };
  if (aliases[normalized]) return aliases[normalized];
  const embedded = normalized.match(/(?:^|year)(1st|2nd|3rd|4th|first|second|third|fourth|i{1,3}|iv|[1-4])(?:year)?$/);
  if (!embedded) return "";
  return aliases[embedded[1]] || "";
};

const isStaffMember = (t) => {
  if (!t) return false;
  const role = String(t.role || "").trim().toLowerCase();
  const stafftype = String(t.stafftype || "").trim().toLowerCase();
  return role === "staff" || stafftype.length > 0;
};

const getCell = (row, aliases) => {
  const cells = new Map(
    Object.entries(row || {}).map(([key, value]) => [normalizeKey(key), value])
  );
  for (const alias of aliases) {
    const value = cells.get(normalizeKey(alias));
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return String(value).trim();
    }
  }
  return "";
};

// ---------------------------------------------------------------------------
// Filter helpers (shared by the table, dependent dropdowns, counts & summary)
// ---------------------------------------------------------------------------
const NO_DEPT = "__none__";
const deptValueOf = (t) =>
  String(t.branch || t.department || "").trim().toUpperCase() || NO_DEPT;
const deptLabel = (key) => (key === NO_DEPT ? "No Dept" : key);
const cityOf = (t) => String(t.city || t.place || "").trim();
const stageOf = (t) => String(t.stage_name || t.stage || t.point || "").trim();
const routeOf = (t) => String(t.routeid ?? "").trim();
// "Unallocated" = no route OR no bus assigned
const isUnallocated = (t) => !routeOf(t) || !String(t.busno ?? "").trim();
const fileSlug = (value) => String(value || "").replace(/[^A-Za-z0-9]+/g, "");

/**
 * True when traveller `t` passes every active filter in `f`.
 * Filters named in `skip` are ignored — used to compute faceted counts and
 * dependent dropdown options (e.g. route options ignore the route filter).
 */
const matchesFilters = (t, f, skip = []) => {
  const use = (key) => !skip.includes(key);
  const isStaff = isStaffMember(t);

  // Year tabs apply to students only; Staff Members tab shows staff only
  if (use("category") && f.category !== "all") {
    if (f.category === "staff") {
      if (!isStaff) return false;
    } else if (isStaff || yearLevel(t.year) !== f.category) {
      return false;
    }
  }

  if (use("passengerType")) {
    if (f.passengerType === "Student" && isStaff) return false;
    if (f.passengerType === "Staff" && !isStaff) return false;
  }

  if (use("department") && f.department && deptValueOf(t) !== f.department) return false;

  if (
    use("rollNumber") &&
    f.rollNumber &&
    String(t.rollno ?? "").trim().toLowerCase() !== f.rollNumber.trim().toLowerCase()
  ) {
    return false;
  }

  if (use("routeId") && f.routeId && routeOf(t).toLowerCase() !== f.routeId.trim().toLowerCase()) {
    return false;
  }

  if (use("city") && f.city && cityOf(t).toLowerCase() !== f.city.trim().toLowerCase()) {
    return false;
  }

  if (use("stage") && f.stage && stageOf(t).toLowerCase() !== f.stage.trim().toLowerCase()) {
    return false;
  }

  if (use("unallocatedOnly") && f.unallocatedOnly && !isUnallocated(t)) return false;

  return true;
};

/**
 * Distinct dropdown options with counts, built from a (faceted) pool.
 * The currently selected value is always kept so the <select> never loses it.
 */
const buildOptions = (pool, getValue, selected) => {
  const map = new Map();
  pool.forEach((t) => {
    const value = getValue(t);
    if (!value) return;
    const key = value.toLowerCase();
    const entry = map.get(key);
    if (entry) entry.count += 1;
    else map.set(key, { value, count: 1 });
  });
  if (selected) {
    const key = selected.toLowerCase();
    if (map.has(key)) map.get(key).value = selected;
    else map.set(key, { value: selected, count: 0 });
  }
  return Array.from(map.values()).sort((a, b) =>
    a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: "base" })
  );
};

const ViewTraveller = ({ initialOpenAdd = false }) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Master Data
  const [travellers, setTravellers] = useState([]);
  const [routeList, setRouteList] = useState([]);
  // Students away today (Internship & Placement page), keyed by lower-case roll no
  const [awayByRoll, setAwayByRoll] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Live filter states (no search button)
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [passengerType, setPassengerType] = useState("");
  const [department, setDepartment] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [routeId, setRouteId] = useState("");
  const [city, setCity] = useState("");
  const [stage, setStage] = useState("");
  const [unallocatedOnly, setUnallocatedOnly] = useState(false);

  // "table" = traveller records, "summary" = year × department count grid
  const [viewMode, setViewMode] = useState("table");

  // Pagination state (5 rows per page matching other master pages)
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  // Modal State for Add & Edit
  const [showModal, setShowModal] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [modalFormData, setModalFormData] = useState(emptyFormData);
  const [modalStages, setModalStages] = useState([]);
  const [loadingModalStages, setLoadingModalStages] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalErrors, setModalErrors] = useState({});

  // Delete confirmation modal
  const [travellerToDelete, setTravellerToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Excel Import Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [importRole, setImportRole] = useState("Student");
  const [importFile, setImportFile] = useState(null);
  const [isImporting, setIsImporting] = useState(false);
  const [reviewRows, setReviewRows] = useState([]);
  const [reviewSelections, setReviewSelections] = useState({});
  const [reviewStages, setReviewStages] = useState({});
  const [savingRoll, setSavingRoll] = useState("");
  const fileInputRef = useRef(null);

  // 3-Second Auto-Dismissing Flash Card Notification
  const [flashCard, setFlashCard] = useState(null);
  const flashTimerRef = useRef(null);

  const showFlashCard = (message, type = "success", title = "") => {
    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
    }
    const defaultTitle = type === "success" ? "Success" : type === "danger" ? "Error" : "Notice";
    setFlashCard({
      message,
      type,
      title: title || defaultTitle,
      id: Date.now()
    });
    flashTimerRef.current = setTimeout(() => {
      setFlashCard(null);
    }, 3000);
  };

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Check if opened with initialOpenAdd or via URL param/state
  useEffect(() => {
    if (
      initialOpenAdd ||
      location.search.includes("action=add") ||
      location.pathname.includes("addtraveller")
    ) {
      handleOpenAddModal();
    }
  }, [initialOpenAdd, location.search, location.pathname]);

  // Fetch traveller records
  const fetchTravellers = async () => {
    try {
      setIsRefreshing(true);
      const response = await axios.get(`${API_URL}/getTraveller`);
      setTravellers(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error("Error fetching traveller data:", error);
      showFlashCard(
        error.response?.data?.message || "Could not load traveller records.",
        "danger",
        "Connection Error"
      );
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  // Fetch routes for dropdowns (stage filter options come from traveller records)
  const fetchStagesAndRoutes = async () => {
    try {
      const routeRes = await axios.get(`${API_URL}/getRoute`).catch(() => ({ data: [] }));
      if (Array.isArray(routeRes.data)) setRouteList(routeRes.data);
    } catch (error) {
      console.error("Error loading master data:", error);
    }
  };

  // Students currently away on internship / placement (for the name badge)
  const fetchAwayStudents = async () => {
    try {
      const { data } = await axios.get(`${API_URL}/api/internships/active`);
      const list = Array.isArray(data?.entries) ? data.entries : [];
      setAwayByRoll(new Map(list.map((e) => [String(e.rollno).trim().toLowerCase(), e])));
    } catch (error) {
      console.error("Could not load internship / placement status:", error);
    }
  };

  useEffect(() => {
    fetchTravellers();
    fetchStagesAndRoutes();
    fetchAwayStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // All active filters in one object so the same predicate drives the table,
  // the dependent dropdowns, every live count and the summary grid.
  const filters = useMemo(
    () => ({
      category: selectedCategory,
      passengerType,
      department,
      rollNumber,
      routeId,
      city,
      stage,
      unallocatedOnly
    }),
    [selectedCategory, passengerType, department, rollNumber, routeId, city, stage, unallocatedOnly]
  );

  // Rows shown in the table and exported to Excel / PDF
  const filteredData = useMemo(
    () => travellers.filter((t) => matchesFilters(t, filters)),
    [travellers, filters]
  );

  // Faceted pools: travellers matching every filter EXCEPT the named one(s).
  // Each control's options/counts come from its own pool, so all filters
  // narrow each other without a control hiding its own alternatives.
  const pools = useMemo(() => {
    const excluding = (...skip) => travellers.filter((t) => matchesFilters(t, filters, skip));
    return {
      category: excluding("category"),
      department: excluding("department"),
      unallocated: excluding("unallocatedOnly"),
      rollNumber: excluding("rollNumber"),
      routeId: excluding("routeId"),
      city: excluding("city"),
      stage: excluding("stage"),
      summary: excluding("category", "department")
    };
  }, [travellers, filters]);

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [filters, itemsPerPage]);

  // Master route list (used by the Add/Edit modal and import review — NOT filtered)
  const routeOptions = useMemo(() => {
    const map = new Map();
    routeList.forEach((r) => {
      if (r.routeid) {
        map.set(String(r.routeid), {
          routeid: String(r.routeid),
          routename: r.routename || `Route #${r.routeid}`
        });
      }
    });
    travellers.forEach((t) => {
      if (t.routeid && !map.has(String(t.routeid))) {
        map.set(String(t.routeid), {
          routeid: String(t.routeid),
          routename: t.routename || `Route #${t.routeid}`
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => {
      const na = Number(a.routeid);
      const nb = Number(b.routeid);
      return !isNaN(na) && !isNaN(nb) ? na - nb : a.routeid.localeCompare(b.routeid);
    });
  }, [travellers, routeList]);

  // Master city list (used by the Add/Edit modal — NOT filtered)
  const cityOptions = useMemo(() => {
    const cities = travellers.map((t) => t.city || t.place).filter(Boolean);
    return [...new Set(cities)].sort();
  }, [travellers]);

  // ---- Dependent filter dropdown options (with live counts) ----
  const routeNameById = useMemo(
    () => new Map(routeOptions.map((r) => [r.routeid.toLowerCase(), r.routename])),
    [routeOptions]
  );
  const filterRouteOptions = useMemo(
    () => buildOptions(pools.routeId, routeOf, routeId),
    [pools.routeId, routeId]
  );
  const filterCityOptions = useMemo(
    () => buildOptions(pools.city, cityOf, city),
    [pools.city, city]
  );
  const filterStageOptions = useMemo(
    () => buildOptions(pools.stage, stageOf, stage),
    [pools.stage, stage]
  );
  const filterRollOptions = useMemo(
    () => buildOptions(pools.rollNumber, (t) => String(t.rollno ?? "").trim(), rollNumber),
    [pools.rollNumber, rollNumber]
  );

  // ---- Live counts ----
  const categoryCounts = useMemo(() => {
    const counts = { all: pools.category.length, "1styear": 0, "2ndyear": 0, "3rdyear": 0, "4thyear": 0, staff: 0 };
    pools.category.forEach((t) => {
      if (isStaffMember(t)) {
        counts.staff += 1;
      } else {
        const level = yearLevel(t.year);
        if (level) counts[level] += 1;
      }
    });
    return counts;
  }, [pools.category]);

  // Department chips: every department present in the traveller records
  const departmentKeys = useMemo(() => {
    const keys = new Set(travellers.map(deptValueOf));
    const hasNone = keys.delete(NO_DEPT);
    const sorted = Array.from(keys).sort();
    if (hasNone) sorted.push(NO_DEPT);
    return sorted;
  }, [travellers]);

  const departmentCounts = useMemo(() => {
    const counts = new Map();
    pools.department.forEach((t) => {
      const key = deptValueOf(t);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [pools.department]);

  const unallocatedCount = useMemo(
    () => pools.unallocated.filter(isUnallocated).length,
    [pools.unallocated]
  );

  // Summary grid: rows = years + staff, columns = departments
  const summary = useMemo(() => {
    const cells = {};
    const rowTotals = {};
    const colTotals = {};
    pools.summary.forEach((t) => {
      const row = isStaffMember(t) ? "staff" : yearLevel(t.year) || "unknown";
      const col = deptValueOf(t);
      cells[row] = cells[row] || {};
      cells[row][col] = (cells[row][col] || 0) + 1;
      rowTotals[row] = (rowTotals[row] || 0) + 1;
      colTotals[col] = (colTotals[col] || 0) + 1;
    });
    const rows = yearCategories.filter((c) => c.value !== "all");
    if (rowTotals.unknown) rows.push({ value: "unknown", label: "Year Not Set" });
    return { rows, cells, rowTotals, colTotals, grandTotal: pools.summary.length };
  }, [pools.summary]);

  const hasActiveFilters = Boolean(
    selectedCategory !== "all" ||
      department ||
      unallocatedOnly ||
      passengerType ||
      rollNumber ||
      routeId ||
      city ||
      stage
  );

  const handleResetFilters = () => {
    setSelectedCategory("all");
    setDepartment("");
    setUnallocatedOnly(false);
    setPassengerType("");
    setRollNumber("");
    setRouteId("");
    setCity("");
    setStage("");
  };

  // Summary cell click → Table view filtered to that year + department
  const openSummarySelection = (category, dept) => {
    setSelectedCategory(category);
    setDepartment(dept);
    setViewMode("table");
  };

  // Conflict state between Passenger Type dropdown and Category tab
  const isConflictStudentOnStaffTab = passengerType === "Student" && selectedCategory === "staff";
  const isConflictStaffOnYearTab =
    passengerType === "Staff" && ["1styear", "2ndyear", "3rdyear", "4thyear"].includes(selectedCategory);
  const isFilterConflict = isConflictStudentOnStaffTab || isConflictStaffOnYearTab;

  const activeCategoryLabel = useMemo(() => {
    const found = yearCategories.find((c) => c.value === selectedCategory);
    return found ? found.label : selectedCategory;
  }, [selectedCategory]);

  // Column layout: "all" shows Year / Type, a year tab hides it,
  // Staff Members tab swaps student info for staff-relevant fields.
  const tableMode =
    selectedCategory === "staff" ? "staff" : selectedCategory === "all" ? "all" : "year";
  const tableColumnCount = tableMode === "staff" ? 12 : tableMode === "year" ? 10 : 11;

  // Human-readable list of active filters (used for export file name & PDF subtitle)
  const activeFilterLabels = useMemo(() => {
    const labels = [];
    if (selectedCategory === "staff") labels.push("Staff");
    else if (selectedCategory !== "all") labels.push(activeCategoryLabel);
    if (department) labels.push(deptLabel(department));
    if (passengerType) labels.push(passengerType);
    if (routeId) labels.push(`Route ${routeId}`);
    if (city) labels.push(city);
    if (stage) labels.push(stage);
    if (rollNumber) labels.push(rollNumber);
    if (unallocatedOnly) labels.push("Unallocated");
    return labels;
  }, [selectedCategory, activeCategoryLabel, department, passengerType, routeId, city, stage, rollNumber, unallocatedOnly]);

  // e.g. Travellers_3rdYear_CSE  /  Travellers_Staff_ECE_Unallocated  /  Travellers_All
  const exportFileName = useMemo(() => {
    const parts = activeFilterLabels.map(fileSlug).filter(Boolean);
    return ["Travellers", ...(parts.length ? parts : ["All"])].join("_");
  }, [activeFilterLabels]);

  // Pagination calculation
  const totalPages = Math.max(1, Math.ceil(filteredData.length / itemsPerPage));

  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredData.slice(start, start + itemsPerPage);
  }, [filteredData, currentPage, itemsPerPage]);

  const startEntryIndex =
    filteredData.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endEntryIndex = Math.min(currentPage * itemsPerPage, filteredData.length);

  // Fetch stages for the selected route in Add/Edit modal
  const fetchModalStages = async (rId) => {
    if (!rId) {
      setModalStages([]);
      return;
    }
    setLoadingModalStages(true);
    try {
      const { data } = await axios.get(`${API_URL}/getStagesByRouteId`, {
        params: { routeid: rId }
      });
      setModalStages(data?.stages || []);
    } catch (err) {
      console.error("Could not load stages for route:", err);
      setModalStages([]);
    } finally {
      setLoadingModalStages(false);
    }
  };

  // Open Add Modal
  const handleOpenAddModal = () => {
    setIsEditMode(false);
    setModalFormData(emptyFormData);
    setModalStages([]);
    setModalErrors({});
    setShowModal(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = (traveller) => {
    setIsEditMode(true);
    const initialData = {
      name: traveller.name || "",
      rollno: traveller.rollno || "",
      role: traveller.role || "Student",
      year: traveller.year || "",
      stafftype: traveller.stafftype || "",
      branch: traveller.branch || "",
      phoneno: traveller.phoneno || "",
      city: traveller.city || traveller.place || "",
      routeid: traveller.routeid || "",
      stage: traveller.stage || traveller.stage_name || traveller.point || ""
    };
    setModalFormData(initialData);
    setModalErrors({});
    if (initialData.routeid) {
      fetchModalStages(initialData.routeid);
    } else {
      setModalStages([]);
    }
    setShowModal(true);
  };

  // Handle Modal Form Change
  const handleModalFormChange = (e) => {
    const { name, value } = e.target;
    setModalFormData((current) => {
      const next = {
        ...current,
        [name]: value,
        ...(name === "routeid" ? { stage: "" } : {}),
        ...(name === "role"
          ? {
              year: value === "Student" ? current.year : "",
              stafftype: value === "Staff" ? current.stafftype : ""
            }
          : {})
      };

      if (name === "routeid") {
        fetchModalStages(value);
        if (value) {
          const foundRoute = routeList.find((r) => String(r.routeid) === String(value));
          if (foundRoute?.city && !current.city) {
            next.city = foundRoute.city;
          }
        }
      }

      return next;
    });

    if (modalErrors[name]) {
      setModalErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  // Submit Modal (Add or Edit)
  const handleModalSubmit = async (e) => {
    e.preventDefault();

    const errors = {};
    if (!modalFormData.name.trim()) errors.name = "Full name is required";
    if (!modalFormData.rollno.trim()) errors.rollno = "Registration / Roll No is required";
    if (!modalFormData.role) errors.role = "Role is required";
    if (modalFormData.role === "Student" && !modalFormData.year) errors.year = "Year is required";
    if (modalFormData.role === "Staff" && !modalFormData.stafftype) errors.stafftype = "Staff type is required";
    if (!modalFormData.city.trim()) errors.city = "City is required";
    if (!modalFormData.routeid) errors.routeid = "Please select a route";
    if (!modalFormData.stage.trim()) errors.stage = "Please select or enter a boarding point";

    if (Object.keys(errors).length > 0) {
      setModalErrors(errors);
      showFlashCard("Please complete all required fields highlighted in red.", "danger", "Validation Error");
      return;
    }

    try {
      setIsSubmitting(true);
      const payload = {
        ...modalFormData,
        name: modalFormData.name.trim(),
        rollno: modalFormData.rollno.trim(),
        city: modalFormData.city.trim(),
        place: modalFormData.city.trim(),
        stage: modalFormData.stage.trim(),
        stage_name: modalFormData.stage.trim(),
        point: modalFormData.stage.trim(),
        year: modalFormData.role === "Student" ? modalFormData.year : "",
        stafftype: modalFormData.role === "Staff" ? modalFormData.stafftype : ""
      };

      if (isEditMode) {
        await axios.put(`${API_URL}/updateTraveller/${encodeURIComponent(payload.rollno)}`, payload);
        showFlashCard(`Traveller #${payload.rollno} updated successfully!`, "success", "Record Updated");
      } else {
        await axios.post(`${API_URL}/addTraveller`, payload);
        showFlashCard(`Traveller #${payload.rollno} (${payload.name}) added successfully!`, "success", "Traveller Registered");
      }

      setShowModal(false);
      setModalFormData(emptyFormData);
      await fetchTravellers();
    } catch (error) {
      console.error("Error saving traveller:", error);
      const msg = error.response?.data?.message || (isEditMode ? "Failed to update traveller." : "Failed to add traveller.");
      showFlashCard(msg, "danger", isEditMode ? "Update Failed" : "Registration Failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Single Delete handlers
  const handleOpenDelete = (traveller) => {
    setTravellerToDelete(traveller);
  };

  const handleConfirmSingleDelete = async () => {
    if (!travellerToDelete) return;
    setIsDeleting(true);
    try {
      await axios.delete(`${API_URL}/deleteTraveller/${encodeURIComponent(travellerToDelete.rollno)}`);
      showFlashCard(`Traveller #${travellerToDelete.rollno} deleted successfully!`, "success", "Record Deleted");
      setTravellerToDelete(null);
      await fetchTravellers();
    } catch (error) {
      console.error("Error deleting traveller:", error);
      showFlashCard(error.response?.data?.message || "Failed to delete traveller record.", "danger", "Delete Failed");
    } finally {
      setIsDeleting(false);
    }
  };

  // Excel Export Handler — exports only the currently filtered rows,
  // with the same columns the table shows for the active tab
  const handleExportExcel = () => {
    if (!filteredData.length) return;
    const excelRows = filteredData.map((t, idx) => {
      const row = {
        "S.No": idx + 1,
        "Name": t.name || "",
        [tableMode === "staff" ? "Staff ID" : "Roll No / Staff ID"]: t.rollno || "",
        "Role": t.role || (tableMode === "staff" ? "Staff" : "Student"),
        [tableMode === "staff" ? "Department" : "Branch"]: t.branch || t.department || ""
      };
      if (tableMode === "all") row["Year / Type"] = t.year || t.stafftype || "";
      if (tableMode === "staff") row["Staff Type"] = t.stafftype || "";
      return {
        ...row,
        "City": cityOf(t),
        "Boarding Stage": stageOf(t),
        "Route ID": t.routeid || "",
        "Assigned Bus": t.busno || "Not allocated",
        "Phone": t.phoneno || ""
      };
    });
    exportToExcel(excelRows, exportFileName);
  };

  // PDF Export Handler — exports only the currently filtered rows
  const handleExportPDF = () => {
    if (!filteredData.length) return;
    exportTravellersToPDF(filteredData, exportFileName, {
      mode: tableMode,
      subtitle: `Filters: ${activeFilterLabels.length ? activeFilterLabels.join(" | ") : "None (all travellers)"}`
    });
  };

  // Excel Import Handler
  const handleImportExcel = async () => {
    if (!importFile) {
      showFlashCard("Please choose an Excel file (.xlsx, .xls) to import.", "danger", "No File Selected");
      return;
    }

    try {
      setIsImporting(true);
      const buffer = await importFile.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheetName = workbook.SheetNames[0];
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], { defval: "" });

      const importedTravellers = rows
        .map((row) => ({
          name: getCell(row, ["Name of Students", "Name of Student", "Name", "Student Name", "Staff Name"]),
          rollno: getCell(row, ["REG NO", "Reg No", "Registration Number", "Roll Number", "RollNo", "Staff ID", "StaffID"]),
          year: importRole === "Student" ? getCell(row, ["YEAR", "Year"]) : "",
          branch: getCell(row, ["Branch", "Department", "Dept"]),
          city: getCell(row, ["PLACE", "Place", "City"]),
          stage: getCell(row, ["BOARDING PLACE", "Boarding Place", "Boarding Point", "Stage", "Stop"]),
          phoneno: getCell(row, ["Phone", "Phone No", "Mobile", "Contact"])
        }))
        .filter((row) => row.name && row.rollno);

      if (!importedTravellers.length) {
        showFlashCard(
          "No valid rows found. Ensure the Excel contains 'REG NO' and 'Name of Students' columns.",
          "danger",
          "Invalid Spreadsheet"
        );
        return;
      }

      const { data } = await axios.post(`${API_URL}/importTravellers`, {
        role: importRole,
        travellers: importedTravellers
      });

      setReviewRows(data.unallocated || []);
      setReviewSelections({});
      setReviewStages({});
      setImportFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";

      const unallocatedCount = data.unallocated?.length || 0;
      await fetchTravellers();

      if (unallocatedCount === 0) {
        setShowImportModal(false);
        showFlashCard(
          `Successfully imported ${data.imported} ${importRole.toLowerCase()} record(s). All auto-allocated!`,
          "success",
          "Import Complete"
        );
      } else {
        showFlashCard(
          `Imported ${data.imported} records. ${unallocatedCount} records require manual stage review below.`,
          "warning",
          "Review Needed"
        );
      }
    } catch (error) {
      console.error("Error importing travellers:", error);
      showFlashCard(
        error.response?.data?.message || "Excel import failed. Please verify spreadsheet format.",
        "danger",
        "Import Error"
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleDownloadTemplate = () => {
    const headers = [
      "SINO",
      "REG NO",
      "Name of Students",
      "YEAR",
      "Branch",
      "PLACE",
      "BOARDING PLACE",
      "Phone No"
    ];
    const sampleRow =
      importRole === "Student"
        ? [1, "21CS001", "John Doe", "1st Year", "CSE", "Kovilpatti", "Old Bus Stand", "9876543210"]
        : [1, "STF101", "Dr. Jane Smith", "Teaching", "CSE", "Kovilpatti", "New Bus Stand", "9876543211"];

    const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Travellers_Template");
    XLSX.writeFile(wb, `${importRole}_Traveller_Import_Template.xlsx`);
    showFlashCard(`${importRole} Excel template downloaded. Fill in your records and upload.`, "success", "Template Downloaded");
  };

  const handleAllocateReviewRow = async (row) => {
    const rId = reviewSelections[row.rollno];
    const stg = reviewStages[row.rollno];
    if (!rId || !stg) {
      showFlashCard("Select both a route and boarding point before allocating.", "danger", "Incomplete Assignment");
      return;
    }
    try {
      setSavingRoll(row.rollno);
      await axios.put(`${API_URL}/allocateTraveller/${encodeURIComponent(row.rollno)}`, {
        routeid: rId,
        stage: stg
      });
      setReviewRows((current) => current.filter((item) => item.rollno !== row.rollno));
      await fetchTravellers();
      showFlashCard(`Traveller #${row.rollno} allocated successfully!`, "success", "Allocation Saved");
    } catch (error) {
      console.error("Could not allocate traveller:", error);
      showFlashCard(error.response?.data?.message || "Could not allocate traveller.", "danger", "Allocation Error");
    } finally {
      setSavingRoll("");
    }
  };

  return (
    <div className="view-traveller-master-container">
      <div className="view-traveller-box-wrapper">
        {/* ====================================================================
            1. BREADCRUMBS & MAIN PAGE HEADER
            ==================================================================== */}
        <div className="vm-breadcrumb-nav">
          <span className="link" onClick={() => navigate("/home")}>Dashboard</span>
          <span className="sep">/</span>
          <span className="current">Traveller & Passenger</span>
          <span className="sep">/</span>
          <span className="current">Traveller Management</span>
        </div>

        <div className="vm-page-header">
          <div className="vm-header-left">
            <div className="vm-title-row">
              <h2 className="vm-page-title">Traveller Management</h2>
              <span className="vm-total-count-badge">
                {travellers.length} Total Travellers
              </span>
            </div>
            <p className="vm-page-subtitle">
              Manage student and staff records, routes, and boarding allocations
            </p>
          </div>

          <div className="vm-header-actions">
            <button
              type="button"
              className="vm-btn-secondary vm-btn-refresh"
              onClick={() => {
                fetchTravellers();
                fetchAwayStudents();
              }}
              disabled={isRefreshing}
              title="Refresh traveller records"
            >
              <RotateCcw size={15} className={isRefreshing ? "spin-icon" : ""} />
              <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
            </button>

            <button
              type="button"
              className="vm-btn-secondary vm-btn-excel"
              onClick={handleExportExcel}
              disabled={!filteredData.length}
              title="Export filtered records to Excel"
            >
              <FileSpreadsheet size={15} />
              <span>Excel Report</span>
            </button>

            <button
              type="button"
              className="vm-btn-secondary vm-btn-pdf"
              onClick={handleExportPDF}
              disabled={!filteredData.length}
              title="Export filtered records to PDF"
            >
              <FileText size={15} />
              <span>PDF Report</span>
            </button>

            <button
              type="button"
              className="vm-btn-secondary vm-btn-import"
              onClick={() => setShowImportModal(true)}
              title="Bulk import travellers from spreadsheet"
            >
              <UploadCloud size={15} />
              <span>Import Excel</span>
            </button>

            {/* Prominent Add Traveller Navy-Blue Button */}
            <button
              type="button"
              className="vm-btn-primary vm-btn-add"
              onClick={handleOpenAddModal}
              title="Register a new student or staff traveller"
            >
              <Plus size={16} strokeWidth={2.4} />
              <span>Add Traveller</span>
            </button>
          </div>
        </div>

        {/* ====================================================================
            3-SECOND AUTO-DISMISSING FLASH CARD NOTIFICATION
            ==================================================================== */}
        {flashCard && (
          <aside
            className={`vm-flash-card vm-flash-card-${flashCard.type || "success"}`}
            role="status"
            aria-live="polite"
          >
            <div className="vm-flash-card-inner">
              <div className="vm-flash-card-badge" aria-hidden="true">
                {flashCard.type === "danger" ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
              </div>
              <div className="vm-flash-card-content">
                <h4 className="vm-flash-card-title">{flashCard.title}</h4>
                <p className="vm-flash-card-message">{flashCard.message}</p>
              </div>
              <button
                type="button"
                className="vm-flash-card-close"
                onClick={() => {
                  if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
                  setFlashCard(null);
                }}
                aria-label="Dismiss notification"
              >
                <X size={15} />
              </button>
            </div>
            <div className="vm-flash-card-progress">
              <div className="vm-flash-card-progress-bar" />
            </div>
          </aside>
        )}

        {/* ====================================================================
            2. CATEGORY SEGMENTED TABS with live counts
            ==================================================================== */}
        <div className="traveller-category-segmented-control" role="tablist">
          {yearCategories.map((cat) => {
            const isActive = selectedCategory === cat.value;
            return (
              <button
                key={cat.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`category-segment-tab ${isActive ? "active" : ""}`}
                onClick={() => setSelectedCategory(cat.value)}
              >
                <span>
                  {cat.label} ({categoryCounts[cat.value] ?? 0})
                </span>
              </button>
            );
          })}
        </div>

        {/* ====================================================================
            2b. DEPARTMENT CHIPS + UNALLOCATED QUICK FILTER + VIEW TOGGLE
            ==================================================================== */}
        <div className="traveller-chip-bar">
          <div className="traveller-dept-chips" role="group" aria-label="Filter by department">
            <span className="traveller-chip-bar-label">Department</span>
            <button
              type="button"
              className={`traveller-filter-chip ${!department ? "active" : ""}`}
              aria-pressed={!department}
              onClick={() => setDepartment("")}
            >
              All ({pools.department.length})
            </button>
            {departmentKeys.map((key) => {
              const count = departmentCounts.get(key) || 0;
              const isActive = department === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`traveller-filter-chip ${isActive ? "active" : ""} ${
                    count === 0 && !isActive ? "is-empty" : ""
                  }`}
                  aria-pressed={isActive}
                  onClick={() => setDepartment(key)}
                >
                  {deptLabel(key)} ({count})
                </button>
              );
            })}
          </div>

          <div className="traveller-chip-bar-right">
            <button
              type="button"
              className={`traveller-filter-chip traveller-chip-unallocated ${unallocatedOnly ? "active" : ""}`}
              aria-pressed={unallocatedOnly}
              onClick={() => setUnallocatedOnly((prev) => !prev)}
              title="Show only travellers with no route or bus assigned"
            >
              <AlertCircle size={13} />
              <span>Unallocated ({unallocatedCount})</span>
            </button>

            <div className="traveller-view-toggle" role="group" aria-label="Choose view">
              <button
                type="button"
                className={viewMode === "table" ? "active" : ""}
                aria-pressed={viewMode === "table"}
                onClick={() => setViewMode("table")}
              >
                <List size={14} />
                <span>Table view</span>
              </button>
              <button
                type="button"
                className={viewMode === "summary" ? "active" : ""}
                aria-pressed={viewMode === "summary"}
                onClick={() => setViewMode("summary")}
              >
                <LayoutGrid size={14} />
                <span>Summary view</span>
              </button>
            </div>
          </div>
        </div>

        {/* ====================================================================
            3. COMPACT LIVE FILTERS (options & counts depend on all other filters)
            ==================================================================== */}
        <div className="fleet-filter-toolbar">
          {/* Passenger Type Dropdown */}
          <div className="fleet-filter-field">
            <label htmlFor="filter-passenger-type">Passenger Type</label>
            <select
              id="filter-passenger-type"
              value={passengerType}
              onChange={(e) => setPassengerType(e.target.value)}
              className="fleet-filter-select"
              aria-label="Filter by Passenger Type"
            >
              <option value="">All Types</option>
              <option value="Student">Student</option>
              <option value="Staff">Staff</option>
            </select>
          </div>

          {/* Roll No / Staff ID Dropdown */}
          <div className="fleet-filter-field">
            <label htmlFor="filter-rollno">Roll No / Staff ID</label>
            <select
              id="filter-rollno"
              value={rollNumber}
              onChange={(e) => setRollNumber(e.target.value)}
              className="fleet-filter-select"
              aria-label="Filter by Roll Number or Staff ID"
            >
              <option value="">All IDs ({filterRollOptions.length})</option>
              {filterRollOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value}
                </option>
              ))}
            </select>
          </div>

          {/* Route Dropdown */}
          <div className="fleet-filter-field">
            <label htmlFor="filter-route">Route</label>
            <select
              id="filter-route"
              value={routeId}
              onChange={(e) => setRouteId(e.target.value)}
              className="fleet-filter-select"
              aria-label="Filter by Route"
            >
              <option value="">All Routes ({filterRouteOptions.length})</option>
              {filterRouteOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Route #{opt.value} - {routeNameById.get(opt.value.toLowerCase()) || `Route #${opt.value}`} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          {/* City Dropdown */}
          <div className="fleet-filter-field">
            <label htmlFor="filter-city">City</label>
            <select
              id="filter-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="fleet-filter-select"
              aria-label="Filter by City"
            >
              <option value="">All Cities ({filterCityOptions.length})</option>
              {filterCityOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          {/* Boarding Stage Dropdown */}
          <div className="fleet-filter-field">
            <label htmlFor="filter-stage">Boarding Stage</label>
            <select
              id="filter-stage"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              className="fleet-filter-select"
              aria-label="Filter by Boarding Stage"
            >
              <option value="">All Stages ({filterStageOptions.length})</option>
              {filterStageOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          {/* Reset Filters Action */}
          <div className="fleet-filter-actions-group">
            <button
              type="button"
              className={`fleet-btn-reset-filters ${hasActiveFilters ? "active" : ""}`}
              onClick={handleResetFilters}
              disabled={!hasActiveFilters}
              title={hasActiveFilters ? "Reset year tab, department, quick filter and all dropdowns" : "No filters active"}
            >
              <RotateCcw size={13} />
              <span>Reset Filters</span>
            </button>
          </div>
        </div>

        {viewMode === "summary" ? (
          /* ==================================================================
             4b. SUMMARY VIEW — year × department counts
             ================================================================== */
          <>
            <p className="traveller-summary-note">
              Travellers by year and department. Passenger Type, Roll No, Route, City, Boarding
              Stage and Unallocated filters still apply. Click any number to open those travellers
              in Table view.
            </p>
            <div className="view-traveller-table-container traveller-summary-container">
              <table className="view-traveller-table traveller-summary-table">
                <thead>
                  <tr>
                    <th className="summary-row-head-col">Year / Category</th>
                    {departmentKeys.map((key) => (
                      <th key={key} className="summary-num-col">{deptLabel(key)}</th>
                    ))}
                    <th className="summary-num-col">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((row) => {
                    const clickable = row.value !== "unknown";
                    return (
                      <tr key={row.value}>
                        <th scope="row" className="summary-row-head">{row.label}</th>
                        {departmentKeys.map((key) => {
                          const count = summary.cells[row.value]?.[key] || 0;
                          const isSelected = selectedCategory === row.value && department === key;
                          return (
                            <td key={key} className="summary-num-col">
                              <button
                                type="button"
                                className={`summary-cell-btn ${count === 0 ? "is-zero" : ""} ${isSelected ? "selected" : ""}`}
                                disabled={!clickable}
                                onClick={() => openSummarySelection(row.value, key)}
                                title={clickable ? `Show ${row.label} – ${deptLabel(key)} in Table view` : undefined}
                              >
                                {count}
                              </button>
                            </td>
                          );
                        })}
                        <td className="summary-num-col summary-total-cell">
                          <button
                            type="button"
                            className="summary-cell-btn summary-total-btn"
                            disabled={!clickable}
                            onClick={() => openSummarySelection(row.value, "")}
                            title={clickable ? `Show all ${row.label} in Table view` : undefined}
                          >
                            {summary.rowTotals[row.value] || 0}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" className="summary-row-head">Total</th>
                    {departmentKeys.map((key) => (
                      <td key={key} className="summary-num-col summary-total-cell">
                        <button
                          type="button"
                          className="summary-cell-btn summary-total-btn"
                          onClick={() => openSummarySelection("all", key)}
                          title={`Show all ${deptLabel(key)} travellers in Table view`}
                        >
                          {summary.colTotals[key] || 0}
                        </button>
                      </td>
                    ))}
                    <td className="summary-num-col summary-total-cell">
                      <button
                        type="button"
                        className="summary-cell-btn summary-total-btn summary-grand-total"
                        onClick={() => openSummarySelection("all", "")}
                        title="Show all travellers in Table view"
                      >
                        {summary.grandTotal}
                      </button>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : (
          <>
            {/* ====================================================================
                4. TRAVELLER RECORDS TABLE (columns adapt to the active tab)
                ==================================================================== */}
            <div className="view-traveller-table-container">
              <table className="view-traveller-table">
                <thead>
                  <tr>
                    <th className="col-sno">S.NO</th>
                    <th className="col-name">NAME</th>
                    <th className="col-rollno">{tableMode === "staff" ? "STAFF ID" : "ROLL NO / STAFF ID"}</th>
                    <th className="col-role">ROLE</th>
                    <th className="col-branch">{tableMode === "staff" ? "DEPARTMENT" : "BRANCH"}</th>
                    {tableMode === "all" && <th className="col-year">YEAR / TYPE</th>}
                    {tableMode === "staff" && <th className="col-year">STAFF TYPE</th>}
                    {tableMode === "staff" && <th className="col-phone">PHONE</th>}
                    <th className="col-city">CITY</th>
                    <th className="col-stage">BOARDING STAGE</th>
                    <th className="col-route">ROUTE ID</th>
                    <th className="col-bus">ASSIGNED BUS</th>
                    <th className="col-actions">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={tableColumnCount} className="traveller-table-empty">
                        <Loader2 size={24} className="spin-icon inline-icon" />
                        <span>Loading traveller records...</span>
                      </td>
                    </tr>
                  ) : paginatedData.length === 0 ? (
                    <tr>
                      <td colSpan={tableColumnCount} className="traveller-table-empty">
                        {isFilterConflict ? (
                          <div className="traveller-conflict-empty-box">
                            <AlertCircle size={30} style={{ color: "#e11d48", marginBottom: "8px" }} />
                            <p style={{ margin: "0 0 4px", fontWeight: 700, color: "#9f1239", fontSize: "0.95rem" }}>
                              Incompatible Filter Combination
                            </p>
                            <p style={{ margin: "0 0 14px", color: "#64748b", fontSize: "0.85rem", maxWidth: "560px", lineHeight: "1.45" }}>
                              {isConflictStudentOnStaffTab
                                ? "Passenger Type is set to 'Student' while the 'Staff Members' tab is selected. No records match both conditions."
                                : `Passenger Type is set to 'Staff' while the '${activeCategoryLabel}' tab is selected. Academic year levels apply only to students.`}
                            </p>
                            <div className="traveller-conflict-actions">
                              {isConflictStudentOnStaffTab ? (
                                <>
                                  <button
                                    type="button"
                                    className="empty-state-resolve-btn"
                                    onClick={() => setSelectedCategory("all")}
                                  >
                                    Switch Tab to All Passengers
                                  </button>
                                  <button
                                    type="button"
                                    className="empty-state-resolve-btn secondary"
                                    onClick={() => setPassengerType("Staff")}
                                  >
                                    Set Passenger Type to Staff
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="empty-state-resolve-btn"
                                    onClick={() => setSelectedCategory("staff")}
                                  >
                                    Switch to Staff Members Tab
                                  </button>
                                  <button
                                    type="button"
                                    className="empty-state-resolve-btn secondary"
                                    onClick={() => setPassengerType("Student")}
                                  >
                                    Set Passenger Type to Student
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className="empty-state-reset-btn"
                                onClick={handleResetFilters}
                              >
                                Reset All Filters
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <Users size={28} style={{ color: "#94a3b8", marginBottom: "6px" }} />
                            <p style={{ margin: 0, fontWeight: 600, color: "#475569" }}>
                              No traveller records found matching the selected filters.
                            </p>
                            {hasActiveFilters && (
                              <button
                                type="button"
                                className="empty-state-reset-btn"
                                onClick={handleResetFilters}
                              >
                                Reset All Filters
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ) : (
                    paginatedData.map((t, idx) => {
                      const sNo = startEntryIndex + idx;
                      const isStudent = (t.role || "Student").toLowerCase() === "student";
                      const away = awayByRoll.get(String(t.rollno || "").trim().toLowerCase());

                      return (
                        <tr key={t.id || t.rollno || idx}>
                          <td className="col-sno-td">{sNo}</td>
                          <td>
                            <strong className="traveller-name-cell">{t.name}</strong>
                            {away && (
                              <span
                                className={`ip-away-badge ${away.type === "Placement Drive" ? "away-placement" : ""}`}
                                title={`${away.type} at ${away.company} until ${away.to_date}${away.seat_action === "pause" ? " · seat paused" : ""}`}
                              >
                                {away.type === "Placement Drive" ? "Placement Drive" : away.type === "Internship" ? "On Internship" : away.duty_label || "On Duty"}
                              </span>
                            )}
                          </td>
                          <td>
                            <span className="traveller-rollno-badge">{t.rollno}</span>
                          </td>
                          <td>
                            <span className={`traveller-role-badge ${isStudent ? "student" : "staff"}`}>
                              {t.role || "Student"}
                            </span>
                          </td>
                          <td>
                            <span className="traveller-branch-text">{t.branch || t.department || "—"}</span>
                          </td>
                          {tableMode === "all" && (
                            <td>
                              <span className="traveller-year-pill">
                                {t.year || t.stafftype || "N/A"}
                              </span>
                            </td>
                          )}
                          {tableMode === "staff" && (
                            <td>
                              <span className="traveller-year-pill">{t.stafftype || "N/A"}</span>
                            </td>
                          )}
                          {tableMode === "staff" && (
                            <td>
                              <span className="traveller-stage-text">{t.phoneno || "—"}</span>
                            </td>
                          )}
                          <td>
                            <span className="traveller-city-badge">
                              <MapPin size={11} /> {cityOf(t) || "—"}
                            </span>
                          </td>
                          <td>
                            <span className="traveller-stage-text">
                              {stageOf(t) || "—"}
                            </span>
                          </td>
                          <td>
                            {t.routeid ? (
                              <span className="traveller-route-badge">
                                <RouteIcon size={11} /> Route #{t.routeid}
                              </span>
                            ) : (
                              <span className="traveller-unallocated-text">None</span>
                            )}
                          </td>
                          <td>
                            {t.busno ? (
                              <span className="traveller-bus-badge">
                                <Bus size={11} /> Bus #{t.busno}
                              </span>
                            ) : (
                              <span className="traveller-bus-unallocated">Not allocated</span>
                            )}
                          </td>
                          <td>
                            <div className="table-actions-cell">
                              <button
                                type="button"
                                className="table-action-icon-btn action-edit-btn"
                                onClick={() => handleOpenEditModal(t)}
                                title={`Edit ${t.name}`}
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                className="table-action-icon-btn action-delete-btn"
                                onClick={() => handleOpenDelete(t)}
                                title={`Delete ${t.name}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* ====================================================================
                5. PAGINATION FOOTER (Accurate Showing X-Y of Z)
                ==================================================================== */}
            <div className="view-traveller-pagination-footer">
              <span className="pagination-info-text">
                {filteredData.length === 0 ? (
                  "Showing 0 travellers"
                ) : (
                  <>
                    Showing <strong>{startEntryIndex}–{endEntryIndex}</strong> of{" "}
                    <strong>{filteredData.length}</strong> travellers (Page {currentPage} of {totalPages})
                  </>
                )}
              </span>

              <div className="pagination-controls-group">
                <button
                  type="button"
                  className="page-nav-btn"
                  disabled={currentPage === 1 || filteredData.length === 0}
                  onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                >
                  <ChevronLeft size={14} />
                  <span>Previous</span>
                </button>

                {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
                  let pageNum = i + 1;
                  if (totalPages > 7) {
                    if (currentPage > 4 && currentPage < totalPages - 3) {
                      pageNum = currentPage - 3 + i;
                    } else if (currentPage >= totalPages - 3) {
                      pageNum = totalPages - 6 + i;
                    }
                  }
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      className={`page-num-btn ${currentPage === pageNum ? "active" : ""}`}
                      onClick={() => setCurrentPage(pageNum)}
                    >
                      {pageNum}
                    </button>
                  );
                })}

                <button
                  type="button"
                  className="page-nav-btn"
                  disabled={currentPage === totalPages || filteredData.length === 0}
                  onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* ====================================================================
          UNIFIED ADD / EDIT TRAVELLER MODAL DIALOG
          ==================================================================== */}
      {showModal && (
        <div className="traveller-modal-overlay" onClick={() => setShowModal(false)}>
          <div
            className="traveller-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="traveller-modal-heading"
          >
            {/* Modal Header */}
            <div className="traveller-modal-header">
              <div className="traveller-modal-header-copy">
                <h3 id="traveller-modal-heading" className="traveller-modal-title">
                  {isEditMode ? `Edit Traveller #${modalFormData.rollno}` : "Add Traveller"}
                </h3>
                <p className="traveller-modal-subtitle">
                  {isEditMode
                    ? "Update traveller details, route allocation, and boarding point."
                    : "Register a student or staff member and assign a route and boarding point."}
                </p>
              </div>
              <button
                type="button"
                className="traveller-modal-close-btn"
                onClick={() => setShowModal(false)}
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body / Two-Column Responsive Form */}
            <form onSubmit={handleModalSubmit} className="traveller-modal-form">
              <div className="traveller-modal-grid">
                {/* Full Name */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-name">
                    Name <span className="req">*</span>
                  </label>
                  <input
                    id="modal-traveller-name"
                    type="text"
                    name="name"
                    value={modalFormData.name}
                    onChange={handleModalFormChange}
                    placeholder="Enter full name"
                    className={modalErrors.name ? "input-error" : ""}
                    required
                  />
                  {modalErrors.name && <span className="error-text">{modalErrors.name}</span>}
                </div>

                {/* Registration / Roll No */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-rollno">
                    Registration / Roll No <span className="req">*</span>
                  </label>
                  <div className="input-with-icon-wrapper">
                    <input
                      id="modal-traveller-rollno"
                      type="text"
                      name="rollno"
                      value={modalFormData.rollno}
                      onChange={handleModalFormChange}
                      placeholder="e.g. 21CS001 or STF101"
                      disabled={isEditMode}
                      className={`${isEditMode ? "input-disabled" : ""} ${
                        modalErrors.rollno ? "input-error" : ""
                      }`}
                      required
                    />
                    {isEditMode && <Lock size={14} className="input-lock-icon" />}
                  </div>
                  {modalErrors.rollno && <span className="error-text">{modalErrors.rollno}</span>}
                </div>

                {/* Role */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-role">
                    Role <span className="req">*</span>
                  </label>
                  <select
                    id="modal-traveller-role"
                    name="role"
                    value={modalFormData.role}
                    onChange={handleModalFormChange}
                    required
                  >
                    <option value="Student">Student</option>
                    <option value="Staff">Staff</option>
                  </select>
                </div>

                {/* Conditional: Year (for student) or Staff Type (for staff) */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-year">
                    {modalFormData.role === "Staff" ? "Staff Type" : "Year"}{" "}
                    <span className="req">*</span>
                  </label>
                  {modalFormData.role === "Staff" ? (
                    <select
                      id="modal-traveller-year"
                      name="stafftype"
                      value={modalFormData.stafftype}
                      onChange={handleModalFormChange}
                      className={modalErrors.stafftype ? "input-error" : ""}
                      required
                    >
                      <option value="">Select Staff Type</option>
                      {staffTypeOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      id="modal-traveller-year"
                      name="year"
                      value={modalFormData.year}
                      onChange={handleModalFormChange}
                      className={modalErrors.year ? "input-error" : ""}
                      required
                    >
                      <option value="">Select Academic Year</option>
                      {studentYearOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  )}
                  {modalErrors.year && <span className="error-text">{modalErrors.year}</span>}
                  {modalErrors.stafftype && <span className="error-text">{modalErrors.stafftype}</span>}
                </div>

                {/* Branch / Department */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-branch">Branch</label>
                  <input
                    id="modal-traveller-branch"
                    type="text"
                    name="branch"
                    value={modalFormData.branch}
                    onChange={handleModalFormChange}
                    placeholder="e.g. CSE, ECE, MECH"
                  />
                </div>

                {/* Phone Number */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-phone">Phone Number</label>
                  <input
                    id="modal-traveller-phone"
                    type="tel"
                    name="phoneno"
                    value={modalFormData.phoneno}
                    onChange={handleModalFormChange}
                    placeholder="10-digit mobile number"
                  />
                </div>

                {/* City */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-city">
                    City <span className="req">*</span>
                  </label>
                  <input
                    id="modal-traveller-city"
                    type="text"
                    name="city"
                    value={modalFormData.city}
                    onChange={handleModalFormChange}
                    placeholder="e.g. Kovilpatti"
                    list="modal-city-options"
                    className={modalErrors.city ? "input-error" : ""}
                    required
                  />
                  <datalist id="modal-city-options">
                    {DEFAULT_CITIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                    {cityOptions.map((c, i) => (
                      <option key={`city-opt-${i}`} value={c} />
                    ))}
                  </datalist>
                  {modalErrors.city && <span className="error-text">{modalErrors.city}</span>}
                </div>

                {/* Route */}
                <div className="traveller-field-group">
                  <label htmlFor="modal-traveller-route">
                    Route <span className="req">*</span>
                  </label>
                  <select
                    id="modal-traveller-route"
                    name="routeid"
                    value={modalFormData.routeid}
                    onChange={handleModalFormChange}
                    className={modalErrors.routeid ? "input-error" : ""}
                    required
                  >
                    <option value="">Select Route</option>
                    {routeOptions.map((route) => (
                      <option key={route.routeid} value={route.routeid}>
                        Route #{route.routeid} - {route.routename}
                      </option>
                    ))}
                  </select>
                  {modalErrors.routeid && <span className="error-text">{modalErrors.routeid}</span>}
                </div>

                {/* Boarding Point (Dependent on Route) */}
                <div className="traveller-field-group full-width">
                  <label htmlFor="modal-traveller-stage">
                    Boarding Point <span className="req">*</span>
                  </label>
                  <input
                    id="modal-traveller-stage"
                    name="stage"
                    value={modalFormData.stage}
                    onChange={handleModalFormChange}
                    list="modal-stage-options"
                    disabled={!modalFormData.routeid || loadingModalStages}
                    placeholder={
                      loadingModalStages
                        ? "Loading route stages..."
                        : modalFormData.routeid
                        ? "Choose or type a boarding point"
                        : "Select a route first"
                    }
                    className={modalErrors.stage ? "input-error" : ""}
                    required
                  />
                  <datalist id="modal-stage-options">
                    {modalStages.map((stg, i) => (
                      <option key={`modal-stg-${i}`} value={stg} />
                    ))}
                  </datalist>
                  {modalErrors.stage && <span className="error-text">{modalErrors.stage}</span>}
                </div>
              </div>

              {/* Modal Footer with Full-Width Navy Primary Action Button */}
              <div className="traveller-modal-footer">
                <button
                  type="button"
                  className="traveller-btn-cancel"
                  onClick={() => setShowModal(false)}
                  disabled={isSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="traveller-btn-primary-action"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={16} className="spin-icon" />
                      <span>{isEditMode ? "UPDATING..." : "SAVING..."}</span>
                    </>
                  ) : (
                    <>
                      <Check size={16} strokeWidth={2.4} />
                      <span>{isEditMode ? "UPDATE TRAVELLER" : "SAVE TRAVELLER"}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL: EXCEL BULK IMPORT (Accessible without navigating away)
          ==================================================================== */}
      {showImportModal && (
        <div className="traveller-modal-overlay" onClick={() => setShowImportModal(false)}>
          <div
            className="traveller-modal-dialog import-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="traveller-modal-header">
              <div className="traveller-modal-header-copy">
                <h3 className="traveller-modal-title">Import Travellers from Excel</h3>
                <p className="traveller-modal-subtitle">
                  Upload .xlsx or .xls file. Columns: SINO, REG NO, Name of Students, YEAR, Branch, PLACE, BOARDING PLACE
                </p>
              </div>
              <button
                type="button"
                className="traveller-modal-close-btn"
                onClick={() => setShowImportModal(false)}
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="import-modal-body">
              <div className="import-controls-grid">
                <div className="import-field-group">
                  <label>Import Type</label>
                  <select
                    value={importRole}
                    onChange={(e) => setImportRole(e.target.value)}
                    className="import-role-select"
                  >
                    <option value="Student">Student Roster</option>
                    <option value="Staff">Staff Members</option>
                  </select>
                </div>

                <div className="import-field-group file-field-group">
                  <label>Excel File (.xlsx, .xls, .csv)</label>
                  <div className="file-input-wrapper">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                    />
                    <span className="file-display-name">
                      {importFile ? importFile.name : "No file chosen"}
                    </span>
                  </div>
                </div>

                <div className="import-actions-group">
                  <button
                    type="button"
                    className="btn-download-template"
                    onClick={handleDownloadTemplate}
                    title="Download Excel template"
                  >
                    <Download size={15} />
                    <span>Template</span>
                  </button>

                  <button
                    type="button"
                    className="btn-import-excel"
                    onClick={handleImportExcel}
                    disabled={!importFile || isImporting}
                  >
                    {isImporting ? (
                      <>
                        <Loader2 size={15} className="spin-icon" />
                        <span>Importing...</span>
                      </>
                    ) : (
                      <>
                        <UploadCloud size={15} />
                        <span>Import Excel</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Review unallocated records if any */}
              {reviewRows.length > 0 && (
                <div className="review-section-box">
                  <div className="review-section-header">
                    <AlertCircle size={18} className="review-warn-icon" />
                    <strong>Manual Stage Allocation Needed ({reviewRows.length})</strong>
                  </div>
                  <div className="review-table-container">
                    <table className="review-table">
                      <thead>
                        <tr>
                          <th>Traveller</th>
                          <th>Select Route</th>
                          <th>Select Stage</th>
                          <th style={{ textAlign: "center" }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reviewRows.map((row) => (
                          <tr key={row.rollno}>
                            <td>
                              <strong>{row.name}</strong>
                              <div className="review-subtext">
                                <code>{row.rollno}</code> · {row.city || "No city"} · {row.stage || "No stage"}
                              </div>
                            </td>
                            <td>
                              <select
                                className="review-select"
                                value={reviewSelections[row.rollno] || ""}
                                onChange={async (e) => {
                                  const rId = e.target.value;
                                  setReviewSelections((prev) => ({ ...prev, [row.rollno]: rId }));
                                  if (!rId) {
                                    setReviewStages((prev) => ({ ...prev, [`${row.rollno}_options`]: [] }));
                                    return;
                                  }
                                  try {
                                    const { data } = await axios.get(`${API_URL}/getStagesByRouteId`, {
                                      params: { routeid: rId }
                                    });
                                    setReviewStages((prev) => ({
                                      ...prev,
                                      [`${row.rollno}_options`]: data?.stages || []
                                    }));
                                  } catch (err) {
                                    console.error(err);
                                  }
                                }}
                              >
                                <option value="">Select Route</option>
                                {routeOptions.map((r) => (
                                  <option key={r.routeid} value={r.routeid}>
                                    Route #{r.routeid} - {r.routename}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <input
                                className="review-input"
                                list={`review-stages-${row.rollno}`}
                                value={reviewStages[row.rollno] ?? row.stage ?? ""}
                                disabled={!reviewSelections[row.rollno]}
                                placeholder="Choose boarding point"
                                onChange={(e) =>
                                  setReviewStages((prev) => ({
                                    ...prev,
                                    [row.rollno]: e.target.value
                                  }))
                                }
                              />
                              <datalist id={`review-stages-${row.rollno}`}>
                                {(reviewStages[`${row.rollno}_options`] || []).map((stg) => (
                                  <option key={stg} value={stg} />
                                ))}
                              </datalist>
                            </td>
                            <td style={{ textAlign: "center" }}>
                              <button
                                type="button"
                                className="btn-allocate-row"
                                disabled={savingRoll === row.rollno}
                                onClick={() => handleAllocateReviewRow(row)}
                              >
                                {savingRoll === row.rollno ? "Saving..." : "Allocate"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="traveller-modal-footer">
              <button
                type="button"
                className="traveller-btn-cancel"
                onClick={() => setShowImportModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL: CONFIRM SINGLE DELETE
          ==================================================================== */}
      {travellerToDelete && (
        <div className="traveller-modal-overlay" onClick={() => setTravellerToDelete(null)}>
          <div
            className="traveller-modal-dialog delete-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="traveller-modal-header delete-header">
              <div className="traveller-modal-header-copy">
                <h3 className="traveller-modal-title">Delete Traveller</h3>
                <p className="traveller-modal-subtitle">Confirm record removal</p>
              </div>
              <button
                type="button"
                className="traveller-modal-close-btn"
                onClick={() => setTravellerToDelete(null)}
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="traveller-delete-body">
              <div className="delete-icon-warning">
                <AlertCircle size={32} />
              </div>
              <p>
                Are you sure you want to delete traveller record{" "}
                <strong>#{travellerToDelete.rollno}</strong> ({travellerToDelete.name})?
              </p>
              <p className="delete-warning-sub">
                This will remove their route, boarding point, and bus seat allocation. This action
                cannot be undone.
              </p>
            </div>

            <div className="traveller-modal-footer">
              <button
                type="button"
                className="traveller-btn-cancel"
                onClick={() => setTravellerToDelete(null)}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="traveller-btn-delete-confirm"
                onClick={handleConfirmSingleDelete}
                disabled={isDeleting}
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ViewTraveller;
