import BrandMark from "./BrandMark";

function ArrowLeftIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M10 12.5L5.5 8L10 3.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6 8H13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PublishTrayIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 10V3.2M8 3.2L5.4 5.8M8 3.2L10.6 5.8"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3 10.5V12.2C3 12.75 3.45 13.2 4 13.2H12C12.55 13.2 13 12.75 13 12.2V10.5"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
    </svg>
  );
}

function DocActionIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M9.5 2.2H4.5C3.95 2.2 3.5 2.65 3.5 3.2V12.8C3.5 13.35 3.95 13.8 4.5 13.8H11.5C12.05 13.8 12.5 13.35 12.5 12.8V5.2L9.5 2.2Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 2.2V5.2H12.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function Navbar({ variant }) {
  if (variant === "archive") {
    return (
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="topbar-left">
            <div className="brand-lockup">
              <BrandMark />
              <span className="brand-name">BatchNotes</span>
            </div>
          </div>

          <nav className="segmented-nav" aria-label="Primary navigation">
            <button type="button" className="seg-nav-item">
              Workspace
            </button>
            <button type="button" className="seg-nav-item is-active">
              Archive &amp; Search
            </button>
            <button type="button" className="seg-nav-item">
              Note Editor
            </button>
          </nav>

          <div className="topbar-right">
            <span className="status-pill-mono">16 MB INDEXED</span>
            <button type="button" className="btn btn-light">
              Upload PDF
            </button>
          </div>
        </div>
      </header>
    );
  }

  if (variant === "upload") {
    return (
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="topbar-left">
            <button type="button" className="back-pill">
              <ArrowLeftIcon />
              <span>Workspace</span>
            </button>
            <BrandMark />
            <div className="breadcrumb">
              <span className="breadcrumb-strong is-upper">UPLOAD PIPELINE</span>
              <span className="breadcrumb-sep">/</span>
              <span className="breadcrumb-muted">MAKAUT 2026–27</span>
            </div>
          </div>

          <div className="topbar-right">
            <button type="button" className="btn btn-dark">
              Browse Archive
            </button>
            <button type="button" className="btn btn-light">
              <DocActionIcon />
              <span>Upload &amp; Verify PDF</span>
            </button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="topbar">
      <div className="container topbar-inner">
        <div className="topbar-left">
          <button type="button" className="back-pill">
            <ArrowLeftIcon />
            <span>Workspace</span>
          </button>
          <BrandMark />
          <div className="breadcrumb">
            <span className="breadcrumb-strong">26-ES-EE101</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-muted">thevenin_norton_lecture_notes.pdf</span>
          </div>
        </div>

        <div className="topbar-right">
          <span className="saved-meta">Draft saved · 2m ago</span>
          <button type="button" className="btn btn-light">
            <PublishTrayIcon />
            <span>Publish Revision</span>
          </button>
        </div>
      </div>
    </header>
  );
}
