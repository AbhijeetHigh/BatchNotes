export default function NoteCard({ note }) {
  const statusClass =
    note.status === "Correction Suggested"
      ? "is-correction"
      : note.status === "Verified"
        ? "is-verified"
        : "is-review";

  return (
    <article className="note-card">
      <div className="note-card-top">
        <div className="note-course-group">
          <span className="note-course-badge">{note.course}</span>
          <span className="note-module-text">{note.module}</span>
        </div>

        <span className={`note-status-badge ${statusClass}`}>{note.status}</span>
      </div>

      <h2 className="note-card-title">{note.title}</h2>
      <p className="note-card-desc">{note.description}</p>

      <div className="note-card-footer">
        <div className="note-meta-line">
          <span className="note-meta-file">{note.fileMeta}</span>
          <span>·</span>
          <span>{note.contributor}</span>
          <span>·</span>
          <span>{note.date}</span>
        </div>

        <button type="button" className="note-open-action">
          Open in Editor →
        </button>
      </div>
    </article>
  );
}
