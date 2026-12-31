import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import {
  X,
  User,
  Upload,
  AlertCircle,
  Loader2,
  Image as ImageIcon,
  Bus,
  Route as RouteIcon
} from "lucide-react";
import { API_URL } from "../../config";
import "../../styles/ViewDriver.css";

const EditDriverModal = ({ isOpen, onClose, onSuccess, driver }) => {
  const [driverType, setDriverType] = useState("permanent");
  const [formData, setFormData] = useState({
    staffcode: "",
    staffname: "",
    vehicleid: "",
    routeid: "",
    doorno: "",
    streetname: "",
    city: "",
    state: "",
    pincode: "",
    mobileno: "",
    email: "",
    photo: null
  });

  const [vehicles, setVehicles] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [loadingData, setLoadingData] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const fileInputRef = useRef(null);

  // Fetch vehicles and routes on mount/open
  useEffect(() => {
    if (!isOpen) return;

    const fetchVehiclesAndRoutes = async () => {
      setLoadingData(true);
      try {
        const [vehiclesRes, routesRes] = await Promise.allSettled([
          axios.get(`${API_URL}/getVehicle`),
          axios.get(`${API_URL}/getRoute`)
        ]);

        const vList =
          vehiclesRes.status === "fulfilled" && Array.isArray(vehiclesRes.value.data)
            ? vehiclesRes.value.data
            : [];
        const rList =
          routesRes.status === "fulfilled" && Array.isArray(routesRes.value.data)
            ? routesRes.value.data
            : [];

        setVehicles(vList);
        setRoutes(rList);

        // If driver has a vehicle and no route set yet, infer route from vehicle
        if (driver?.vehicleid && vList.length > 0) {
          const matchedVeh = vList.find(
            (v) => String(v.vehicleid) === String(driver.vehicleid)
          );
          if (matchedVeh?.routeid) {
            setFormData((prev) => ({
              ...prev,
              routeid: prev.routeid || String(matchedVeh.routeid)
            }));
          }
        }
      } catch (err) {
        console.error("Error fetching vehicles/routes for Edit Driver:", err);
      } finally {
        setLoadingData(false);
      }
    };

    fetchVehiclesAndRoutes();
  }, [isOpen, driver]);

  // Load existing driver details into form state
  useEffect(() => {
    if (isOpen && driver) {
      setErrorMessage("");
      setFieldErrors({});

      const type = String(driver.driver_type || "permanent").toLowerCase();
      setDriverType(type);

      // Match route if routename is present in driver record
      let initialRouteId = driver.routeid || "";
      if (!initialRouteId && driver.routename && routes.length > 0) {
        const matchedRoute = routes.find(
          (r) => String(r.routename).toLowerCase() === String(driver.routename).toLowerCase()
        );
        if (matchedRoute) {
          initialRouteId = String(matchedRoute.routeid);
        }
      }

      setFormData({
        staffcode: driver.staffcode || "",
        staffname: driver.staffname || driver.name || "",
        vehicleid: driver.vehicleid || "",
        routeid: initialRouteId,
        doorno: driver.doorno || "",
        streetname: driver.streetname || "",
        city: driver.city || "",
        state: driver.state || "",
        pincode: driver.pincode || "",
        mobileno: driver.mobileno || "",
        email: driver.email || "",
        photo: null
      });

      setPhotoPreview(driver.imageUrl || null);
    }
  }, [isOpen, driver, routes]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !driver) return null;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const handleVehicleChange = (e) => {
    const selectedVehId = e.target.value;
    let autoRouteId = formData.routeid;

    if (selectedVehId) {
      const matchedVeh = vehicles.find(
        (v) => String(v.vehicleid) === String(selectedVehId)
      );
      if (matchedVeh?.routeid) {
        autoRouteId = String(matchedVeh.routeid);
      }
    }

    setFormData((prev) => ({
      ...prev,
      vehicleid: selectedVehId,
      routeid: autoRouteId
    }));

    if (fieldErrors.vehicleid) {
      setFieldErrors((prev) => ({ ...prev, vehicleid: "" }));
    }
  };

  const handleRouteChange = (e) => {
    const selectedRouteId = e.target.value;
    setFormData((prev) => ({
      ...prev,
      routeid: selectedRouteId
    }));
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith("image/")) {
        setFieldErrors((prev) => ({
          ...prev,
          photo: "Please upload an image file (PNG, JPG, JPEG)"
        }));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setFieldErrors((prev) => ({
          ...prev,
          photo: "Image file size must be less than 5MB"
        }));
        return;
      }
      setFormData((prev) => ({ ...prev, photo: file }));
      setFieldErrors((prev) => ({ ...prev, photo: "" }));

      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoPreview(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const validateForm = () => {
    const errors = {};
    if (!formData.staffname.trim()) errors.staffname = "Staff Name is required";
    if (!formData.mobileno.trim()) errors.mobileno = "Mobile Number is required";

    if (driverType === "permanent") {
      if (!formData.vehicleid) errors.vehicleid = "Vehicle Assignment is required";
      if (!formData.doorno.trim()) errors.doorno = "Door No is required";
      if (!formData.streetname.trim()) errors.streetname = "Street Name is required";
      if (!formData.city.trim()) errors.city = "City is required";
      if (!formData.state.trim()) errors.state = "State is required";
      if (!formData.pincode.trim()) errors.pincode = "Pincode is required";
    } else {
      if (!formData.streetname.trim()) errors.streetname = "Address is required";
      if (!formData.city.trim()) errors.city = "City is required";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage("");

    if (!validateForm()) {
      setErrorMessage("Please fill in all required fields marked with an asterisk (*).");
      return;
    }

    setIsSubmitting(true);

    try {
      const data = new FormData();
      data.append("driver_type", driverType);
      data.append("staffcode", formData.staffcode.trim());
      data.append("staffname", formData.staffname.trim());
      data.append("mobileno", formData.mobileno.trim());
      data.append("email", formData.email.trim());
      data.append("streetname", formData.streetname.trim());
      data.append("city", formData.city.trim());

      if (driverType === "permanent") {
        data.append("vehicleid", formData.vehicleid);
        data.append("routeid", formData.routeid);
        data.append("doorno", formData.doorno.trim());
        data.append("state", formData.state.trim());
        data.append("pincode", formData.pincode.trim());
        if (formData.photo) {
          data.append("photo", formData.photo);
        }
      } else {
        data.append("vehicleid", "");
        data.append("routeid", "");
        data.append("doorno", "");
        data.append("state", "");
        data.append("pincode", "");
      }

      const url = `${API_URL}/updateDriver/${encodeURIComponent(driver.staffcode)}`;
      const response = await axios.put(url, data);

      if (response.data?.success || response.status === 200) {
        onSuccess(
          `Driver ${formData.staffname} (${formData.staffcode}) updated successfully!`,
          "success",
          "Driver Updated"
        );
        onClose();
      } else {
        setErrorMessage(response.data?.message || "Failed to update driver record.");
      }
    } catch (err) {
      console.error("Error updating driver record:", err);
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        "Failed to update driver details. Please verify your inputs.";
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="driver-modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
    >
      <div className="driver-modal-dialog">
        {/* Modal Header */}
        <div className="driver-modal-header">
          <div className="driver-modal-header-copy">
            <div className="driver-modal-badge">
              <User size={18} />
            </div>
            <div>
              <h3 className="driver-modal-title">Edit Driver</h3>
              <p className="driver-modal-subtitle">
                Update driver details, vehicle assignment, and route assignment for{" "}
                <strong>{driver.staffname || driver.staffcode}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            className="driver-modal-close-btn"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close dialog"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="driver-modal-form">
          <div className="driver-modal-body">
            {errorMessage && (
              <div className="driver-modal-alert alert-error" role="alert">
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="driver-form-grid">
              {/* Staff Code (Read-Only) */}
              <div className="driver-field-group">
                <label htmlFor="edit-driver-staffcode">
                  Staff Code <span className="req">*</span>
                </label>
                <input
                  id="edit-driver-staffcode"
                  type="text"
                  name="staffcode"
                  value={formData.staffcode}
                  disabled
                  className="disabled-input"
                  title="Staff Code cannot be changed"
                />
              </div>

              {/* Staff Name */}
              <div className="driver-field-group">
                <label htmlFor="edit-driver-staffname">
                  Driver Name <span className="req">*</span>
                </label>
                <input
                  id="edit-driver-staffname"
                  type="text"
                  name="staffname"
                  placeholder="Enter full name"
                  value={formData.staffname}
                  onChange={handleInputChange}
                  className={fieldErrors.staffname ? "input-error" : ""}
                  required
                />
                {fieldErrors.staffname && (
                  <span className="field-error-text">{fieldErrors.staffname}</span>
                )}
              </div>

              {/* Mobile Number */}
              <div className="driver-field-group">
                <label htmlFor="edit-driver-mobileno">
                  Mobile Number <span className="req">*</span>
                </label>
                <input
                  id="edit-driver-mobileno"
                  type="tel"
                  name="mobileno"
                  placeholder="Enter 10-digit mobile number"
                  value={formData.mobileno}
                  onChange={handleInputChange}
                  className={fieldErrors.mobileno ? "input-error" : ""}
                  required
                />
                {fieldErrors.mobileno && (
                  <span className="field-error-text">{fieldErrors.mobileno}</span>
                )}
              </div>

              {/* Email Address */}
              <div className="driver-field-group">
                <label htmlFor="edit-driver-email">Email Address</label>
                <input
                  id="edit-driver-email"
                  type="email"
                  name="email"
                  placeholder="e.g. driver@nec.edu.in"
                  value={formData.email}
                  onChange={handleInputChange}
                />
              </div>

              {/* Vehicle Assignment (Permanent Drivers) */}
              {driverType === "permanent" && (
                <div className="driver-field-group">
                  <label htmlFor="edit-driver-vehicleid">
                    <Bus size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: "4px" }} />
                    Vehicle Assignment <span className="req">*</span>
                  </label>
                  <select
                    id="edit-driver-vehicleid"
                    name="vehicleid"
                    value={formData.vehicleid}
                    onChange={handleVehicleChange}
                    className={fieldErrors.vehicleid ? "input-error" : ""}
                    required
                  >
                    <option value="">-- Select Vehicle --</option>
                    {vehicles.map((v) => (
                      <option key={v.vehicleid} value={v.vehicleid}>
                        Vehicle #{v.vehicleid} {v.vehicletype ? `(${v.vehicletype})` : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.vehicleid && (
                    <span className="field-error-text">{fieldErrors.vehicleid}</span>
                  )}
                </div>
              )}

              {/* Route Assignment (Permanent Drivers) */}
              {driverType === "permanent" && (
                <div className="driver-field-group">
                  <label htmlFor="edit-driver-routeid">
                    <RouteIcon size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: "4px" }} />
                    Route Assignment
                  </label>
                  <select
                    id="edit-driver-routeid"
                    name="routeid"
                    value={formData.routeid}
                    onChange={handleRouteChange}
                  >
                    <option value="">-- Select Route --</option>
                    {routes.map((r) => (
                      <option key={r.routeid} value={r.routeid}>
                        {r.routeid} - {r.routename} {r.city ? `(${r.city})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Door No */}
              {driverType === "permanent" && (
                <div className="driver-field-group">
                  <label htmlFor="edit-driver-doorno">
                    Door No <span className="req">*</span>
                  </label>
                  <input
                    id="edit-driver-doorno"
                    type="text"
                    name="doorno"
                    placeholder="e.g. 12/B"
                    value={formData.doorno}
                    onChange={handleInputChange}
                    className={fieldErrors.doorno ? "input-error" : ""}
                    required
                  />
                  {fieldErrors.doorno && (
                    <span className="field-error-text">{fieldErrors.doorno}</span>
                  )}
                </div>
              )}

              {/* Street Name / Address */}
              <div className="driver-field-group">
                <label htmlFor="edit-driver-streetname">
                  {driverType === "temporary" ? "Address" : "Street Name"}{" "}
                  <span className="req">*</span>
                </label>
                <input
                  id="edit-driver-streetname"
                  type="text"
                  name="streetname"
                  placeholder={
                    driverType === "temporary" ? "Enter Address" : "Enter Street Name"
                  }
                  value={formData.streetname}
                  onChange={handleInputChange}
                  className={fieldErrors.streetname ? "input-error" : ""}
                  required
                />
                {fieldErrors.streetname && (
                  <span className="field-error-text">{fieldErrors.streetname}</span>
                )}
              </div>

              {/* City */}
              <div className="driver-field-group">
                <label htmlFor="edit-driver-city">
                  City <span className="req">*</span>
                </label>
                <input
                  id="edit-driver-city"
                  type="text"
                  name="city"
                  placeholder="Enter City"
                  value={formData.city}
                  onChange={handleInputChange}
                  className={fieldErrors.city ? "input-error" : ""}
                  required
                />
                {fieldErrors.city && (
                  <span className="field-error-text">{fieldErrors.city}</span>
                )}
              </div>

              {/* State */}
              {driverType === "permanent" && (
                <div className="driver-field-group">
                  <label htmlFor="edit-driver-state">
                    State <span className="req">*</span>
                  </label>
                  <input
                    id="edit-driver-state"
                    type="text"
                    name="state"
                    placeholder="Enter State"
                    value={formData.state}
                    onChange={handleInputChange}
                    className={fieldErrors.state ? "input-error" : ""}
                    required
                  />
                  {fieldErrors.state && (
                    <span className="field-error-text">{fieldErrors.state}</span>
                  )}
                </div>
              )}

              {/* Pincode */}
              {driverType === "permanent" && (
                <div className="driver-field-group">
                  <label htmlFor="edit-driver-pincode">
                    Pincode <span className="req">*</span>
                  </label>
                  <input
                    id="edit-driver-pincode"
                    type="text"
                    name="pincode"
                    placeholder="Enter 6-digit Pincode"
                    value={formData.pincode}
                    onChange={handleInputChange}
                    className={fieldErrors.pincode ? "input-error" : ""}
                    required
                  />
                  {fieldErrors.pincode && (
                    <span className="field-error-text">{fieldErrors.pincode}</span>
                  )}
                </div>
              )}

              {/* Photo Upload (Optional on Edit) */}
              {driverType === "permanent" && (
                <div className="driver-field-group full-width">
                  <label htmlFor="edit-driver-photo">Driver Photo</label>
                  <div className="driver-photo-upload-container">
                    {photoPreview ? (
                      <div className="photo-preview-box">
                        <img
                          src={photoPreview}
                          alt="Driver"
                          className="photo-preview-img"
                        />
                        <div className="photo-preview-details">
                          <span className="photo-preview-name">
                            {formData.photo ? formData.photo.name : "Current Photo"}
                          </span>
                          <button
                            type="button"
                            className="btn-change-photo"
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Upload size={13} />
                            <span>Change Photo</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className="photo-drop-zone"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <div className="photo-drop-icon">
                          <ImageIcon size={24} />
                        </div>
                        <div className="photo-drop-text">
                          <strong>Click to upload driver photo</strong>
                          <span>PNG, JPG, or JPEG up to 5MB</span>
                        </div>
                      </div>
                    )}
                    <input
                      ref={fileInputRef}
                      id="edit-driver-photo"
                      type="file"
                      name="photo"
                      accept="image/jpeg,image/png"
                      onChange={handleFileChange}
                      style={{ display: "none" }}
                    />
                  </div>
                  {fieldErrors.photo && (
                    <span className="field-error-text">{fieldErrors.photo}</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Modal Footer with EXACT Buttons: Cancel & Update Driver */}
          <div className="driver-modal-footer">
            <button
              type="button"
              className="driver-btn-cancel"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="driver-btn-submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="spin-icon" />
                  <span>Updating Driver...</span>
                </>
              ) : (
                <span>Update Driver</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditDriverModal;
