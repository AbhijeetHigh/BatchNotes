import ArchitectureCard from "./ArchitectureCard";

const STREAMS = [
  "CSE",
  "CSE+AIML",
  "IT",
  "ECE",
  "CE",
  "ME",
  "EE",
  "CSE+IoT",
  "CSE+DS",
  "CSE+CSBS",
];

export default function LandingPage() {
  return (
    <main className="landing-root">
      <div className="container landing-container">
        <div className="landing-grid">
          <section className="landing-left">
            <h1 className="landing-title">
              Shared engineering
              <br />
              notes, verified together.
            </h1>

            <p className="landing-desc">
              Share and synthesize lecture PDFs across all 10 MAKAUT first-year engineering streams
              while keeping every original source intact.
            </p>

            <div className="landing-actions">
              <button type="button" className="landing-btn-primary">
                Sign In or Register
              </button>
              <button type="button" className="landing-btn-secondary">
                Browse Courses
              </button>
            </div>

            <div className="stream-section">
              <div className="stream-header-row">
                <span className="stream-label">Explore your stream in workspace</span>
                <span className="stream-active-meta">
                  Active: <span className="stream-active-code">CSE</span> • 5 sections
                </span>
              </div>

              <div className="stream-pills">
                {STREAMS.map((stream) => (
                  <button
                    key={stream}
                    type="button"
                    className={`stream-pill${stream === "CSE" ? " is-active" : ""}`}
                  >
                    {stream}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <ArchitectureCard />
        </div>
      </div>
    </main>
  );
}
