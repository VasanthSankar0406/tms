import React from "react";
import { Outlet } from "react-router-dom";

/**
 * Wrapper for pages that are NOT inside <AppLayout /> (Login, driver portal).
 * The window no longer scrolls, so these pages scroll inside this container.
 */
const ScrollPage = () => (
  <div className="scroll-page">
    <Outlet />
  </div>
);

export default ScrollPage;
