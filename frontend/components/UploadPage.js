import Navbar from "./Navbar";
import UploadFileCard from "./UploadFileCard";
import CurriculumForm from "./CurriculumForm";

export default function UploadPage() {
  return (
    <div className="page-shell">
      <Navbar variant="upload" />

      <section className="hero-strip upload-hero">
        <div className="container">
          <p className="hero-kicker">STAGE 01–03 · PRESERVED SOURCE INGEST</p>

          <div className="upload-hero-row">
            <div>
              <h1 className="upload-title">
                Contribute a lecture PDF
                <br />
                to your course module.
              </h1>
              <p className="upload-desc">
                Files up to 25 MB are validated via magic-header bytes, stored unmodified on disk,
                and parsed non-blockingly with PyMuPDF.
              </p>
            </div>

            <span className="upload-limit-pill">Max size: 25 MB · .pdf only</span>
          </div>
        </div>
      </section>

      <main className="workspace-body">
        <div className="container">
          <div className="upload-grid">
            <UploadFileCard />
            <CurriculumForm />
          </div>
        </div>
      </main>
    </div>
  );
}
