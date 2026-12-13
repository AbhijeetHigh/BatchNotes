const FORMAT_CONTROLS = ["H2", "B", "ƒx", "Cite"];

const MARKDOWN_CONTENT = `# 26-ES-EE101 · Module 1: Thevenin & Norton Theorems

## 1. Thevenin's Theorem Statement

Any linear, bilateral two-terminal DC network can be replaced by an equivalent circuit consisting of an independent voltage source V_TH in series with a resistor R_TH.

## 2. Step-by-Step Procedure

1. Disconnect the load resistor R_L from terminals A and B.
2. Deactivate all independent sources:
   - Replace independent voltage sources with a short circuit.
   - Replace independent current sources with an open circuit.
3. Compute R_TH looking into terminals A–B.`;

export default function MarkdownEditor() {
  return (
    <section className="workspace-panel" aria-label="Markdown Editor">
      <div className="panel-header">
        <div className="editor-mode-tabs">
          <button type="button" className="mode-tab is-active">
            Edit
          </button>
          <button type="button" className="mode-tab">
            Preview
          </button>
        </div>

        <div className="editor-format-tools">
          {FORMAT_CONTROLS.map((tool) => (
            <button key={tool} type="button" className="format-btn">
              {tool}
            </button>
          ))}
        </div>
      </div>

      <div className="markdown-surface-wrap">
        <pre className="markdown-surface">{MARKDOWN_CONTENT}</pre>
      </div>
    </section>
  );
}
