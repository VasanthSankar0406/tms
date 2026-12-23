import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import {
  Briefcase,
  Award,
  Factory,
  MoreHorizontal,
  CalendarClock,
  Armchair,
  CheckCircle2,
  Building2,
  Paperclip,
  ExternalLink,
  PauseCircle,
  Eye,
  UploadCloud,
  GraduationCap,
  CalendarRange,
  Users,
  Check,
  Search,
  Loader2,
  Route as RouteIcon,
  Bus,
  MapPin,
  FileSpreadsheet,
  FileText,
  Trash2,
  Pencil,
  Plus,
  X,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RotateCcw
} from "lucide-react";
import { API_URL } from "../config";
import { withToken } from "../auth";
import { exportToExcel, exportInternshipsToPDF } from "./ReportGenerator";
import "../styles/ViewTraveller.css";
import "../styles/InternshipPlacement.css";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const TYPE_OPTIONS = [
  { value: "Internship", label: "Internship", icon: Briefcase, className: "type-internship" },
  { value: "Placement Drive", label: "Placement Drive", icon: Award, className: "type-placement" },
  { value: "Industrial Visit", label: "Industrial Visit", icon: Factory, className: "type-visit" },
  { value: "Other", label: "Other", icon: MoreHorizontal, className: "type-other" }
];
const TYPE_BY_VALUE = Object.fromEntries(TYPE_OPTIONS.map((t) => [t.value, t]));

const LOCATION_OPTIONS = ["On-campus", "Off-campus", "Remote"];
const STATUS_OPTIONS = ["Upcoming", "Ongoing", "Completed"];
const YEAR_OPTIONS = [
  { value: "1styear", label: "1st Year" },
  { value: "2ndyear", label: "2nd Year" },
  { value: "3rdyear", label: "3rd Year" },
  { value: "4thyear", label: "4th Year" }
];

const MAX_LETTER_BYTES = 5 * 1024 * 1024;
const LETTER_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const ITEMS_PER_PAGE = 5;

// Academic semesters used by the "This semester" quick chip (months are 0-based).
// Change these if your college uses different semester boundaries.
const SEMESTERS = [
  { startMonth: 0, endMonth: 5 }, // Jan – Jun (even semester)
  { startMonth: 6, endMonth: 11 } // Jul – Dec (odd semester)
];

