const STATUS_FILTERS = ["All statuses", "Verified", "Correction Suggested", "Needs Review"];
const STREAM_FILTERS = ["ALL", "CSE", "ECE", "IT", "EE"];
const CATEGORY_FILTERS = ["All categories", "Theory", "Practical / Lab", "Mandatory", "Sessional"];

export default function FilterSidebar() {
  return (
    <aside className="filter-sidebar" aria-label="Filters">
      <div className="filter-header">
        <h2 className="filter-heading">Filters</h2>
        <button type="button" className="filter-reset-btn">
          Reset
        </button>
      </div>

      <div className="filter-group">
        <span className="filter-group-label">Verification Status</span>
        <div className="filter-stack">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              className={`filter-row-btn${status === "All statuses" ? " is-active" : ""}`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-group">
        <span className="filter-group-label">Engineering Stream</span>
        <div className="filter-pill-row">
          {STREAM_FILTERS.map((stream) => (
            <button
              key={stream}
              type="button"
              className={`filter-pill${stream === "ALL" ? " is-active" : ""}`}
            >
              {stream}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-group">
        <span className="filter-group-label">Curriculum Category</span>
        <div className="filter-stack">
          {CATEGORY_FILTERS.map((category) => (
            <button
              key={category}
              type="button"
              className={`filter-row-btn${category === "All categories" ? " is-active" : ""}`}
            >
              {category}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
