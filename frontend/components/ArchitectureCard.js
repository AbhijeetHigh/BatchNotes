export default function ArchitectureCard() {
  return (
    <aside className="arch-card" aria-label="BatchNotes 3-Layer Stack">
      <div className="arch-card-header">
        <span className="arch-card-title">BATCHNOTES / 3-LAYER STACK</span>
        <span className="arch-card-stream">STREAM: CSE</span>
      </div>

      <div className="arch-diagram-wrap">
        <svg
          className="arch-svg"
          viewBox="0 0 340 236"
          fill="none"
          role="img"
          aria-label="Three-layer BatchNotes stack: Preserved PDF Archive, PyMuPDF-Token Matrix, and Synthesized Study Guide"
        >
          <ellipse
            cx="170"
            cy="132"
            rx="142"
            ry="58"
            stroke="#263B3D"
            strokeWidth="1"
            strokeDasharray="2 5"
          />

          <line
            x1="170"
            y1="76"
            x2="170"
            y2="176"
            stroke="#2B4244"
            strokeWidth="1"
            strokeDasharray="3 4"
          />

          <polygon
            points="170,136 282,176 170,216 58,176"
            fill="rgba(201, 120, 93, 0.08)"
            stroke="#C9785D"
            strokeWidth="1.2"
          />
          <text
            x="170"
            y="179"
            textAnchor="middle"
            fill="#D9A28E"
            fontSize="9.5"
            fontFamily="var(--font-mono), monospace"
            letterSpacing="0.06em"
          >
            01 · PRESERVED PDF ARCHIVE
          </text>

          <polygon
            points="170,86 282,126 170,166 58,126"
            fill="rgba(87, 199, 178, 0.08)"
            stroke="#57C7B2"
            strokeWidth="1.2"
          />
          <text
            x="170"
            y="129"
            textAnchor="middle"
            fill="#9ADFD2"
            fontSize="9.5"
            fontFamily="var(--font-mono), monospace"
            letterSpacing="0.06em"
          >
            02 · PYMUPDF-TOKEN MATRIX
          </text>

          <polygon
            points="170,34 282,74 170,114 58,74"
            fill="rgba(91, 138, 240, 0.14)"
            stroke="#5B8AF0"
            strokeWidth="1.2"
          />
          <text
            x="170"
            y="60"
            textAnchor="middle"
            fill="#C8DAF8"
            fontSize="9.5"
            fontFamily="var(--font-mono), monospace"
            letterSpacing="0.06em"
          >
            03 · SYNTHESIZED STUDY GUIDE
          </text>
          <circle cx="170" cy="78" r="8" fill="rgba(79, 134, 247, 0.26)" />
          <circle cx="170" cy="78" r="3.8" fill="#5A90FA" />
        </svg>
      </div>

      <div className="arch-card-footer">
        <span className="arch-footer-stats">5 sections · 42 verified PDFs</span>
        <span className="arch-footer-link">Inspect layers</span>
      </div>
    </aside>
  );
}