// ---------------------------------------------------------------------------
// Date helpers (local dates as YYYY-MM-DD strings)
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = (s) => {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(y, m - 1, d);
};
const todayISO = () => toISO(new Date());
const addDays = (s, n) => {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
};
const addMonths = (s, n) => {
  const d = parseISO(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return toISO(d);
};
const daysInclusive = (from, to) => Math.round((parseISO(to) - parseISO(from)) / 86400000) + 1;
const fmtDate = (s) =>
  s ? parseISO(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const QUICK_DURATIONS = [
  { label: "1 day", toDate: (from) => from },
  { label: "1 week", toDate: (from) => addDays(from, 6) },
  { label: "1 month", toDate: (from) => addDays(addMonths(from, 1), -1) },
  { label: "6 months", toDate: (from) => addDays(addMonths(from, 6), -1) }
];

const monthRange = () => {
  const now = new Date();
  return {
    from: toISO(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: toISO(new Date(now.getFullYear(), now.getMonth() + 1, 0))
  };
};
const semesterRange = () => {
  const now = new Date();
  const sem = SEMESTERS.find((s) => now.getMonth() >= s.startMonth && now.getMonth() <= s.endMonth) || SEMESTERS[0];
  return {
    from: toISO(new Date(now.getFullYear(), sem.startMonth, 1)),
    to: toISO(new Date(now.getFullYear(), sem.endMonth + 1, 0))
  };
};

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------
const normalize = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const yearLevel = (value) => {
  const n = normalize(value);
  const aliases = {
    "1": "1styear", "1st": "1styear", "1styear": "1styear", first: "1styear", firstyear: "1styear", i: "1styear", iyear: "1styear",
    "2": "2ndyear", "2nd": "2ndyear", "2ndyear": "2ndyear", second: "2ndyear", secondyear: "2ndyear", ii: "2ndyear", iiyear: "2ndyear",
    "3": "3rdyear", "3rd": "3rdyear", "3rdyear": "3rdyear", third: "3rdyear", thirdyear: "3rdyear", iii: "3rdyear", iiiyear: "3rdyear",
    "4": "4thyear", "4th": "4thyear", "4thyear": "4thyear", fourth: "4thyear", fourthyear: "4thyear", iv: "4thyear", ivyear: "4thyear"
  };
  if (aliases[n]) return aliases[n];
  const m = n.match(/(?:^|year)(1st|2nd|3rd|4th|first|second|third|fourth|i{1,3}|iv|[1-4])(?:year)?$/);
  return m ? aliases[m[1]] || "" : "";
};
const isStaff = (t) =>
  String(t.role || "").trim().toLowerCase() === "staff" || String(t.stafftype || "").trim().length > 0;
const deptOf = (e) => String(e.branch || e.department || "").trim().toUpperCase();
const statusOf = (e, today) => (e.from_date > today ? "Upcoming" : e.to_date < today ? "Completed" : "Ongoing");
const overlaps = (a, b) => a.from_date <= b.to_date && b.from_date <= a.to_date;
const sameRoll = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
const fileSlug = (v) => String(v || "").replace(/[^A-Za-z0-9]+/g, "");

const emptyForm = {
  students: [],
  type: "",
  company: "",
  location_type: "",
  city: "",
  from_date: "",
  to_date: "",
  seat_action: "pause",
  remarks: "",
  letterFile: null,
  remove_letter: false
};

/** True when entry `e` passes every active filter; filters in `skip` are ignored (for chip counts). */
const matchesFilters = (e, f, skip = []) => {
  const use = (k) => !skip.includes(k);
  if (use("status") && f.status !== "all" && e.status !== f.status) return false;
  if (use("type") && f.type !== "all" && e.type !== f.type) return false;
  if (use("year") && f.year !== "all" && yearLevel(e.year) !== f.year) return false;
  if (use("dept") && f.dept && deptOf(e) !== f.dept) return false;
  if (use("search") && f.search) {
    const q = f.search.trim().toLowerCase();
    const hay = `${e.name || ""} ${e.rollno || ""} ${e.company || ""}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (use("range") && f.rangeValid && (f.rangeFrom || f.rangeTo)) {
    const range = { from_date: f.rangeFrom || "0000-01-01", to_date: f.rangeTo || "9999-12-31" };
    if (!overlaps(e, range)) return false;
  }
  return true;
};

const InternshipPlacement = () => {
  const navigate = useNavigate();
  const today = todayISO();

  // Data
  const [rawEntries, setRawEntries] = useState([]);
  const [travellers, setTravellers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Filters (chips, search and date range — no dropdowns)
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState("all");
  const [deptFilter, setDeptFilter] = useState("");
  const [search, setSearch] = useState("");
  const [showSearchSuggestions, setShowSearchSuggestions] = useState(false);
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [rangePreset, setRangePreset] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  // Add / Edit modal
  const [showModal, setShowModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formErrors, setFormErrors] = useState({});
  const [studentQuery, setStudentQuery] = useState("");
  const [showCompanySuggestions, setShowCompanySuggestions] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef(null);

  // Delete confirmation & details drawer
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [drawerEntry, setDrawerEntry] = useState(null);

  // Flash card
  const [flashCard, setFlashCard] = useState(null);
  const flashTimerRef = useRef(null);

  const showFlash = (message, type = "success", title = "") => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setFlashCard({ message, type, title: title || (type === "danger" ? "Error" : "Success"), id: Date.now() });
    flashTimerRef.current = setTimeout(() => setFlashCard(null), 3500);
  };

  useEffect(() => () => flashTimerRef.current && clearTimeout(flashTimerRef.current), []);

  // ---- Data loading ----
  const fetchEntries = useCallback(async () => {
    try {
      setIsRefreshing(true);
      const { data } = await axios.get(`${API_URL}/api/internships`);
      setRawEntries(Array.isArray(data?.entries) ? data.entries : []);
    } catch (error) {
      console.error("Error loading internship entries:", error);
      showFlash(error.response?.data?.message || "Could not load internship & placement entries.", "danger", "Connection Error");
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  }, []);

  const fetchTravellers = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API_URL}/getTraveller`);
      setTravellers(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Error loading travellers:", error);
    }
  }, []);

  useEffect(() => {
    fetchEntries();
    fetchTravellers();
  }, [fetchEntries, fetchTravellers]);

  // Close drawer / modals with Escape
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (deleteTarget) setDeleteTarget(null);
      else if (showModal) setShowModal(false);
      else if (drawerEntry) setDrawerEntry(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleteTarget, showModal, drawerEntry]);

  // Status is always derived from the dates (today in the browser)
  const entries = useMemo(
    () => rawEntries.map((e) => ({ ...e, status: statusOf(e, today), days: daysInclusive(e.from_date, e.to_date) })),
    [rawEntries, today]
  );

  const students = useMemo(() => travellers.filter((t) => !isStaff(t)), [travellers]);

  // ---- Stat cards (all entries) ----
  const stats = useMemo(() => {
    const year = today.slice(0, 4);
    return {
      ongoing: entries.filter((e) => e.status === "Ongoing").length,
      upcoming: entries.filter((e) => e.status === "Upcoming").length,
      seatsFreed: entries.filter((e) => e.status === "Ongoing" && e.seat_action === "pause" && e.routeid).length,
      completedThisYear: entries.filter((e) => e.status === "Completed" && String(e.to_date).startsWith(year)).length
    };
  }, [entries, today]);

  // ---- Filtering ----
  const rangeValid = !(rangeFrom && rangeTo && rangeFrom > rangeTo);
  const filters = useMemo(
    () => ({ status: statusFilter, type: typeFilter, year: yearFilter, dept: deptFilter, search, rangeFrom, rangeTo, rangeValid }),
    [statusFilter, typeFilter, yearFilter, deptFilter, search, rangeFrom, rangeTo, rangeValid]
  );

  const filteredEntries = useMemo(() => entries.filter((e) => matchesFilters(e, filters)), [entries, filters]);

  // Chip counts: each group counts with every OTHER filter applied
  const chipCounts = useMemo(() => {
    const pool = (skip) => entries.filter((e) => matchesFilters(e, filters, [skip]));
    const countBy = (list, fn) => list.reduce((acc, e) => {
      const key = fn(e);
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    const statusPool = pool("status");
    const typePool = pool("type");
    const yearPool = pool("year");
    const deptPool = pool("dept");
    return {
      statusAll: statusPool.length,
      status: countBy(statusPool, (e) => e.status),
      typeAll: typePool.length,
      type: countBy(typePool, (e) => e.type),
      yearAll: yearPool.length,
      year: countBy(yearPool, (e) => yearLevel(e.year)),
      deptAll: deptPool.length,
      dept: countBy(deptPool, deptOf)
    };
  }, [entries, filters]);

  const departmentKeys = useMemo(
    () => [...new Set(entries.map(deptOf).filter(Boolean))].sort(),
    [entries]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [filters]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * ITEMS_PER_PAGE;
  const paginatedEntries = filteredEntries.slice(pageStart, pageStart + ITEMS_PER_PAGE);

  // Search suggestions: matching names, roll numbers and companies
  const searchSuggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const seen = new Map();
    entries.forEach((e) => {
      [
        { value: e.name, kind: "Student" },
        { value: e.rollno, kind: "Roll No" },
        { value: e.company, kind: "Company" }
      ].forEach(({ value, kind }) => {
        const v = String(value || "").trim();
        if (v && v.toLowerCase().includes(q) && v.toLowerCase() !== q && !seen.has(v.toLowerCase())) {
          seen.set(v.toLowerCase(), { value: v, kind });
        }
      });
    });
    return Array.from(seen.values()).slice(0, 6);
  }, [entries, search]);

  const hasActiveFilters =
    statusFilter !== "all" || typeFilter !== "all" || yearFilter !== "all" || deptFilter || search || rangeFrom || rangeTo;

  const resetFilters = () => {
    setStatusFilter("all");
    setTypeFilter("all");
    setYearFilter("all");
    setDeptFilter("");
    setSearch("");
    setRangeFrom("");
    setRangeTo("");
    setRangePreset("");
  };

  const applyRangePreset = (preset) => {
    if (rangePreset === preset) {
      setRangePreset("");
      setRangeFrom("");
      setRangeTo("");
      return;
    }
    const range = preset === "month" ? monthRange() : semesterRange();
    setRangePreset(preset);
    setRangeFrom(range.from);
    setRangeTo(range.to);
  };

  // ---- Exports (currently filtered rows) ----
  const activeFilterLabels = useMemo(() => {
    const labels = [];
    if (statusFilter !== "all") labels.push(statusFilter);
    if (typeFilter !== "all") labels.push(typeFilter);
    if (yearFilter !== "all") labels.push(YEAR_OPTIONS.find((y) => y.value === yearFilter)?.label);
    if (deptFilter) labels.push(deptFilter);
    if (search) labels.push(search);
    if (rangeValid && (rangeFrom || rangeTo)) labels.push(`${rangeFrom || "start"} to ${rangeTo || "end"}`);
    return labels.filter(Boolean);
  }, [statusFilter, typeFilter, yearFilter, deptFilter, search, rangeFrom, rangeTo, rangeValid]);

  const exportFileName = useMemo(() => {
    const parts = activeFilterLabels.map(fileSlug).filter(Boolean);
    return ["Internship_Placement", ...(parts.length ? parts : ["All"])].join("_");
  }, [activeFilterLabels]);

  const handleExportExcel = () => {
    if (!filteredEntries.length) return;
    exportToExcel(
      filteredEntries.map((e, i) => ({
        "S.No": i + 1,
        Name: e.name || "",
        "Roll No": e.rollno || "",
        Dept: e.branch || "",
        Year: e.year || "",
        Type: e.type || "",
        Company: e.company || "",
        "Location Type": e.location_type || "",
        City: e.city || "",
        From: e.from_date,
        To: e.to_date,
        Days: e.days,
        Route: e.routeid || "",
        Bus: e.busno || "",
        Seat: e.seat_action === "pause" ? "Paused" : "Kept",
        Status: e.status,
        Remarks: e.remarks || "",
        "Letter Uploaded": e.letter_id ? "Yes" : "No"
      })),
      exportFileName
    );
  };

  const handleExportPDF = () => {
    if (!filteredEntries.length) return;
    exportInternshipsToPDF(
      filteredEntries,
      exportFileName,
      `Filters: ${activeFilterLabels.length ? activeFilterLabels.join(" | ") : "None (all entries)"}`
    );
  };

  // ---- Add / Edit modal ----
  const openAddModal = () => {
    setEditingEntry(null);
    setForm(emptyForm);
    setFormErrors({});
    setStudentQuery("");
    setShowModal(true);
  };

  const openEditModal = (entry) => {
    setEditingEntry(entry);
    setForm({
      ...emptyForm,
      students: [
        {
          rollno: entry.rollno,
          name: entry.name,
          branch: entry.branch,
          year: entry.year,
          routeid: entry.routeid,
          busno: entry.busno
        }
      ],
      type: entry.type || "",
      company: entry.company || "",
      location_type: entry.location_type || "",
      city: entry.city || "",
      from_date: entry.from_date || "",
      to_date: entry.to_date || "",
      seat_action: entry.seat_action || "pause",
      remarks: entry.remarks || ""
    });
    setFormErrors({});
    setStudentQuery("");
    setDrawerEntry(null);
    setShowModal(true);
  };

  const updateForm = (patch) => {
    setForm((current) => ({ ...current, ...patch }));
    setFormErrors((current) => {
      const next = { ...current };
      Object.keys(patch).forEach((k) => delete next[k]);
      if ("from_date" in patch || "to_date" in patch) {
        delete next.from_date;
        delete next.to_date;
        delete next.overlap;
      }
      if ("students" in patch) delete next.overlap;
      return next;
    });
  };

  const studentResults = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter((s) => `${s.name || ""} ${s.rollno || ""}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [students, studentQuery]);

  const toggleStudent = (student) => {
    const exists = form.students.some((s) => sameRoll(s.rollno, student.rollno));
    updateForm({
      students: exists
        ? form.students.filter((s) => !sameRoll(s.rollno, student.rollno))
        : [...form.students, student]
    });
  };

  const companySuggestions = useMemo(() => {
    const q = form.company.trim().toLowerCase();
    const names = [...new Set(entries.map((e) => String(e.company || "").trim()).filter(Boolean))].sort();
    return names.filter((n) => n.toLowerCase().includes(q) && n.toLowerCase() !== q).slice(0, 6);
  }, [entries, form.company]);

  const applyQuickDuration = (duration) => {
    const from = form.from_date || today;
    updateForm({ from_date: from, to_date: duration.toDate(from) });
  };

  // Entries of the selected students that overlap the chosen dates
  const overlapConflicts = useMemo(() => {
    if (!form.from_date || !form.to_date || form.to_date < form.from_date) return [];
    const range = { from_date: form.from_date, to_date: form.to_date };
    return entries.filter(
      (e) =>
        (!editingEntry || e.id !== editingEntry.id) &&
        form.students.some((s) => sameRoll(s.rollno, e.rollno)) &&
        overlaps(e, range)
    );
  }, [entries, form.students, form.from_date, form.to_date, editingEntry]);

  const handleLetterChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!LETTER_TYPES.includes(file.type)) {
      setFormErrors((c) => ({ ...c, letter: "Upload a PDF or an image (PNG, JPG, WEBP)." }));
      e.target.value = "";
      return;
    }
    if (file.size > MAX_LETTER_BYTES) {
      setFormErrors((c) => ({ ...c, letter: "Letter must be 5 MB or smaller." }));
      e.target.value = "";
      return;
    }
    updateForm({ letterFile: file, remove_letter: false, letter: undefined });
  };

  const clearLetterFile = () => {
    updateForm({ letterFile: null });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const validateForm = () => {
    const errors = {};
    if (!form.students.length) errors.students = "Select at least one student.";
    if (!form.type) errors.type = "Choose a type.";
    if (!form.company.trim()) errors.company = "Company / organiser name is required.";
    if (!form.location_type) errors.location_type = "Choose a location type.";
    if (!form.from_date) errors.from_date = "From date is required.";
    if (!form.to_date) errors.to_date = "To date is required.";
    if (form.from_date && form.to_date && form.to_date < form.from_date) {
      errors.to_date = "To date must be on or after the From date.";
    }
    if (!form.seat_action) errors.seat_action = "Choose Pause seat or Keep seat.";
    if (overlapConflicts.length) {
      errors.overlap = overlapConflicts
        .map((c) => `${c.name} already has ${c.type} at ${c.company} (${fmtDate(c.from_date)} – ${fmtDate(c.to_date)})`)
        .join(". ");
    }
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = validateForm();
    if (Object.keys(errors).length) {
      setFormErrors(errors);
      showFlash(errors.overlap ? "These dates overlap an existing entry." : "Please complete the highlighted fields.", "danger", "Check the form");
      return;
    }

    const payload = {
      rollnos: form.students.map((s) => s.rollno),
      type: form.type,
      company: form.company.trim(),
      location_type: form.location_type,
      city: form.city.trim(),
      from_date: form.from_date,
      to_date: form.to_date,
      seat_action: form.seat_action,
      remarks: form.remarks.trim(),
      remove_letter: form.remove_letter
    };
    const body = new FormData();
    body.append("data", JSON.stringify(payload));
    if (form.letterFile) body.append("letter", form.letterFile);

    try {
      setIsSubmitting(true);
      const { data } = editingEntry
        ? await axios.put(`${API_URL}/api/internships/${editingEntry.id}`, body)
        : await axios.post(`${API_URL}/api/internships`, body);
      showFlash(data?.message || "Saved.", "success", editingEntry ? "Entry Updated" : "Students Added");
      setShowModal(false);
      await fetchEntries();
    } catch (error) {
      console.error("Error saving entry:", error);
      const message = error.response?.data?.message || "Could not save the entry.";
      if (error.response?.data?.errors) setFormErrors(error.response.data.errors);
      else if (error.response?.status === 409) setFormErrors({ overlap: message });
      showFlash(message, "danger", "Save Failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---- Delete ----
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setIsDeleting(true);
      const { data } = await axios.delete(`${API_URL}/api/internships/${deleteTarget.id}`);
      showFlash(data?.message || "Entry deleted.", "success", "Entry Deleted");
      if (drawerEntry?.id === deleteTarget.id) setDrawerEntry(null);
      setDeleteTarget(null);
      await fetchEntries();
    } catch (error) {
      console.error("Error deleting entry:", error);
      showFlash(error.response?.data?.message || "Could not delete the entry.", "danger", "Delete Failed");
    } finally {
      setIsDeleting(false);
    }
  };

  // ---- Small render helpers ----
  const renderTypeBadge = (type) => {
    const opt = TYPE_BY_VALUE[type] || TYPE_BY_VALUE.Other;
    const Icon = opt.icon;
    return (
      <span className={`ip-type-badge ${opt.className}`}>
        <Icon size={11} /> {type || "Other"}
      </span>
    );
  };

  const renderStatusBadge = (status) => (
    <span className={`ip-status-badge status-${String(status).toLowerCase()}`}>
      {status === "Ongoing" && <span className="ip-status-dot" />}
      {status}
    </span>
  );

  const renderSeatBadge = (entry) =>
    entry.seat_action === "pause" ? (
      <span className="ip-seat-badge seat-paused" title="Seat shown as temporarily available on the bus for these dates">
        <PauseCircle size={11} /> Paused
      </span>
    ) : (
      <span className="ip-seat-badge seat-kept" title="Seat stays reserved for the student">
        <Armchair size={11} /> Kept
      </span>
    );

  const renderRouteBus = (entry) =>
    entry.routeid ? (
      <div className="ip-route-bus">
        <span className="traveller-route-badge">
          <RouteIcon size={11} /> Route #{entry.routeid}
        </span>
        {entry.busno ? (
          <span className="traveller-bus-badge">
            <Bus size={11} /> Bus #{entry.busno}
          </span>
        ) : (
          <span className="traveller-unallocated-text">No bus</span>
        )}
      </div>
    ) : (
      <span className="traveller-unallocated-text">No route</span>
    );

  // Opened directly by the browser (iframe / img / new tab), so the token goes in the URL
  const letterUrl = (entry) => withToken(`${API_URL}/api/internships/${entry.id}/letter`);

  // =========================================================================
  // RENDER
  // =========================================================================
  return (
    <div className="view-traveller-master-container">
      <div className="view-traveller-box-wrapper">
        {/* 1. Breadcrumbs & header */}
        <div className="vm-breadcrumb-nav">
          <span className="link" onClick={() => navigate("/home")}>Dashboard</span>
          <span className="sep">/</span>
          <span className="current">Traveller & Passenger</span>
          <span className="sep">/</span>
          <span className="current">Internship & Placement Students</span>
        </div>

        <div className="vm-page-header">
          <div className="vm-header-left">
            <div className="vm-title-row">
              <h2 className="vm-page-title">Internship & Placement Students</h2>
              <span className="vm-total-count-badge">{entries.length} Total Entries</span>
            </div>
            <p className="vm-page-subtitle">
              Track students away for internships, placement drives and visits — their bus seat and attendance are handled automatically
            </p>
          </div>

          <div className="vm-header-actions">
            <button
              type="button"
              className="vm-btn-secondary vm-btn-refresh"
              onClick={fetchEntries}
              disabled={isRefreshing}
              title="Refresh entries"
            >
              <RotateCcw size={15} className={isRefreshing ? "spin-icon" : ""} />
              <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
            <button
              type="button"
              className="vm-btn-secondary vm-btn-excel"
              onClick={handleExportExcel}
              disabled={!filteredEntries.length}
              title="Export the filtered list to Excel"
            >
              <FileSpreadsheet size={15} />
              <span>Excel Report</span>
            </button>
            <button
              type="button"
              className="vm-btn-secondary vm-btn-pdf"
              onClick={handleExportPDF}
              disabled={!filteredEntries.length}
              title="Export the filtered list to PDF"
            >
              <FileText size={15} />
              <span>PDF Report</span>
            </button>
            <button type="button" className="vm-btn-primary vm-btn-add" onClick={openAddModal}>
              <Plus size={16} strokeWidth={2.4} />
              <span>Add Student</span>
            </button>
          </div>
        </div>

        {/* Flash card */}
        {flashCard && (
          <aside className={`vm-flash-card vm-flash-card-${flashCard.type}`} role="status" aria-live="polite">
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
                onClick={() => setFlashCard(null)}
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

        {/* 2. Stat cards */}
        <div className="ip-stats-grid">
          <div className="ip-stat-card">
            <div className="ip-stat-icon icon-ongoing"><Briefcase size={20} /></div>
            <div className="ip-stat-content">
              <span className="ip-stat-num">{stats.ongoing}</span>
              <span className="ip-stat-name">Ongoing Internships</span>
            </div>
          </div>
          <div className="ip-stat-card">
            <div className="ip-stat-icon icon-upcoming"><CalendarClock size={20} /></div>
            <div className="ip-stat-content">
              <span className="ip-stat-num">{stats.upcoming}</span>
              <span className="ip-stat-name">Upcoming Drives / Internships</span>
            </div>
          </div>
          <div className="ip-stat-card">
            <div className="ip-stat-icon icon-seats"><Armchair size={20} /></div>
            <div className="ip-stat-content">
              <span className="ip-stat-num">{stats.seatsFreed}</span>
              <span className="ip-stat-name">Seats Temporarily Freed</span>
            </div>
          </div>
          <div className="ip-stat-card">
            <div className="ip-stat-icon icon-completed"><CheckCircle2 size={20} /></div>
            <div className="ip-stat-content">
              <span className="ip-stat-num">{stats.completedThisYear}</span>
              <span className="ip-stat-name">Completed ({today.slice(0, 4)})</span>
            </div>
          </div>
        </div>

        {/* 3. Filters — chips, search with suggestions, date range */}
        <div className="ip-filter-panel">
          <div className="ip-filter-row">
            <span className="ip-filter-label">Status</span>
            <div className="ip-chip-group" role="group" aria-label="Filter by status">
              <button
                type="button"
                className={`traveller-filter-chip ${statusFilter === "all" ? "active" : ""}`}
                aria-pressed={statusFilter === "all"}
                onClick={() => setStatusFilter("all")}
              >
                All ({chipCounts.statusAll})
              </button>
              {STATUS_OPTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`traveller-filter-chip ip-chip-status-${s.toLowerCase()} ${statusFilter === s ? "active" : ""}`}
                  aria-pressed={statusFilter === s}
                  onClick={() => setStatusFilter(s)}
                >
                  {s} ({chipCounts.status[s] || 0})
                </button>
              ))}
            </div>
          </div>

          <div className="ip-filter-row">
            <span className="ip-filter-label">Type</span>
            <div className="ip-chip-group" role="group" aria-label="Filter by type">
              <button
                type="button"
                className={`traveller-filter-chip ${typeFilter === "all" ? "active" : ""}`}
                aria-pressed={typeFilter === "all"}
                onClick={() => setTypeFilter("all")}
              >
                All ({chipCounts.typeAll})
              </button>
              {TYPE_OPTIONS.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  className={`traveller-filter-chip ${typeFilter === value ? "active" : ""}`}
                  aria-pressed={typeFilter === value}
                  onClick={() => setTypeFilter(value)}
                >
                  <Icon size={12} /> {label} ({chipCounts.type[value] || 0})
                </button>
              ))}
            </div>
          </div>

          <div className="ip-filter-row">
            <span className="ip-filter-label">Year</span>
            <div className="ip-chip-group" role="group" aria-label="Filter by year">
              <button
                type="button"
                className={`traveller-filter-chip ${yearFilter === "all" ? "active" : ""}`}
                aria-pressed={yearFilter === "all"}
                onClick={() => setYearFilter("all")}
              >
                All ({chipCounts.yearAll})
              </button>
              {YEAR_OPTIONS.map((y) => (
                <button
                  key={y.value}
                  type="button"
                  className={`traveller-filter-chip ${yearFilter === y.value ? "active" : ""}`}
                  aria-pressed={yearFilter === y.value}
                  onClick={() => setYearFilter(y.value)}
                >
                  {y.label} ({chipCounts.year[y.value] || 0})
                </button>
              ))}
            </div>
          </div>

          <div className="ip-filter-row">
            <span className="ip-filter-label">Department</span>
            <div className="ip-chip-group" role="group" aria-label="Filter by department">
              <button
                type="button"
                className={`traveller-filter-chip ${!deptFilter ? "active" : ""}`}
                aria-pressed={!deptFilter}
                onClick={() => setDeptFilter("")}
              >
                All ({chipCounts.deptAll})
              </button>
              {departmentKeys.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`traveller-filter-chip ${deptFilter === d ? "active" : ""}`}
                  aria-pressed={deptFilter === d}
                  onClick={() => setDeptFilter(d)}
                >
                  {d} ({chipCounts.dept[d] || 0})
                </button>
              ))}
            </div>
          </div>

          <div className="ip-filter-row ip-filter-row-tools">
            {/* Student / company search with suggestions */}
            <div className="ip-search-wrap">
              <div className="ip-search-box">
                <Search size={14} />
                <input
                  type="text"
                  value={search}
                  placeholder="Search student, roll no or company..."
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setShowSearchSuggestions(true);
                  }}
                  onFocus={() => setShowSearchSuggestions(true)}
                  onBlur={() => setShowSearchSuggestions(false)}
                  aria-label="Search by student, roll number or company"
                />
                {search && (
                  <button type="button" className="ip-search-clear" onClick={() => setSearch("")} aria-label="Clear search">
                    <X size={13} />
                  </button>
                )}
              </div>
              {showSearchSuggestions && searchSuggestions.length > 0 && (
                <ul className="ip-suggestions" role="listbox">
                  {searchSuggestions.map((s) => (
                    <li key={s.value}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setSearch(s.value);
                          setShowSearchSuggestions(false);
                        }}
                      >
                        <span>{s.value}</span>
                        <small>{s.kind}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Date range with quick chips */}
            <div className="ip-date-range">
              <CalendarRange size={15} className="ip-date-range-icon" />
              <input
                type="date"
                value={rangeFrom}
                onChange={(e) => {
                  setRangeFrom(e.target.value);
                  setRangePreset("");
                }}
                aria-label="Period from"
              />
              <span className="ip-date-sep">to</span>
              <input
                type="date"
                value={rangeTo}
                min={rangeFrom || undefined}
                onChange={(e) => {
                  setRangeTo(e.target.value);
                  setRangePreset("");
                }}
                aria-label="Period to"
              />
              <button
                type="button"
                className={`traveller-filter-chip ${rangePreset === "month" ? "active" : ""}`}
                aria-pressed={rangePreset === "month"}
                onClick={() => applyRangePreset("month")}
              >
                This month
              </button>
              <button
                type="button"
                className={`traveller-filter-chip ${rangePreset === "semester" ? "active" : ""}`}
                aria-pressed={rangePreset === "semester"}
                onClick={() => applyRangePreset("semester")}
              >
                This semester
              </button>
            </div>

            <button
              type="button"
              className={`fleet-btn-reset-filters ${hasActiveFilters ? "active" : ""}`}
              onClick={resetFilters}
              disabled={!hasActiveFilters}
            >
              <RotateCcw size={13} />
              <span>Reset Filters</span>
            </button>
          </div>
          {!rangeValid && <p className="error-text ip-range-error">The period "to" date must be on or after the "from" date.</p>}
        </div>

        {/* 4. Table */}
        <div className="view-traveller-table-container">
          <table className="view-traveller-table ip-table">
            <thead>
              <tr>
                <th className="col-sno">S.NO</th>
                <th>NAME</th>
                <th>ROLL NO</th>
                <th>DEPT</th>
                <th>YEAR</th>
                <th>TYPE</th>
                <th>COMPANY</th>
                <th>FROM – TO</th>
                <th>DAYS</th>
                <th>ROUTE / BUS</th>
                <th>SEAT</th>
                <th>STATUS</th>
                <th className="col-actions">ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="13" className="traveller-table-empty">
                    <Loader2 size={24} className="spin-icon inline-icon" />
                    <span>Loading entries...</span>
                  </td>
                </tr>
              ) : paginatedEntries.length === 0 ? (
                <tr>
                  <td colSpan="13" className="traveller-table-empty">
                    <GraduationCap size={28} style={{ color: "#94a3b8", marginBottom: "6px" }} />
                    <p style={{ margin: 0, fontWeight: 600, color: "#475569" }}>
                      {entries.length ? "No entries match the selected filters." : "No students added yet. Use “Add Student” to record an internship or placement drive."}
                    </p>
                    {hasActiveFilters && (
                      <button type="button" className="empty-state-reset-btn" onClick={resetFilters}>
                        Reset All Filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedEntries.map((e, idx) => (
                  <tr
                    key={e.id}
                    className="ip-clickable-row"
                    tabIndex={0}
                    onClick={() => setDrawerEntry(e)}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter") setDrawerEntry(e);
                    }}
                    title="Click to view full details"
                  >
                    <td className="col-sno-td">{pageStart + idx + 1}</td>
                    <td><strong className="traveller-name-cell">{e.name}</strong></td>
                    <td><span className="traveller-rollno-badge">{e.rollno}</span></td>
                    <td><span className="traveller-branch-text">{e.branch || "—"}</span></td>
                    <td><span className="traveller-year-pill">{e.year || "—"}</span></td>
                    <td>{renderTypeBadge(e.type)}</td>
                    <td>
                      <div className="ip-company-cell">
                        <strong>{e.company}</strong>
                        <small>
                          {e.location_type}
                          {e.city ? ` · ${e.city}` : ""}
                        </small>
                      </div>
                    </td>
                    <td className="ip-nowrap">
                      {fmtDate(e.from_date)} – {fmtDate(e.to_date)}
                    </td>
                    <td className="ip-days-cell">{e.days}</td>
                    <td>{renderRouteBus(e)}</td>
                    <td>{renderSeatBadge(e)}</td>
                    <td>{renderStatusBadge(e.status)}</td>
                    <td>
                      <div className="table-actions-cell">
                        <button
                          type="button"
                          className="table-action-icon-btn ip-action-view-btn"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setDrawerEntry(e);
                          }}
                          title={`View ${e.name}`}
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          className="table-action-icon-btn action-edit-btn"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            openEditModal(e);
                          }}
                          title={`Edit ${e.name}`}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="table-action-icon-btn action-delete-btn"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setDeleteTarget(e);
                          }}
                          title={`Delete ${e.name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* 5. Pagination */}
        <div className="view-traveller-pagination-footer">
          <span className="pagination-info-text">
            {filteredEntries.length === 0 ? (
              "Showing 0 entries"
            ) : (
              <>
                Showing <strong>{pageStart + 1}–{Math.min(pageStart + ITEMS_PER_PAGE, filteredEntries.length)}</strong> of{" "}
                <strong>{filteredEntries.length}</strong> entries (Page {safePage} of {totalPages})
              </>
            )}
          </span>
          <div className="pagination-controls-group">
            <button
              type="button"
              className="page-nav-btn"
              disabled={safePage === 1 || !filteredEntries.length}
              onClick={() => setCurrentPage(safePage - 1)}
            >
              <ChevronLeft size={14} />
              <span>Previous</span>
            </button>
            {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
              let pageNum = i + 1;
              if (totalPages > 7) {
                if (safePage > 4 && safePage < totalPages - 3) pageNum = safePage - 3 + i;
                else if (safePage >= totalPages - 3) pageNum = totalPages - 6 + i;
              }
              return (
                <button
                  key={pageNum}
                  type="button"
                  className={`page-num-btn ${safePage === pageNum ? "active" : ""}`}
                  onClick={() => setCurrentPage(pageNum)}
                >
                  {pageNum}
                </button>
              );
            })}
            <button
              type="button"
              className="page-nav-btn"
              disabled={safePage === totalPages || !filteredEntries.length}
              onClick={() => setCurrentPage(safePage + 1)}
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* ====================================================================
          ADD / EDIT MODAL
          ==================================================================== */}
      {showModal && (
        <div className="traveller-modal-overlay" onClick={() => !isSubmitting && setShowModal(false)}>
          <div className="traveller-modal-dialog ip-modal-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="traveller-modal-header">
              <div className="traveller-modal-header-copy">
                <h3 className="traveller-modal-title">{editingEntry ? "Edit Entry" : "Add Student"}</h3>
                <p className="traveller-modal-subtitle">
                  {editingEntry
                    ? `${editingEntry.name} (${editingEntry.rollno})`
                    : "Record an internship, placement drive or visit for one or more students"}
                </p>
              </div>
              <button type="button" className="traveller-modal-close-btn" onClick={() => setShowModal(false)} aria-label="Close">
                <X size={20} />
              </button>
            </div>

            <form className="traveller-modal-form" onSubmit={handleSubmit} noValidate>
              <div className="ip-form-body">
                {/* Students */}
                <section className="ip-form-section">
                  <h4 className="ip-form-section-title">
                    <Users size={15} /> Student{!editingEntry && "(s)"} <span className="req">*</span>
                  </h4>

                  {form.students.length > 0 && (
                    <div className="ip-selected-students">
                      {form.students.map((s) => (
                        <span key={s.rollno} className="ip-selected-chip">
                          <strong>{s.name}</strong> · {s.rollno}
                          {!editingEntry && (
                            <button type="button" onClick={() => toggleStudent(s)} aria-label={`Remove ${s.name}`}>
                              <X size={12} />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {!editingEntry && (
                    <>
                      <div className={`ip-search-box ip-search-box-lg ${formErrors.students ? "has-error" : ""}`}>
                        <Search size={15} />
                        <input
                          type="text"
                          value={studentQuery}
                          onChange={(e) => setStudentQuery(e.target.value)}
                          placeholder="Type a roll number or name to find students..."
                          aria-label="Search students"
                          autoFocus
                        />
                        {studentQuery && (
                          <button type="button" className="ip-search-clear" onClick={() => setStudentQuery("")} aria-label="Clear">
                            <X size={13} />
                          </button>
                        )}
                      </div>
                      {formErrors.students && <span className="error-text">{formErrors.students}</span>}

                      {studentQuery.trim() && (
                        <div className="ip-student-results">
                          {studentResults.length === 0 ? (
                            <p className="ip-muted">No students match “{studentQuery}”.</p>
                          ) : (
                            studentResults.map((s) => {
                              const selected = form.students.some((x) => sameRoll(x.rollno, s.rollno));
                              return (
                                <button
                                  key={s.rollno}
                                  type="button"
                                  className={`ip-student-card ${selected ? "selected" : ""}`}
                                  onClick={() => toggleStudent(s)}
                                  aria-pressed={selected}
                                >
                                  <span className="ip-student-check">{selected ? <Check size={13} /> : <Plus size={13} />}</span>
                                  <span className="ip-student-main">
                                    <strong>{s.name}</strong>
                                    <small>{s.rollno}</small>
                                  </span>
                                  <span className="ip-student-meta">
                                    <span>{s.branch || "—"} · {s.year || "—"}</span>
                                    <span>
                                      {s.routeid ? `Route #${s.routeid}` : "No route"}
                                      {s.busno ? ` · Bus #${s.busno}` : ""}
                                    </span>
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                      <p className="ip-hint">Select several students at once for a placement drive — one entry is created for each.</p>
                    </>
                  )}
                </section>

                {/* Type tiles */}
                <section className="ip-form-section">
                  <h4 className="ip-form-section-title">Type <span className="req">*</span></h4>
                  <div className="ip-type-tiles" role="group" aria-label="Type">
                    {TYPE_OPTIONS.map(({ value, label, icon: Icon, className }) => (
                      <button
                        key={value}
                        type="button"
                        className={`ip-type-tile ${className} ${form.type === value ? "active" : ""}`}
                        aria-pressed={form.type === value}
                        onClick={() => updateForm({ type: value })}
                      >
                        <Icon size={22} />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  {formErrors.type && <span className="error-text">{formErrors.type}</span>}
                </section>

                {/* Company & location */}
                <section className="ip-form-section ip-form-grid">
                  <div className="traveller-field-group">
                    <label htmlFor="ip-company">Company / Organiser <span className="req">*</span></label>
                    <div className="ip-suggest-wrap">
                      <div className="ip-input-icon">
                        <Building2 size={15} />
                        <input
                          id="ip-company"
                          type="text"
                          value={form.company}
                          className={formErrors.company ? "input-error" : ""}
                          onChange={(e) => {
                            updateForm({ company: e.target.value });
                            setShowCompanySuggestions(true);
                          }}
                          onFocus={() => setShowCompanySuggestions(true)}
                          onBlur={() => setShowCompanySuggestions(false)}
                          placeholder="e.g. Zoho, TCS, ISRO"
                          autoComplete="off"
                        />
                      </div>
                      {showCompanySuggestions && companySuggestions.length > 0 && (
                        <ul className="ip-suggestions" role="listbox">
                          {companySuggestions.map((name) => (
                            <li key={name}>
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  updateForm({ company: name });
                                  setShowCompanySuggestions(false);
                                }}
                              >
                                <span>{name}</span>
                                <small>Used before</small>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {formErrors.company && <span className="error-text">{formErrors.company}</span>}
                  </div>

                  <div className="traveller-field-group">
                    <label htmlFor="ip-city">City</label>
                    <div className="ip-input-icon">
                      <MapPin size={15} />
                      <input
                        id="ip-city"
                        type="text"
                        value={form.city}
                        onChange={(e) => updateForm({ city: e.target.value })}
                        placeholder="e.g. Chennai"
                      />
                    </div>
                  </div>

                  <div className="traveller-field-group full-width">
                    <label>Location type <span className="req">*</span></label>
                    <div className="ip-chip-group" role="group" aria-label="Location type">
                      {LOCATION_OPTIONS.map((loc) => (
                        <button
                          key={loc}
                          type="button"
                          className={`traveller-filter-chip ${form.location_type === loc ? "active" : ""}`}
                          aria-pressed={form.location_type === loc}
                          onClick={() => updateForm({ location_type: loc })}
                        >
                          {loc}
                        </button>
                      ))}
                    </div>
                    {formErrors.location_type && <span className="error-text">{formErrors.location_type}</span>}
                  </div>
                </section>

                {/* Dates */}
                <section className="ip-form-section ip-form-grid">
                  <div className="traveller-field-group">
                    <label htmlFor="ip-from">From date <span className="req">*</span></label>
                    <input
                      id="ip-from"
                      type="date"
                      value={form.from_date}
                      className={formErrors.from_date ? "input-error" : ""}
                      onChange={(e) => updateForm({ from_date: e.target.value })}
                    />
                    {formErrors.from_date && <span className="error-text">{formErrors.from_date}</span>}
                  </div>
                  <div className="traveller-field-group">
                    <label htmlFor="ip-to">To date <span className="req">*</span></label>
                    <input
                      id="ip-to"
                      type="date"
                      value={form.to_date}
                      min={form.from_date || undefined}
                      className={formErrors.to_date ? "input-error" : ""}
                      onChange={(e) => updateForm({ to_date: e.target.value })}
                    />
                    {formErrors.to_date && <span className="error-text">{formErrors.to_date}</span>}
                  </div>
                  <div className="traveller-field-group full-width">
                    <div className="ip-chip-group" role="group" aria-label="Quick duration">
                      <span className="ip-filter-label">Quick:</span>
                      {QUICK_DURATIONS.map((d) => {
                        const active = form.from_date && form.to_date === d.toDate(form.from_date);
                        return (
                          <button
                            key={d.label}
                            type="button"
                            className={`traveller-filter-chip ${active ? "active" : ""}`}
                            onClick={() => applyQuickDuration(d)}
                            title={form.from_date ? `Set To date ${d.label} from the From date` : `Starts today, lasts ${d.label}`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                      {form.from_date && form.to_date && form.to_date >= form.from_date && (
                        <span className="ip-duration-note">{daysInclusive(form.from_date, form.to_date)} day(s)</span>
                      )}
                    </div>
                    {formErrors.overlap && (
                      <div className="ip-overlap-alert" role="alert">
                        <AlertCircle size={15} />
                        <span>{formErrors.overlap}</span>
                      </div>
                    )}
                  </div>
                </section>

                {/* Seat */}
                <section className="ip-form-section">
                  <h4 className="ip-form-section-title">Bus seat during this period <span className="req">*</span></h4>
                  <div className="traveller-category-segmented-control ip-seat-toggle" role="group" aria-label="Bus seat">
                    <button
                      type="button"
                      className={`category-segment-tab ${form.seat_action === "pause" ? "active" : ""}`}
                      aria-pressed={form.seat_action === "pause"}
                      onClick={() => updateForm({ seat_action: "pause" })}
                    >
                      <PauseCircle size={15} style={{ marginRight: 6 }} /> Pause seat
                    </button>
                    <button
                      type="button"
                      className={`category-segment-tab ${form.seat_action === "keep" ? "active" : ""}`}
                      aria-pressed={form.seat_action === "keep"}
                      onClick={() => updateForm({ seat_action: "keep" })}
                    >
                      <Armchair size={15} style={{ marginRight: 6 }} /> Keep seat
                    </button>
                  </div>
                  <p className="ip-hint">
                    {form.seat_action === "pause"
                      ? "The seat shows as temporarily available on the student's bus for these dates and returns to them automatically after the To date."
                      : "The seat stays reserved for the student while they are away."}
                  </p>
                </section>

                {/* Letter & remarks */}
                <section className="ip-form-section ip-form-grid">
                  <div className="traveller-field-group full-width">
                    <label>Approval / offer letter (PDF or image, max 5 MB)</label>
                    {editingEntry?.letter_id && !form.letterFile && !form.remove_letter ? (
                      <div className="ip-file-current">
                        <Paperclip size={14} />
                        <a href={letterUrl(editingEntry)} target="_blank" rel="noreferrer">
                          {editingEntry.letter_name || "Uploaded letter"}
                        </a>
                        <button type="button" className="ip-link-btn" onClick={() => fileInputRef.current?.click()}>
                          Replace
                        </button>
                        <button type="button" className="ip-link-btn danger" onClick={() => updateForm({ remove_letter: true })}>
                          Remove
                        </button>
                      </div>
                    ) : form.letterFile ? (
                      <div className="ip-file-current">
                        <Paperclip size={14} />
                        <span>{form.letterFile.name} ({Math.ceil(form.letterFile.size / 1024)} KB)</span>
                        <button type="button" className="ip-link-btn danger" onClick={clearLetterFile}>
                          Remove
                        </button>
                      </div>
                    ) : (
                      <button type="button" className="ip-upload-zone" onClick={() => fileInputRef.current?.click()}>
                        <UploadCloud size={22} />
                        <span>Click to upload the approval or offer letter</span>
                        {form.remove_letter && <small>The current letter will be removed when you save.</small>}
                      </button>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/pdf,image/png,image/jpeg,image/webp"
                      onChange={handleLetterChange}
                      hidden
                    />
                    {formErrors.letter && <span className="error-text">{formErrors.letter}</span>}
                  </div>

                  <div className="traveller-field-group full-width">
                    <label htmlFor="ip-remarks">Remarks</label>
                    <textarea
                      id="ip-remarks"
                      className="ip-textarea"
                      rows={3}
                      maxLength={1000}
                      value={form.remarks}
                      onChange={(e) => updateForm({ remarks: e.target.value })}
                      placeholder="Optional notes, e.g. reporting time, contact person"
                    />
                  </div>
                </section>
              </div>

              <div className="traveller-modal-footer">
                <button type="button" className="traveller-btn-cancel" onClick={() => setShowModal(false)} disabled={isSubmitting}>
                  Cancel
                </button>
                <button type="submit" className="traveller-btn-primary-action" disabled={isSubmitting}>
                  {isSubmitting ? <Loader2 size={16} className="spin-icon" /> : <Check size={16} />}
                  <span>
                    {isSubmitting
                      ? "Saving..."
                      : editingEntry
                      ? "Save Changes"
                      : `Add ${form.students.length > 1 ? `${form.students.length} Students` : "Student"}`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          DETAILS SIDE DRAWER
          ==================================================================== */}
      {drawerEntry && (
        <div className="ip-drawer-overlay" onClick={() => setDrawerEntry(null)}>
          <aside className="ip-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Entry details">
            <div className="ip-drawer-header">
              <div>
                <p className="ip-drawer-kicker">{drawerEntry.rollno}</p>
                <h3>{drawerEntry.name}</h3>
                <div className="ip-drawer-badges">
                  {renderTypeBadge(drawerEntry.type)}
                  {renderStatusBadge(drawerEntry.status)}
                  {renderSeatBadge(drawerEntry)}
                </div>
              </div>
              <button type="button" className="traveller-modal-close-btn" onClick={() => setDrawerEntry(null)} aria-label="Close details">
                <X size={20} />
              </button>
            </div>

            <div className="ip-drawer-body">
              <dl className="ip-detail-grid">
                <div><dt>Department</dt><dd>{drawerEntry.branch || "—"}</dd></div>
                <div><dt>Year</dt><dd>{drawerEntry.year || "—"}</dd></div>
                <div className="span-2"><dt>Company / Organiser</dt><dd>{drawerEntry.company}</dd></div>
                <div><dt>Location type</dt><dd>{drawerEntry.location_type || "—"}</dd></div>
                <div><dt>City</dt><dd>{drawerEntry.city || "—"}</dd></div>
                <div><dt>From</dt><dd>{fmtDate(drawerEntry.from_date)}</dd></div>
                <div><dt>To</dt><dd>{fmtDate(drawerEntry.to_date)}</dd></div>
                <div><dt>Duration</dt><dd>{drawerEntry.days} day(s)</dd></div>
                <div><dt>Route / Bus</dt><dd>{renderRouteBus(drawerEntry)}</dd></div>
                <div className="span-2">
                  <dt>Bus seat</dt>
                  <dd>
                    {drawerEntry.seat_action === "pause"
                      ? `Paused — shown as temporarily available ${fmtDate(drawerEntry.from_date)} to ${fmtDate(drawerEntry.to_date)}, restored automatically afterwards.`
                      : "Kept reserved for the student."}
                  </dd>
                </div>
                <div className="span-2"><dt>Attendance</dt><dd>Marked “On Duty” instead of Absent on these dates.</dd></div>
                <div className="span-2"><dt>Remarks</dt><dd>{drawerEntry.remarks || "—"}</dd></div>
                {drawerEntry.created_at && (
                  <div className="span-2">
                    <dt>Added</dt>
                    <dd>{new Date(drawerEntry.created_at).toLocaleString("en-IN")}</dd>
                  </div>
                )}
              </dl>

              <div className="ip-letter-section">
                <h4><Paperclip size={14} /> Approval / offer letter</h4>
                {drawerEntry.letter_id ? (
                  <>
                    <a className="ip-letter-open" href={letterUrl(drawerEntry)} target="_blank" rel="noreferrer">
                      <ExternalLink size={13} /> Open {drawerEntry.letter_name || "letter"} in a new tab
                    </a>
                    {String(drawerEntry.letter_mime || "").startsWith("image/") ? (
                      <img className="ip-letter-preview" src={letterUrl(drawerEntry)} alt={`Letter for ${drawerEntry.name}`} />
                    ) : (
                      <iframe className="ip-letter-preview" src={letterUrl(drawerEntry)} title={`Letter for ${drawerEntry.name}`} />
                    )}
                  </>
                ) : (
                  <p className="ip-muted">No letter uploaded.</p>
                )}
              </div>
            </div>

            <div className="ip-drawer-footer">
              <button type="button" className="traveller-btn-cancel" onClick={() => setDeleteTarget(drawerEntry)}>
                <Trash2 size={14} style={{ marginRight: 6, verticalAlign: "-2px" }} /> Delete
              </button>
              <button type="button" className="traveller-btn-primary-action" onClick={() => openEditModal(drawerEntry)}>
                <Pencil size={15} /> <span>Edit</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ====================================================================
          DELETE CONFIRMATION
          ==================================================================== */}
      {deleteTarget && (
        <div className="traveller-modal-overlay ip-delete-overlay" onClick={() => !isDeleting && setDeleteTarget(null)}>
          <div className="traveller-modal-dialog delete-dialog" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true">
            <div className="traveller-modal-header delete-header">
              <div className="traveller-modal-header-copy">
                <h3 className="traveller-modal-title">Delete Entry?</h3>
              </div>
              <button type="button" className="traveller-modal-close-btn" onClick={() => setDeleteTarget(null)} aria-label="Close">
                <X size={20} />
              </button>
            </div>
            <div className="traveller-delete-body">
              <div className="delete-icon-warning"><AlertCircle size={40} /></div>
              <p>
                Delete the <strong>{deleteTarget.type}</strong> entry for <strong>{deleteTarget.name}</strong> ({deleteTarget.rollno}) at{" "}
                <strong>{deleteTarget.company}</strong>?
              </p>
              <p className="delete-warning-sub">
                Their seat and attendance go back to normal for {fmtDate(deleteTarget.from_date)} – {fmtDate(deleteTarget.to_date)}. This cannot be undone.
              </p>
            </div>
            <div className="traveller-modal-footer">
              <button type="button" className="traveller-btn-cancel" onClick={() => setDeleteTarget(null)} disabled={isDeleting}>
                Cancel
              </button>
              <button type="button" className="traveller-btn-delete-confirm" onClick={confirmDelete} disabled={isDeleting}>
                {isDeleting ? "Deleting..." : "Delete Entry"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InternshipPlacement;
