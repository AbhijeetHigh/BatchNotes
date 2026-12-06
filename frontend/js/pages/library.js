(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var UI = global.BatchNotes.UI;
    var Data = global.BatchNotes.Data;

    var user = await UI.renderAppShell({
      activeKey: 'library',
      title: 'Notes Library'
    });
    if (!user) return;

    var searchEl = document.getElementById('lib-search');
    var subjectEl = document.getElementById('lib-subject');
    var sectionEl = document.getElementById('lib-section');
    var statusEl = document.getElementById('lib-status');
    var moduleEl = document.getElementById('lib-module');
    var countEl = document.getElementById('lib-count');
    var resultsEl = document.getElementById('lib-results');

    await UI.populateSubjectOptions(subjectEl, true);
    UI.populateSectionOptions(sectionEl, true);

    async function syncModuleFilterOptions() {
      var prev = moduleEl.value;
      var sub = subjectEl.value ? await Data.getSubjectById(subjectEl.value) : null;
      if (sub && Array.isArray(sub.modules)) {
        moduleEl.innerHTML =
          '<option value="">All Modules / Exp.</option>' +
          sub.modules
            .map(function (m) {
              return (
                '<option value="' + m.number + '">Module ' + m.number + ': ' + UI.escapeHtml(m.title) + '</option>'
              );
            })
            .join('');
      } else {
        var html = '<option value="">All Modules / Exp.</option>';
        for (var i = 1; i <= 12; i++) {
          html += '<option value="' + i + '">Module / Exp ' + i + '</option>';
        }
        moduleEl.innerHTML = html;
      }
      if (prev) moduleEl.value = prev;
    }

    var params = new URLSearchParams(global.location.search);
    if (params.get('subject')) subjectEl.value = params.get('subject');
    await syncModuleFilterOptions();
    if (params.get('section')) sectionEl.value = params.get('section');
    if (params.get('module')) moduleEl.value = params.get('module');

    var latestSeq = 0;
    subjectEl.addEventListener('change', syncModuleFilterOptions);

    async function render() {
      var seq = ++latestSeq;
      var list = await Data.getContributions({
        query: searchEl.value,
        subjectId: subjectEl.value,
        section: sectionEl.value,
        aiStatus: statusEl.value,
        moduleNumber: moduleEl.value
      });
      if (seq !== latestSeq) return;

      countEl.textContent = list.length + ' result' + (list.length === 1 ? '' : 's');

      if (list.length === 0) {
        var hasFilters = !!(searchEl.value || subjectEl.value || sectionEl.value || statusEl.value || moduleEl.value);
        resultsEl.innerHTML =
          '<div class="empty-state">' +
          '<h3>' + (!hasFilters ? 'The Notes Library is empty' : 'No matching notes found') + '</h3>' +
          '<p>' +
          (!hasFilters
            ? 'There are no sample or fabricated notes here. Any interested student from CSE 1–5 can upload PDF notes to populate the library.'
            : 'Try clearing or adjusting your search filters to view other contributions.') +
          '</p>' +
          '<a href="contribute.html" class="btn btn-primary btn-sm">Contribute Notes</a>' +
          '</div>';
        return;
      }

      resultsEl.innerHTML =
        '<div style="display:flex; flex-direction:column; gap:14px;">' +
        list
          .map(function (n) {
            var isOwner = n.contributorId === user.id;
            var aiSummaryHtml = n.aiReview
              ? '<div class="alert alert-info" style="margin-top:4px;">' +
                '<div><strong>AI Analysis:</strong> ' +
                UI.escapeHtml(n.aiReview.summary) +
                '</div></div>'
              : '';

            return (
              '<article class="note-item">' +
              '<div class="note-item-head">' +
              '<div>' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">' +
              '<span class="subject-code">' + UI.escapeHtml(n.subjectCode) + '</span>' +
              '<span class="badge">Module ' + n.moduleNumber + '</span>' +
              '<span class="badge">' + UI.escapeHtml(n.contributorSection) + '</span>' +
              '</div>' +
              '<h3 style="font-size:16.5px;">' + UI.escapeHtml(n.topic) + '</h3>' +
              '<div class="note-meta-row" style="margin-top:4px;">' +
              '<span>' + UI.escapeHtml(n.subjectName) + ' &mdash; ' + UI.escapeHtml(n.moduleTitle) + '</span>' +
              '</div>' +
              '</div>' +
              '<span class="' + UI.statusBadgeClass(n.aiStatus) + '">' + UI.escapeHtml(n.aiStatus) + '</span>' +
              '</div>' +
              (n.description
                ? '<p style="font-size:13.5px; color:var(--text-secondary);">' + UI.escapeHtml(n.description) + '</p>'
                : '') +
              aiSummaryHtml +
              '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding-top:10px; border-top:1px solid var(--border-light); font-size:12.5px; color:var(--text-muted);">' +
              '<div>' +
              'PDF: <strong>' + UI.escapeHtml(n.fileName) + '</strong> (' + UI.formatFileSize(n.fileSizeBytes) + ') &middot; ' +
              'By ' + UI.escapeHtml(n.contributorName) + ' (' + UI.escapeHtml(n.contributorStudentId) + ') &middot; ' +
              UI.formatDate(n.createdAt) +
              '</div>' +
              '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
              (n.hasFileOnDisk
                ? '<button type="button" class="btn btn-secondary btn-sm" data-download-id="' + UI.escapeHtml(n.id) + '" data-download-name="' + UI.escapeHtml(n.fileName) + '">Download PDF</button>'
                : '') +
              '<a href="ai-desk.html?noteId=' + encodeURIComponent(n.id) + '" class="btn btn-secondary btn-sm">Open in AI Study Desk</a>' +
              (isOwner
                ? '<button type="button" class="btn btn-danger btn-sm" data-delete-id="' + UI.escapeHtml(n.id) + '" data-delete-topic="' + UI.escapeHtml(n.topic) + '">Remove</button>'
                : '') +
              '</div>' +
              '</div>' +
              '</article>'
            );
          })
          .join('') +
        '</div>';

      resultsEl.querySelectorAll('[data-download-id]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var id = btn.getAttribute('data-download-id');
          var name = btn.getAttribute('data-download-name');
          var res = await Data.downloadPdf(id, name);
          if (!res.ok) UI.showToast(res.error, 'danger');
        });
      });

      resultsEl.querySelectorAll('[data-delete-id]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var id = btn.getAttribute('data-delete-id');
          var topic = btn.getAttribute('data-delete-topic') || 'this note';
          if (!global.confirm('Remove "' + topic + '" and its PDF from the server?')) return;
          var res = await Data.deleteContribution(id);
          if (res.ok) {
            UI.showToast('Contribution removed from server.');
            render();
          } else {
            UI.showToast(res.error || 'Could not remove note.', 'danger');
          }
        });
      });
    }

    var searchTimer = null;
    searchEl.addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(render, 250);
    });
    [subjectEl, sectionEl, statusEl, moduleEl].forEach(function (el) {
      el.addEventListener('change', render);
    });

    document.getElementById('lib-reset-btn').addEventListener('click', async function () {
      searchEl.value = '';
      subjectEl.value = '';
      sectionEl.value = '';
      statusEl.value = '';
      moduleEl.value = '';
      await syncModuleFilterOptions();
      render();
    });

    render();
  });
})(window);
