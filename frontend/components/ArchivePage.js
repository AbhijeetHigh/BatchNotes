"use client";

import { useMemo, useState } from "react";
import Navbar from "./Navbar";
import FilterSidebar from "./FilterSidebar";
import NoteCard from "./NoteCard";

const QUICK_QUERIES = ["Thevenin", "26-BS-M101", "Diffraction", "CSE 4"];
const ARCHIVE_NOTES = [
  { id:"ee101-thevenin", course:"26-ES-EE101", module:"Module 1 · DC Circuits", title:"Thevenin & Norton Equivalent Circuits", description:"Worked loop analysis derivations and terminology rectification.", status:"Correction Suggested", fileMeta:"thevenin_norton_lecture_notes.pdf · 2.4 MB · 4 pages", contributor:"A. Chatterjee · CSE 4", date:"Dec 10, 2026" },
  { id:"m101-eigen", course:"26-BS-M101", module:"Module 4 · Matrices & Linear Algebra", title:"Eigenvalues, Eigenvectors & Cayley-Hamilton Theorem", description:"Characteristic equation proofs and inverse computation examples.", status:"Verified", fileMeta:"cayley_hamilton_linear_algebra.pdf · 3.1 MB · 8 pages", contributor:"S. Banerjee · CSE 2", date:"Dec 09, 2026" },
  { id:"ph101-diffraction", course:"26-BS-PH101", module:"Module 2 · Wave Optics", title:"Fraunhofer Diffraction at Single Slit & Grating", description:"Intensity distribution derivations and resolving power equations.", status:"Verified", fileMeta:"fraunhofer_diffraction_optics.pdf · 2.8 MB · 6 pages", contributor:"R. Sen · ECE", date:"Dec 08, 2026" },
  { id:"ee101-mosfet", course:"26-ES-EE101", module:"Module 5 · Semiconductor Fundamentals", title:"MOSFET Biasing & Small-Signal Analysis", description:"Voltage-divider biasing and small-signal model derivations.", status:"Verified", fileMeta:"mosfet_biasing_small_signal.pdf · 1.9 MB · 6 pages", contributor:"D. Roy · CSE 4", date:"Dec 07, 2026" },
  { id:"ch101-nernst", course:"26-BS-CH101", module:"Module 3 · Electrochemistry & Corrosion", title:"Nernst Equation & Galvanic Cell Potentials", description:"Electrode potentials, concentration cells, and EMF numericals.", status:"Needs Review", fileMeta:"nernst_electrochemistry_notes.pdf · 2.2 MB · 5 pages", contributor:"P. Ghosh · IT 1", date:"Dec 06, 2026" },
  { id:"m101-jacobian", course:"26-BS-M101", module:"Module 2 · Calculus of Several Variables", title:"Partial Derivatives, Euler Theorem & Jacobians", description:"Homogeneous function proofs, Taylor expansion, and Lagrange multipliers.", status:"Verified", fileMeta:"jacobians_euler_calculus.pdf · 3.6 MB · 9 pages", contributor:"T. Mukherjee · CSE 1", date:"Dec 05, 2026" },
];

export default function ArchivePage() {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? ARCHIVE_NOTES.filter((n) => [n.course,n.module,n.title,n.description,n.status,n.fileMeta,n.contributor].join(" ").toLowerCase().includes(q)) : ARCHIVE_NOTES;
  }, [query]);
  return <div className="page-shell">
    <Navbar variant="archive"/>
    <section className="hero-strip archive-hero"><div className="container">
      <p className="hero-kicker">MAKAUT FIRST-YEAR ARCHIVE · 2026–27</p>
      <div className="archive-heading-row"><h1 className="archive-title">Search verified lecture notes and preserved PDFs.</h1><span className="archive-count">Showing {filtered.length} of {ARCHIVE_NOTES.length} sample entries</span></div>
      <div className="search-input-wrap"><span className="search-icon" aria-hidden="true">⌕</span><input type="search" value={query} onChange={(e)=>setQuery(e.target.value)} className="search-input" placeholder="Search topics, course codes, streams, or PDF filenames..." aria-label="Search archive"/></div>
      <div className="quick-queries-row"><span className="quick-queries-label">Quick queries:</span>{QUICK_QUERIES.map((q)=><button key={q} type="button" onClick={()=>setQuery(q)} className="quick-query-pill">{q}</button>)}{query && <button type="button" className="quick-query-pill" onClick={()=>setQuery("")}>Clear</button>}</div>
    </div></section>
    <main className="workspace-body"><div className="container"><div className="archive-layout"><FilterSidebar/><section className="notes-list" aria-label="Archived lecture notes">{filtered.length ? filtered.map((note)=><NoteCard key={note.id} note={note}/>) : <p role="status">No sample entries match “{query}”. Try another keyword.</p>}</section></div></div></main>
  </div>;
}
