const PAGES = ["P1", "P2", "P3", "P4"];

function DocumentIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M9.5 2H4.5C3.95 2 3.5 2.45 3.5 3V13C3.5 13.55 3.95 14 4.5 14H11.5C12.05 14 12.5 13.55 12.5 13V5L9.5 2Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <path d="M9.5 2V5H12.5" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
      <path d="M5.5 8H10.5M5.5 10.5H8.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export default function PreservedSource() {
  return (
    <section className="workspace-panel" aria-label="Preserved Source">
      <div className="panel-header">
        <div className="panel-title-group">
          <DocumentIcon />
          <span>Preserved Source</span>
        </div>

        <div className="page-pills">
          {PAGES.map((page) => (
            <button
              key={page}
              type="button"
              className={`page-pill${page === "P2" ? " is-active" : ""}`}
            >
              {page}
            </button>
          ))}
        </div>
      </div>

      <div className="source-body">
        <div className="source-meta-bar">
          <span className="source-page-label">PAGE 2 OF 4 · EXTRACTED BY PYMUPDF</span>
          <span className="source-readonly-label">READ-ONLY</span>
        </div>

        <h2 className="source-heading">2.2 Steps to Compute Thevenin Equivalent (R_TH, V_TH)</h2>

        <p className="source-step">
          1. Remove the load resistor R_L from terminals A and B to form an open-circuit port.
        </p>

        <div className="source-correction-box">
          2. “To find Thevenin equivalent resistance across load terminals, keep independent voltage
          sources closed and{" "}
          <span className="source-correction-underline">independent current sources closed.</span>”
        </div>

        <p className="source-step">
          3. Calculate V_TH as the open-circuit voltage V_AB across terminals A and B using nodal or
          mesh equations.
        </p>
      </div>

      <div className="source-footer">
        <span>SHA-256: 9f4c...b21a</span>
        <span>Unmodified binary</span>
      </div>
    </section>
  );
}
