function PdfFileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M10.5 2.5H5C4.17 2.5 3.5 3.17 3.5 4V14C3.5 14.83 4.17 15.5 5 15.5H13C13.83 15.5 14.5 14.83 14.5 14V6.5L10.5 2.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M10.5 2.5V6.5H14.5" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M6.2 9.8H11.8M6.2 12.2H9.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

function CheckCircleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M5.4 8.2L7.2 10L10.8 6.3"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function UploadFileCard() {
  return (
    <section className="upload-card" aria-label="Source PDF File">
      <div className="upload-card-header">
        <h2 className="upload-card-title">1. Source PDF File</h2>
        <span className="badge-ready">READY</span>
      </div>

      <div className="dropzone-box">
        <div className="dropzone-icon-circle">
          <PdfFileIcon />
        </div>
        <div className="dropzone-filename">mosfet_biasing_small_signal.pdf</div>
        <div className="dropzone-meta">1.9 MB · 6 pages · %PDF-1.7</div>
        <button type="button" className="switch-pdf-btn">
          Switch Sample PDF
        </button>
      </div>

      <div className="preflight-divider" />

      <h3 className="preflight-title">Pre-Flight Pipeline Checks</h3>

      <div className="preflight-list">
        <div className="preflight-row">
          <span className="preflight-left">
            <span className="preflight-check">
              <CheckCircleIcon />
            </span>
            <span>Magic-header bytes (%PDF-1.7)</span>
          </span>
          <span className="preflight-status">PASSED</span>
        </div>

        <div className="preflight-row">
          <span className="preflight-left">
            <span className="preflight-check">
              <CheckCircleIcon />
            </span>
            <span>Payload size (≤ 25 MB)</span>
          </span>
          <span className="preflight-status">1.9 MB</span>
        </div>
      </div>
    </section>
  );
}
