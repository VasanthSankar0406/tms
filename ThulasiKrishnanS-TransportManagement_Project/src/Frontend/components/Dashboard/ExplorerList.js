import React, { useState, useEffect, useMemo } from "react";
import {
  FaRoute,
  FaMapMarkerAlt,
  FaBus,
  FaUsers,
  FaUserTie,
  FaChevronRight,
  FaChevronLeft,
  FaLayerGroup
} from "react-icons/fa";
import {
  getItemKey,
  isSelected,
  getPrimaryLabel,
  getSecondaryBadges
} from "./dashboardUtils";

const getSectionIcon = (section) => {
  switch (section) {
    case "routes":
      return <FaRoute />;
    case "stages":
      return <FaMapMarkerAlt />;
    case "vehicles":
      return <FaBus />;
    case "travellers":
      return <FaUsers />;
    case "drivers":
      return <FaUserTie />;
    default:
      return <FaLayerGroup />;
  }
};

const ExplorerList = ({
  items = [],
  selectedItem,
  onSelectItem,
  activeSection
}) => {
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  // Reset to page 1 whenever items length or activeSection changes
  useEffect(() => {
    setCurrentPage(1);
  }, [items.length, activeSection]);

  const totalPages = Math.ceil(items.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, items.length);

  const paginatedItems = useMemo(() => {
    return items.slice(startIndex, startIndex + itemsPerPage);
  }, [items, startIndex, itemsPerPage]);

  const handlePrevPage = () => {
    if (currentPage > 1) {
      setCurrentPage((prev) => prev - 1);
    }
  };

  const handleNextPage = () => {
    if (currentPage < totalPages) {
      setCurrentPage((prev) => prev + 1);
    }
  };

  const handlePageClick = (pageNum) => {
    setCurrentPage(pageNum);
  };

  return (
    <div className="dashboard-list-container">
      <div className="dashboard-list-shell">
        {paginatedItems.map((item) => {
          const selected = isSelected(activeSection, selectedItem, item);
          const badges = getSecondaryBadges(activeSection, item);

          return (
            <button
              key={getItemKey(activeSection, item)}
              type="button"
              className={`dashboard-list-card ${selected ? "active" : ""}`}
              onClick={() => onSelectItem(item)}
            >
              <div className="list-card-left">
                <div className={`list-card-icon icon-${activeSection}`}>
                  {getSectionIcon(activeSection)}
                </div>
                <div className="list-card-text">
                  <strong className="list-card-title">
                    {getPrimaryLabel(activeSection, item)}
                  </strong>
                  <div className="list-card-badges">
                    {badges.map((b, idx) => (
                      <span key={idx} className={`mini-badge badge-${b.type}`}>
                        {b.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="list-card-right">
                <FaChevronRight className="card-chevron" />
              </div>
            </button>
          );
        })}

        {items.length === 0 && (
          <div className="dashboard-empty-card">
            <p>No records found matching your selection.</p>
          </div>
        )}
      </div>

      {/* Pagination Bar */}
      {items.length > 0 && (
        <div className="dashboard-pagination-bar">
          <div className="pagination-info">
            Showing <strong>{startIndex + 1}</strong>–<strong>{endIndex}</strong> of <strong>{items.length}</strong>
          </div>

          <div className="pagination-controls">
            <button
              type="button"
              className="pagination-btn prev-btn"
              onClick={handlePrevPage}
              disabled={currentPage === 1}
              title="Previous Page"
            >
              <FaChevronLeft />
              <span>Prev</span>
            </button>

            <div className="pagination-pages">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                <button
                  key={pageNum}
                  type="button"
                  className={`page-num-btn ${currentPage === pageNum ? "active" : ""}`}
                  onClick={() => handlePageClick(pageNum)}
                >
                  {pageNum}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="pagination-btn next-btn"
              onClick={handleNextPage}
              disabled={currentPage === totalPages}
              title="Next Page"
            >
              <span>Next</span>
              <FaChevronRight />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExplorerList;
