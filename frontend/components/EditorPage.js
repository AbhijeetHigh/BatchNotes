import Navbar from "./Navbar";
import PreservedSource from "./PreservedSource";
import MarkdownEditor from "./MarkdownEditor";

function CopyIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.5" y="5.5" width="7.5" height="8.5" rx="1.3" stroke="currentColor" strokeWidth="1.25" />
      <path
        d="M3.5 10.5H3C2.45 10.5 2 10.05 2 9.5V3C2 2.45 2.45 2 3 2H9.5C10.05 2 10.5 2.45 10.5 3V3.5"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

function FlagAlertIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 5.2V8.3M8 10.7H8.01" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

const METADATA_COLUMNS = [
  { label: "Course", value: "26-ES-EE101 · BEEE" },
  { label: "Contributor", value: "A. Chatterjee · CSE 4" },
  { label: "Source Archive", value: "2.4 MB · 4 pages" },
  { label: "Synthesis Scope", value: "CSE 1 – CSE 5 Guide", isMint: true },
];

export default function EditorPage() {
  return (
    <div className="page-shell">
      <Navbar variant="editor" />

      <section className="hero-strip editor-hero">
        <div className="container">
          <div className="editor-hero-top">
            <div className="editor-badges">
              <span className="badge-module">MODULE 01 · DC CIRCUITS</span>
              <span className="badge-rectification">
                <FlagAlertIcon />
                <span>1 Rectification Pending</span>
              </span>
            </div>

            <button type="button" className="copy-md-btn">
              <CopyIcon />
              <span>Copy Markdown</span>
            </button>
          </div>

          <h1 className="editor-title">Thevenin &amp; Norton Equivalent Circuits</h1>

          <div className="meta-grid-card">
            {METADATA_COLUMNS.map((col) => (
              <div key={col.label} className="meta-col">
                <span className="meta-label">{col.label}</span>
                <span className={`meta-value${col.isMint ? " is-mint" : ""}`}>{col.value}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <main className="workspace-body">
        <div className="container">
          <div className="editor-panels-grid">
            <PreservedSource />
            <MarkdownEditor />
          </div>
        </div>
      </main>
    </div>
  );
}
