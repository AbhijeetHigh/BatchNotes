import BrandMark from "./BrandMark";

function ArrowLeftIcon() {
  return <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 12.5L5.5 8L10 3.5M6 8H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function PublishTrayIcon() {
  return <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 10V3.2M8 3.2L5.4 5.8M8 3.2L10.6 5.8M3 10.5V12.2C3 12.75 3.45 13.2 4 13.2H12C12.55 13.2 13 12.75 13 12.2V10.5" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function DocActionIcon() {
  return <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M9.5 2.2H4.5C3.95 2.2 3.5 2.65 3.5 3.2V12.8C3.5 13.35 3.95 13.8 4.5 13.8H11.5C12.05 13.8 12.5 13.35 12.5 12.8V5.2L9.5 2.2Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round"/><path d="M9.5 2.2V5.2H12.5" stroke="currentColor" strokeWidth="1.35"/></svg>;
}
export default function Navbar({ variant }) {
  const editor = variant !== "archive" && variant !== "upload";
  return <header className="topbar"><div className="container topbar-inner">
    <div className="topbar-left">
      {variant !== "archive" && <a href="/" className="back-pill"><ArrowLeftIcon/><span>Home</span></a>}
      <a href="/" className="brand-lockup"><BrandMark/><span className="brand-name">BatchNotes</span></a>
      {variant !== "archive" && <div className="breadcrumb"><span className="breadcrumb-strong">{editor ? "NOTE EDITOR" : "UPLOAD PIPELINE"}</span><span className="breadcrumb-sep">/</span><span className="breadcrumb-muted">MAKAUT 2026–27</span></div>}
    </div>
    <nav className="segmented-nav" aria-label="Primary navigation">
      <a href="/" className={`seg-nav-item${!variant ? " is-active" : ""}`}>Workspace</a>
      <a href="/archive" className={`seg-nav-item${variant === "archive" ? " is-active" : ""}`}>Archive &amp; Search</a>
      <a href="/editor" className={`seg-nav-item${editor ? " is-active" : ""}`}>Note Editor</a>
    </nav>
    <div className="topbar-right">
      {variant === "archive" ? <><span className="status-pill-mono">ARCHIVE</span><a href="/upload" className="btn btn-light">Upload PDF</a></> : variant === "upload" ? <><a href="/archive" className="btn btn-dark">Browse Archive</a><a href="#upload-form" className="btn btn-light"><DocActionIcon/><span>Choose PDF below</span></a></> : <><span className="saved-meta">Local workspace</span><a href="/upload" className="btn btn-light"><PublishTrayIcon/><span>Contribute PDF</span></a></>}
    </div>
  </div></header>;
}
