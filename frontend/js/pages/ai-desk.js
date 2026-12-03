(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var UI = global.BatchNotes.UI;
    var Data = global.BatchNotes.Data;

    var user = await UI.renderAppShell({
      activeKey: 'ai-desk',
      title: 'AI Study Desk'
    });
    if (!user) return;

    var emptyWrap = document.getElementById('ai-empty-wrap');
    var inspector = document.getElementById('ai-inspector');
    var noteSelect = document.getElementById('ai-note-select');
    var noteDetail = document.getElementById('ai-note-detail');
    var synthesisMap = document.getElementById('ai-synthesis-map');

    var params = new URLSearchParams(global.location.search);
    var requestedId = params.get('noteId') || '';

    function downloadMarkdown(filename, content) {
      var blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    async function renderInspector() {
      var notes = await Data.getContributions();
      if (notes.length === 0) {
        emptyWrap.classList.remove('hidden');
        inspector.classList.add('hidden');
        emptyWrap.innerHTML =
          '<div class="empty-state">' +
          '<h3>No contributions to inspect yet</h3>' +
          '<p>Upload a PDF note first so the Java backend can extract text, verify accuracy, and preserve the original PDF alongside rectified notes.</p>' +
          '<a href="contribute.html" class="btn btn-primary btn-sm">Contribute Notes</a>' +
          '</div>';
        return;
      }

      emptyWrap.classList.add('hidden');
      inspector.classList.remove('hidden');

      noteSelect.innerHTML = notes
        .map(function (n) {
          return (
            '<option value="' +
            UI.escapeHtml(n.id) +
            '">' +
            UI.escapeHtml(n.subjectCode + ' · M' + n.moduleNumber + ' · ' + n.topic + ' (' + n.contributorSection + ')') +
            '</option>'
          );
        })
        .join('');

      if (requestedId) {
        for (var i = 0; i < notes.length; i++) {
          if (notes[i].id === requestedId) {
            noteSelect.value = requestedId;
            break;
          }
        }
        requestedId = '';
      }

      await renderSelectedNote();
    }

    async function renderSelectedNote() {
      var note = await Data.getContributionById(noteSelect.value);
      if (!note) {
        noteDetail.innerHTML = '';
        return;
      }

      var reviewHtml = '';
      if (!note.aiReview) {
        reviewHtml =
          '<div class="alert alert-info" style="justify-content:space-between; align-items:center; flex-wrap:wrap;">' +
          '<div><strong>Status: Pending AI Analysis.</strong> Run backend AI verification or preview any outcome.</div>' +
          '<button type="button" id="ai-run-auto-btn" class="btn btn-primary btn-sm">Run Backend AI Analysis</button>' +
          '</div>';
      } else {
        var refsHtml = (note.aiReview.references || [])
          .map(function (r) {
            return '<li>' + UI.escapeHtml(r) + '</li>';
          })
          .join('');

        reviewHtml =
          '<div class="grid-2" style="margin-top:12px;">' +
          '<div class="card" style="background:var(--bg-page);">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">' +
          '<strong>Original Submission (Preserved)</strong>' +
          '<span class="badge">Unmodified Source</span>' +
          '</div>' +
          '<p style="font-size:13px; color:var(--text-secondary); margin-bottom:8px;">' +
          'File: <strong>' + UI.escapeHtml(note.fileName) + '</strong> (' + UI.formatFileSize(note.fileSizeBytes) + ')' +
          '</p>' +
          '<p style="font-size:13px; color:var(--text-secondary);">' +
          UI.escapeHtml(note.aiReview.sourcePreview) +
          '</p>' +
          (note.hasFileOnDisk
            ? '<div style="margin-top:10px;"><button type="button" id="ai-dl-pdf" class="btn btn-secondary btn-sm">Download Original PDF</button></div>'
            : '') +
          '</div>' +
          '<div class="card">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">' +
          '<strong>AI Verification &amp; Rectified Output</strong>' +
          '<span class="' + UI.statusBadgeClass(note.aiStatus) + '">' + UI.escapeHtml(note.aiStatus) + '</span>' +
          '</div>' +
          '<p style="font-size:13px; color:var(--text-primary); margin-bottom:8px;">' +
          UI.escapeHtml(note.aiReview.summary) +
          '</p>' +
          '<p style="font-size:13px; color:var(--text-secondary); margin-bottom:10px;">' +
          '<strong>Rectification / Action:</strong> ' + UI.escapeHtml(note.aiReview.rectificationNote) +
          '</p>' +
          '<div style="font-size:12px; color:var(--text-muted);">' +
          '<strong>References (' + UI.escapeHtml(note.aiReview.mode || 'backend') + '):</strong>' +
          '<ul style="margin:4px 0 0 18px; padding:0;">' + refsHtml + '</ul>' +
          '</div>' +
          '<div style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" id="ai-run-auto-btn" class="btn btn-secondary btn-sm">Re-run Backend Analysis</button>' +
          '<button type="button" id="ai-dl-md" class="btn btn-primary btn-sm">Download AI Note (.md)</button>' +
          '</div>' +
          '</div>' +
          '</div>';
      }

      noteDetail.innerHTML =
        '<div class="note-item">' +
        '<div class="note-item-head">' +
        '<div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:6px;">' +
        '<span class="subject-code">' + UI.escapeHtml(note.subjectCode) + '</span>' +
        '<span class="badge">Module ' + note.moduleNumber + ': ' + UI.escapeHtml(note.moduleTitle) + '</span>' +
        '<span class="badge">' + UI.escapeHtml(note.contributorSection) + '</span>' +
        '</div>' +
        '<h3 style="font-size:17px;">' + UI.escapeHtml(note.topic) + '</h3>' +
        '<div class="note-meta-row" style="margin-top:4px;">' +
        '<span>Uploaded by ' + UI.escapeHtml(note.contributorName) + ' (' + UI.escapeHtml(note.contributorStudentId) + ')</span> &middot; ' +
        '<span>' + UI.formatDate(note.createdAt) + '</span>' +
        '</div>' +
        '</div>' +
        '<span class="' + UI.statusBadgeClass(note.aiStatus) + '">' + UI.escapeHtml(note.aiStatus) + '</span>' +
        '</div>' +
        reviewHtml +
        '</div>';

      var autoBtn = document.getElementById('ai-run-auto-btn');
      if (autoBtn) {
        autoBtn.addEventListener('click', async function () {
          autoBtn.disabled = true;
          autoBtn.textContent = 'Analyzing...';
          var res = await Data.analyzeNote(note.id, '');
          if (res.ok) {
            UI.showToast('Backend AI analysis completed.', 'success');
            await renderSelectedNote();
            await renderSynthesisMap();
          } else {
            UI.showToast(res.error || 'Analysis failed.', 'danger');
          }
        });
      }

      var dlBtn = document.getElementById('ai-dl-pdf');
      if (dlBtn) {
        dlBtn.addEventListener('click', function () {
          Data.downloadPdf(note.id, note.fileName);
        });
      }

      var dlMdBtn = document.getElementById('ai-dl-md');
      if (dlMdBtn && note.aiReview) {
        dlMdBtn.addEventListener('click', function () {
          var safeSlug = String(note.topic || 'note').toLowerCase().replace(/[^a-z0-9]+/g, '-');
          var md =
            '# ' + note.topic + '\n\n' +
            '- **Subject:** ' + note.subjectName + ' (' + note.subjectCode + ')\n' +
            '- **Module:** ' + note.moduleNumber + ' — ' + note.moduleTitle + '\n' +
            '- **Contributor:** ' + note.contributorName + ' (' + note.contributorSection + ')\n' +
            '- **AI Status:** ' + note.aiStatus + '\n\n' +
            '## Summary\n' + (note.aiReview.summary || '') + '\n\n' +
            '## Rectification / Notes\n' + (note.aiReview.rectificationNote || '') + '\n\n' +
            (note.aiReview.synthesizedTopicNote ? '## Study Note\n' + note.aiReview.synthesizedTopicNote + '\n\n' : '') +
            '## References\n' + (note.aiReview.references || []).map(function (r) { return '- ' + r; }).join('\n') + '\n';
          downloadMarkdown(safeSlug + '-ai-verified.md', md);
        });
      }
    }

    async function renderSynthesisMap() {
      var results = await Promise.all([Data.getContributions(), Data.getSubjects()]);
      var notes = results[0];
      var subjects = results[1];
      var rows = '';

      subjects.forEach(function (sub) {
        sub.modules.forEach(function (mod) {
          var matches = notes.filter(function (n) {
            return n.subjectId === sub.id && n.moduleNumber === mod.number;
          });
          var sectionsSet = [];
          matches.forEach(function (m) {
            if (sectionsSet.indexOf(m.contributorSection) === -1) {
              sectionsSet.push(m.contributorSection);
            }
          });
          rows +=
            '<tr>' +
            '<td><span class="subject-code">' + UI.escapeHtml(sub.code) + '</span> ' + UI.escapeHtml(sub.shortName) + '</td>' +
            '<td>Module ' + mod.number + ': ' + UI.escapeHtml(mod.title) + '</td>' +
            '<td>' + matches.length + '</td>' +
            '<td>' + (sectionsSet.length ? UI.escapeHtml(sectionsSet.join(', ')) : '<span style="color:var(--text-muted);">None yet</span>') + '</td>' +
            '<td><button type="button" class="btn btn-secondary btn-sm" data-synth-sub="' + UI.escapeHtml(sub.id) + '" data-synth-mod="' + mod.number + '">Synthesize</button></td>' +
            '</tr>';
        });
      });

      synthesisMap.innerHTML =
        '<div class="table-wrap">' +
        '<table class="data-table">' +
        '<thead><tr><th>Subject</th><th>Module</th><th>Submissions</th><th>Sections Contributing</th><th>Action</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
        '</table>' +
        '</div>' +
        '<div id="ai-synth-output" class="hidden" style="margin-top:16px;"></div>';

      synthesisMap.querySelectorAll('[data-synth-sub]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var subId = btn.getAttribute('data-synth-sub');
          var modNum = btn.getAttribute('data-synth-mod');
          btn.disabled = true;
          var res = await Data.synthesizeModule(subId, modNum);
          btn.disabled = false;
          var outBox = document.getElementById('ai-synth-output');
          if (res.ok) {
            outBox.classList.remove('hidden');
            outBox.innerHTML =
              '<div class="card" style="background:var(--bg-page);">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">' +
              '<strong>Module Synthesis (' + UI.escapeHtml(res.subjectName) + ' &middot; Module ' + res.moduleNumber + ')</strong>' +
              '<div style="display:flex; gap:8px; align-items:center;">' +
              '<span class="badge badge-info">' + UI.escapeHtml(res.mode) + '</span>' +
              '<button type="button" id="ai-dl-synth-md" class="btn btn-primary btn-sm">Download Guide (.md)</button>' +
              '</div>' +
              '</div>' +
              '<pre class="code-block" style="white-space:pre-wrap;">' + UI.escapeHtml(res.synthesizedMarkdown) + '</pre>' +
              '</div>';
            var synthDlBtn = document.getElementById('ai-dl-synth-md');
            if (synthDlBtn) {
              synthDlBtn.addEventListener('click', function () {
                downloadMarkdown(
                  String(res.subjectId) + '-module-' + res.moduleNumber + '-guide.md',
                  res.synthesizedMarkdown || ''
                );
              });
            }
          }
        });
      });
    }

    noteSelect.addEventListener('change', renderSelectedNote);

    document.querySelectorAll('[data-sim-outcome]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var outcome = btn.getAttribute('data-sim-outcome');
        var res = await Data.analyzeNote(noteSelect.value, outcome);
        if (res.ok) {
          UI.showToast('Updated AI outcome to "' + outcome + '".', 'success');
          await renderSelectedNote();
          await renderSynthesisMap();
        } else {
          UI.showToast(res.error || 'Failed to analyze note.', 'danger');
        }
      });
    });

    await renderInspector();
    await renderSynthesisMap();
  });
})(window);
