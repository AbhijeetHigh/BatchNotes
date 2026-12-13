import Navbar from "./Navbar";
import FilterSidebar from "./FilterSidebar";
import NoteCard from "./NoteCard";

function SearchIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7.2" cy="7.2" r="4.8" stroke="currentColor" strokeWidth="1.4" />
      <path d="M11 11L13.8 13.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

const QUICK_QUERIES = ["Thevenin", "26-BS-M101", "Diffraction", "CSE 4"];

const ARCHIVE_NOTES = [
  {
    id: "ee101-thevenin",
    course: "26-ES-EE101",
    module: "Module 1 · DC Circuits",
    title: "Thevenin & Norton Equivalent Circuits",
    description:
      "Worked loop analysis derivations with terminology rectification on independent current source deactivation in step 2.",
    status: "Correction Suggested",
    fileMeta: "thevenin_norton_lecture_notes.pdf · 2.4 MB · 4 pages",
    contributor: "A. Chatterjee · CSE 4",
    date: "Dec 10, 2026",
  },
  {
    id: "m101-eigen",
    course: "26-BS-M101",
    module: "Module 4 · Matrices & Linear Algebra",
    title: "Eigenvalues, Eigenvectors & Cayley-Hamilton Theorem",
    description:
      "Complete characteristic equation proofs and inverse computation examples aligned with B.S. Grewal and MAKAUT M101.",
    status: "Verified",
    fileMeta: "cayley_hamilton_linear_algebra.pdf · 3.1 MB · 8 pages",
    contributor: "S. Banerjee · CSE 2",
    date: "Dec 09, 2026",
  },
  {
    id: "ph101-diffraction",
    course: "26-BS-PH101",
    module: "Module 2 · Wave Optics",
    title: "Fraunhofer Diffraction at Single Slit & Grating",
    description:
      "Intensity distribution derivations, resolving power equations, and ray diagrams preserved from classroom board notes.",
    status: "Verified",
    fileMeta: "fraunhofer_diffraction_optics.pdf · 2.8 MB · 6 pages",
    contributor: "R. Sen · ECE",
    date: "Dec 08, 2026",
  },
  {
    id: "ee101-mosfet",
    course: "26-ES-EE101",
    module: "Module 5 · Semiconductor Fundamentals",
    title: "MOSFET Biasing & Small-Signal Analysis",
    description:
      "Voltage-divider biasing Q-point calculations and hybrid-pi transconductance model derivations for common-source stages.",
    status: "Verified",
    fileMeta: "mosfet_biasing_small_signal.pdf · 1.9 MB · 6 pages",
    contributor: "D. Roy · CSE 4",
    date: "Dec 07, 2026",
  },
  {
    id: "ch101-nernst",
    course: "26-BS-CH101",
    module: "Module 3 · Electrochemistry & Corrosion",
    title: "Nernst Equation & Galvanic Cell Potentials",
    description:
      "Standard electrode potential tables, concentration cells, and numerical problems on EMF calculation.",
    status: "Needs Review",
    fileMeta: "nernst_electrochemistry_notes.pdf · 2.2 MB · 5 pages",
    contributor: "P. Ghosh · IT 1",
    date: "Dec 06, 2026",
  },
  {
    id: "m101-jacobian",
    course: "26-BS-M101",
    module: "Module 2 · Calculus of Several Variables",
    title: "Partial Derivatives, Euler Theorem & Jacobians",
    description:
      "Worked homogeneous function proofs, Taylor expansion in two variables, and Lagrange multipliers.",
    status: "Verified",
    fileMeta: "jacobians_euler_calculus.pdf · 3.6 MB · 9 pages",
    contributor: "T. Mukherjee · CSE 1",
    date: "Dec 05, 2026",
  },
];

export default function ArchivePage() {
  return (
    <div className="page-shell">
      <Navbar variant="archive" />

      <section className="hero-strip archive-hero">
        <div className="container">
          <p className="hero-kicker">MAKAUT FIRST-YEAR ARCHIVE · 2026–27</p>

          <div className="archive-heading-row">
            <h1 className="archive-title">Search verified lecture notes and preserved PDFs.</h1>
            <span className="archive-count">Showing 6 of 6 archived notes</span>
          </div>

          <div className="search-input-wrap">
            <span className="search-icon">
              <SearchIcon />
            </span>
            <input
              type="text"
              readOnly
              className="search-input"
              placeholder="Search theorems, MAKAUT course codes (e.g. 26-ES-EE101), or PDF filenames..."
              aria-label="Search archive"
            />
          </div>

          <div className="quick-queries-row">
            <span className="quick-queries-label">Quick queries:</span>
            {QUICK_QUERIES.map((query) => (
              <button key={query} type="button" className="quick-query-pill">
                {query}
              </button>
            ))}
          </div>
        </div>
      </section>

      <main className="workspace-body">
        <div className="container">
          <div className="archive-layout">
            <FilterSidebar />

            <section className="notes-list" aria-label="Archived lecture notes">
              {ARCHIVE_NOTES.map((note) => (
                <NoteCard key={note.id} note={note} />
              ))}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
