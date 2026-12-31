import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { useNavigate, useLocation, useOutletContext } from 'react-router-dom';
import {
  FaIdCard,
  FaPhone,
  FaMapMarkerAlt,
  FaBus,
  FaHashtag,
  FaUser,
  FaArrowLeft,
  FaEnvelope,
  FaTimes,
  FaCamera,
  FaCheckCircle,
  FaExclamationCircle
} from 'react-icons/fa';
import { API_URL } from '../config';
import '../styles/DriverProfile.css';

const DriverProfile = () => {
  const [driverData, setDriverData] = useState(null);
  const [vehicleData, setVehicleData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Modal & Form States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    staffname: '',
    mobileno: '',
    email: '',
    doorno: '',
    streetname: '',
    city: '',
    state: '',
    pincode: '',
    photo: null
  });
  const [photoPreview, setPhotoPreview] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [showToast, setShowToast] = useState(false);

  const fileInputRef = useRef(null);
  const toastTimerRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const outletContext = useOutletContext() || {};
  const vehicleId = localStorage.getItem('vehicleId');

  // Sync modal state from DriverLayout sidebar
  useEffect(() => {
    if (outletContext.isEditProfileModalOpen !== undefined) {
      if (outletContext.isEditProfileModalOpen) {
        openModal();
      } else {
        setIsModalOpen(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outletContext.isEditProfileModalOpen]);

  // Open modal if navigated with openEditModal state
  useEffect(() => {
    if (location.state?.openEditModal) {
      openModal();
      // Clear location state to prevent re-opening on back/refresh
      window.history.replaceState({}, document.title);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  const fetchData = async () => {
    try {
      const [driverRes, vehicleRes] = await Promise.allSettled([
        axios.get(`${API_URL}/api/driver/${vehicleId}`),
        axios.get(`${API_URL}/api/vehicle/${vehicleId}`)
      ]);

      let dData = null;
      let vData = null;

      if (driverRes.status === 'fulfilled' && driverRes.value.data) {
        dData = driverRes.value.data;
      }

      if (vehicleRes.status === 'fulfilled' && vehicleRes.value.data) {
        vData = vehicleRes.value.data;
      }

      // Fallback for driver data if direct call failed
      if (!dData) {
        try {
          const listRes = await axios.get(`${API_URL}/getdrivers`);
          const matched = Array.isArray(listRes.data)
            ? listRes.data.find((d) => String(d.vehicleid) === String(vehicleId))
            : null;
          if (matched) dData = matched;
        } catch (_) {
          // ignore
        }
      }

      setDriverData(
        dData || {
          staffname: 'Assigned Driver',
          staffcode: localStorage.getItem('staffcode') || 'D001',
          mobileno: 'N/A',
          email: '',
          doorno: '',
          streetname: '',
          city: '',
          state: '',
          pincode: ''
        }
      );

      setVehicleData(
        vData || {
          vehicleid: vehicleId,
          vehicletype: 'College Bus',
          registrationno: 'N/A'
        }
      );

      setLoading(false);
      return dData;
    } catch (err) {
      console.error('Error fetching driver profile data:', err);
      setError('Failed to load profile data');
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!vehicleId) {
      navigate('/login');
      return;
    }
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicleId, navigate]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const openModal = () => {
    setFormError('');
    setIsModalOpen(true);
    if (outletContext.setIsEditProfileModalOpen) {
      outletContext.setIsEditProfileModalOpen(true);
    }

    const currentDriver = driverData || outletContext.driverData;
    if (currentDriver) {
      setFormData({
        staffname: currentDriver.staffname || '',
        mobileno: currentDriver.mobileno || '',
        email: currentDriver.email || '',
        doorno: currentDriver.doorno || '',
        streetname: currentDriver.streetname || '',
        city: currentDriver.city || '',
        state: currentDriver.state || '',
        pincode: currentDriver.pincode || '',
        photo: null
      });

      if (currentDriver.photo && currentDriver.photo !== '[object Object]') {
        setPhotoPreview(`data:image/jpeg;base64,${currentDriver.photo}`);
      } else {
        setPhotoPreview(null);
      }
    }
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setFormError('');
    if (outletContext.setIsEditProfileModalOpen) {
      outletContext.setIsEditProfileModalOpen(false);
    }
  };

  // Prefill when driverData updates and modal is open
  useEffect(() => {
    const current = driverData || outletContext.driverData;
    if (isModalOpen && current) {
      setFormData((prev) => ({
        ...prev,
        staffname: current.staffname || prev.staffname,
        mobileno: current.mobileno || prev.mobileno,
        email: current.email || prev.email,
        doorno: current.doorno || prev.doorno,
        streetname: current.streetname || prev.streetname,
        city: current.city || prev.city,
        state: current.state || prev.state,
        pincode: current.pincode || prev.pincode
      }));
      if (current.photo && current.photo !== '[object Object]' && !formData.photo) {
        setPhotoPreview(`data:image/jpeg;base64,${current.photo}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverData, outletContext.driverData, isModalOpen]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value
    }));
    if (formError) setFormError('');
  };

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        setFormError('Please select a valid image file (PNG, JPG, JPEG)');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setFormError('Image file size must be less than 5MB');
        return;
      }
      setFormData((prev) => ({
        ...prev,
        photo: file
      }));
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoPreview(reader.result);
      };
      reader.readAsDataURL(file);
      setFormError('');
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setFormError('');

    // Form Validation
    const trimmedName = formData.staffname.trim();
    const trimmedMobile = formData.mobileno.trim();

    if (!trimmedName) {
      setFormError('Driver Name is required.');
      return;
    }

    if (!trimmedMobile) {
      setFormError('Mobile Number is required.');
      return;
    }

    // Validate 10-digit mobile number format
    const cleanedMobile = trimmedMobile.replace(/\D/g, '');
    if (cleanedMobile.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setIsSubmitting(true);

    try {
      const data = new FormData();
      data.append('staffname', trimmedName);
      data.append('mobileno', trimmedMobile);
      data.append('email', formData.email.trim());
      data.append('doorno', formData.doorno.trim());
      data.append('streetname', formData.streetname.trim());
      data.append('city', formData.city.trim());
      data.append('state', formData.state.trim());
      data.append('pincode', formData.pincode.trim());

      if (formData.photo) {
        data.append('photo', formData.photo);
      }

      const res = await axios.put(`${API_URL}/api/driver/${vehicleId}`, data, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      if (res.data?.success || res.status === 200) {
        // Immediately reload driver profile data
        await fetchData();

        // Refresh sidebar driver details if available
        if (typeof outletContext.fetchDriver === 'function') {
          outletContext.fetchDriver();
        }

        // Close modal automatically
        closeModal();

        // Display success toast notification
        setShowToast(true);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          setShowToast(false);
        }, 3500);
      } else {
        setFormError(res.data?.message || 'Failed to update driver profile.');
      }
    } catch (err) {
      console.error('Error updating driver profile:', err);
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        'Error saving profile changes. Please verify your inputs and try again.';
      setFormError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/driver-dashboard');
    }
  };

  if (loading) return <div className="loading">Loading profile details...</div>;
  if (error && !driverData) return <div className="error">{error}</div>;

  const addressString = [
    driverData?.doorno,
    driverData?.streetname,
    driverData?.city,
    driverData?.state ? `${driverData.state}${driverData.pincode ? ` - ${driverData.pincode}` : ''}` : driverData?.pincode
  ]
    .filter(Boolean)
    .join(', ') || 'Address not registered';

  return (
    <div className="driver-profile-page">
      {/* Success Toast */}
      {showToast && (
        <div className="driver-profile-toast" role="status" aria-live="polite">
          <FaCheckCircle className="driver-profile-toast-icon" />
          <span>Profile updated successfully!</span>
          <button
            type="button"
            className="driver-profile-toast-close"
            onClick={() => setShowToast(false)}
            aria-label="Close notification"
          >
            <FaTimes />
          </button>
        </div>
      )}

      {/* Top Workspace Header */}
      <div className="driver-dashboard-content-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <button
            className="back-btn"
            onClick={handleBack}
            title="Back to Dashboard"
            aria-label="Back to Dashboard"
          >
            <FaArrowLeft />
          </button>
          <div>
            <p className="driver-dashboard-content-eyebrow">Driver Workspace</p>
            <h2>Driver Profile</h2>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div className="driver-dashboard-status">
            <span className="driver-dashboard-status-dot"></span>
            <span>Assigned Profile</span>
          </div>
        </div>
      </div>

      {/* Profile Details Container */}
      <div className="driver-profile-container">
        <div className="profile-content-grid">
          {/* Driver Info Card */}
          <div className="details-card">
            <div className="card-header">
              <FaIdCard className="card-icon" />
              <h2>Driver Information</h2>
            </div>

            {driverData?.photo && driverData.photo !== '[object Object]' && (
              <div className="profile-photo-container">
                <img
                  src={`data:image/jpeg;base64,${driverData.photo}`}
                  alt="Driver"
                  className="profile-photo-large"
                  onError={(e) => {
                    e.target.style.display = 'none';
                  }}
                />
              </div>
            )}

            <div className="info-row">
              <span className="info-label">
                <FaHashtag className="label-icon" /> Staff Code
              </span>
              <span className="info-value">{driverData?.staffcode || '-'}</span>
            </div>
            <div className="info-row">
              <span className="info-label">
                <FaUser className="label-icon" /> Name
              </span>
              <span className="info-value">{driverData?.staffname || '-'}</span>
            </div>
            <div className="info-row">
              <span className="info-label">
                <FaPhone className="label-icon" /> Mobile
              </span>
              <span className="info-value">{driverData?.mobileno || '-'}</span>
            </div>
            {driverData?.email && (
              <div className="info-row">
                <span className="info-label">
                  <FaEnvelope className="label-icon" /> Email
                </span>
                <span className="info-value">{driverData.email}</span>
              </div>
            )}
            <div className="info-row">
              <span className="info-label">
                <FaMapMarkerAlt className="label-icon" /> Address
              </span>
              <span className="info-value" style={{ lineHeight: '1.4' }}>
                {addressString}
              </span>
            </div>
          </div>

          {/* Vehicle Info Card */}
          <div className="details-card">
            <div className="card-header">
              <FaBus className="card-icon" />
              <h2>Vehicle Information</h2>
            </div>

            <div className="info-row">
              <span className="info-label">
                <FaHashtag className="label-icon" /> Vehicle ID
              </span>
              <span className="info-value">{vehicleData?.vehicleid || vehicleId || '-'}</span>
            </div>
            <div className="info-row">
              <span className="info-label">
                <FaBus className="label-icon" /> Vehicle Type
              </span>
              <span className="info-value">{vehicleData?.vehicletype || 'College Bus'}</span>
            </div>
            <div className="info-row">
              <span className="info-label">
                <FaIdCard className="label-icon" /> Registration No
              </span>
              <span className="info-value">{vehicleData?.registrationno || '-'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          POPUP MODAL: EDIT DRIVER PROFILE
          ==================================================================== */}
      {isModalOpen && (
        <div
          className="driver-edit-modal-backdrop"
          onClick={closeModal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="driver-edit-modal-title"
        >
          <div
            className="driver-edit-modal-dialog"
            onClick={(e) => e.stopPropagation()} // Prevent accidental closing when clicking inside modal
          >
            {/* Modal Header */}
            <div className="driver-edit-modal-header">
              <div>
                <h3 id="driver-edit-modal-title" className="driver-edit-modal-title">
                  Edit Driver Profile
                </h3>
                <p className="driver-edit-modal-subtitle">
                  Update your personal details, contact info, and profile photo
                </p>
              </div>
              <button
                type="button"
                className="driver-edit-modal-close-btn"
                onClick={closeModal}
                disabled={isSubmitting}
                aria-label="Close modal"
                title="Close"
              >
                <FaTimes />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveProfile} className="driver-edit-modal-form">
              <div className="driver-edit-modal-body">
                {/* Error Banner */}
                {formError && (
                  <div className="driver-edit-alert" role="alert">
                    <FaExclamationCircle />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Read-Only Assigned Identifiers Strip */}
                <div className="driver-edit-readonly-strip">
                  <div className="readonly-item">
                    <span className="readonly-label">
                      <FaHashtag /> Staff Code
                    </span>
                    <span className="readonly-val">{driverData?.staffcode || '-'}</span>
                  </div>
                  <div className="readonly-item">
                    <span className="readonly-label">
                      <FaBus /> Assigned Vehicle
                    </span>
                    <span className="readonly-val">{vehicleData?.vehicleid || vehicleId || '-'}</span>
                  </div>
                </div>

                {/* Profile Photo Section */}
                <div className="driver-edit-photo-section">
                  {photoPreview ? (
                    <img
                      src={photoPreview}
                      alt="Driver preview"
                      className="driver-edit-photo-preview"
                    />
                  ) : (
                    <div className="driver-edit-photo-placeholder">
                      <FaUser />
                    </div>
                  )}

                  <div className="driver-edit-photo-meta">
                    <span className="driver-edit-photo-label">Profile Photo</span>
                    <p className="driver-edit-photo-hint">JPG, PNG, or JPEG up to 5MB</p>
                    <button
                      type="button"
                      className="driver-edit-change-photo-btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FaCamera />
                      <span>{photoPreview ? 'Change Photo' : 'Upload Photo'}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={handlePhotoChange}
                      style={{ display: 'none' }}
                    />
                  </div>
                </div>

                {/* Editable Fields Grid */}
                <div className="driver-edit-grid">
                  {/* Driver Name */}
                  <div className="driver-edit-field">
                    <label htmlFor="driver-modal-name">
                      <FaUser /> Driver Name <span className="req-star">*</span>
                    </label>
                    <input
                      id="driver-modal-name"
                      type="text"
                      name="staffname"
                      value={formData.staffname}
                      onChange={handleInputChange}
                      placeholder="Enter full name"
                      required
                    />
                  </div>

                  {/* Mobile Number */}
                  <div className="driver-edit-field">
                    <label htmlFor="driver-modal-mobile">
                      <FaPhone /> Mobile Number <span className="req-star">*</span>
                    </label>
                    <input
                      id="driver-modal-mobile"
                      type="tel"
                      name="mobileno"
                      value={formData.mobileno}
                      onChange={handleInputChange}
                      placeholder="Enter 10-digit mobile number"
                      required
                    />
                  </div>
                </div>

                {/* Email Address */}
                <div className="driver-edit-field">
                  <label htmlFor="driver-modal-email">
                    <FaEnvelope /> Email Address
                  </label>
                  <input
                    id="driver-modal-email"
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleInputChange}
                    placeholder="Enter email address (optional)"
                  />
                </div>

                {/* Address Section */}
                <div className="driver-edit-field">
                  <label>
                    <FaMapMarkerAlt /> Address
                  </label>
                  <div className="driver-edit-address-block">
                    <div className="driver-edit-address-row">
                      <input
                        type="text"
                        name="doorno"
                        value={formData.doorno}
                        onChange={handleInputChange}
                        placeholder="Door / Flat No. (e.g. 12/A)"
                      />
                      <input
                        type="text"
                        name="streetname"
                        value={formData.streetname}
                        onChange={handleInputChange}
                        placeholder="Street / Locality"
                      />
                    </div>
                    <div className="driver-edit-address-row-3">
                      <input
                        type="text"
                        name="city"
                        value={formData.city}
                        onChange={handleInputChange}
                        placeholder="City (e.g. Kovilpatti)"
                      />
                      <input
                        type="text"
                        name="state"
                        value={formData.state}
                        onChange={handleInputChange}
                        placeholder="State"
                      />
                      <input
                        type="text"
                        name="pincode"
                        value={formData.pincode}
                        onChange={handleInputChange}
                        placeholder="Pincode"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Modal Footer with Cancel & Save Changes buttons */}
              <div className="driver-edit-modal-footer">
                <button
                  type="button"
                  className="driver-modal-btn-cancel"
                  onClick={closeModal}
                  disabled={isSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="driver-modal-btn-save"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DriverProfile;
