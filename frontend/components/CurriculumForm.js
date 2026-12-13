const CATEGORIES = ["Theory", "Practical / Lab", "Mandatory", "Sessional"];
const STREAMS = ["CSE", "CSE+AIML", "IT", "ECE", "EE", "ME", "CE"];

function ChevronDownIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4.2 6.2L8 10L11.8 6.2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function CurriculumForm() {
  return (
    <section className="upload-card" aria-label="Tag to MAKAUT 2026 Curriculum">
      <div className="upload-card-header">
        <h2 className="upload-card-title">2. Tag to MAKAUT 2026 Curriculum</h2>
        <span className="semester-label">SEMESTER 1</span>
      </div>

      <div className="form-section">
        <span className="form-label">Course Category</span>
        <div className="category-pills">
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              className={`category-pill${category === "Theory" ? " is-active" : ""}`}
            >
              {category}
            </button>
          ))}
        </div>
      </div>

      <div className="form-two-col">
        <div>
          <span className="form-label">Course</span>
          <div className="select-box">
            <span className="select-value">26-ES-EE101: Basic Electrical &amp; Electronics...</span>
            <span className="select-chevron">
              <ChevronDownIcon />
            </span>
          </div>
        </div>

        <div>
          <span className="form-label">Module / Experiment</span>
          <div className="select-box">
            <span className="select-value">04 : Semiconductor Diodes &amp; MOSFETs</span>
            <span className="select-chevron">
              <ChevronDownIcon />
            </span>
          </div>
        </div>
      </div>

      <div className="form-section">
        <span className="form-label">Engineering Stream</span>
        <div className="upload-stream-pills">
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

      <div className="form-two-col">
        <div>
          <span className="form-label">Section</span>
          <div className="select-box">
            <span className="select-value">Section 4</span>
            <span className="select-chevron">
              <ChevronDownIcon />
            </span>
          </div>
        </div>

        <div>
          <label className="form-label" htmlFor="student-attribution-id">
            Student ID (Attribution)
          </label>
          <input
            id="student-attribution-id"
            type="text"
            readOnly
            value="26CSE0418"
            className="student-id-input"
          />
        </div>
      </div>
    </section>
  );
}
