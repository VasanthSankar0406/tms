import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { getRole } from "../auth";

/** Shows its children only for a logged-in user with the given role; otherwise goes to login. */
const RequireRole = ({ role, children }) => {
  const location = useLocation();
  if (getRole() !== role) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return children;
};

export default RequireRole;
