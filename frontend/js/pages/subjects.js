(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var UI = global.BatchNotes.UI;
    var Data = global.BatchNotes.Data;

    var user = await UI.renderAppShell({
      activeKey: 'subjects',
      title: 'Subjects & Modules'
    });
    if (!user) return;

    var subjects = await Data.getSubjects();
    if (!subjects.length) {
      var detail = document.getElementById('subj-detail-card');
      if (detail) {
        detail.innerHTML =
          '<div class="empty-state"><h3>Subjects unavailable</h3>' +
          '<p>Could not load subjects from the BatchNotes API. Check that the Java backend is running and reachable.</p></div>';
      }
      return;
    }

    var params = new URLSearchParams(global.location.search);
    var activeSubjectId = params.get('subject');
    var matchedSub = await Data.getSubjectById(activeSubjectId);
    if (!matchedSub) {
      activeSubjectId = subjects[0].id;
    }

    var selectorGrid = document.getElementById('subj-selector-grid');
    var detailCard = document.getElementById('subj-detail-card');
    var notesHeading = document.getElementById('subj-notes-heading');
    var notesList = document.getElementById('subj-notes-list');
    var contributeBtn = document.getElementById('subj-contribute-btn');
    var libraryLink = document.getElementById('subj-library-link');

    async function render() {
      var results = await Promise.all([
        Data.getStats(),
        Data.getSubjectById(activeSubjectId),
        Data.getContributions({ subjectId: activeSubjectId })
      ]);
      var stats = results[0];
      var activeSub = results[1];
      var subjectNotes = results[2];

      contributeBtn.href = 'contribute.html?subject=' + encodeURIComponent(activeSub.id);
      libraryLink.href = 'library.html?subject=' + encodeURIComponent(activeSub.id);
      notesHeading.textContent = activeSub.name + ' — Contributed Notes';

      selectorGrid.innerHTML = subjects
        .map(function (s) {
          var isSelected = s.id === activeSub.id;
          var cnt = (stats.bySubject && stats.bySubject[s.id]) || 0;
          return (
            '<button type="button" class="subject-card" data-subj-id="' +
            UI.escapeHtml(s.id) +
            '" style="text-align:left; cursor:pointer;' +
            (isSelected ? ' border-color:var(--accent); background:var(--accent-soft);' : '') +
            '">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; width:100%;">' +
            '<span class="subject-code">' + UI.escapeHtml(s.code) + '</span>' +
            '<span class="badge">' + cnt + '</span>' +
            '</div>' +
            '<div style="font-weight:600; font-size:15px; color:var(--text-primary);">' + UI.escapeHtml(s.shortName) + '</div>' +
            '</button>'
          );
        })
        .join('');

      selectorGrid.querySelectorAll('[data-subj-id]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeSubjectId = btn.getAttribute('data-subj-id');
          render();
        });
      });

      var moduleRows = activeSub.modules
        .map(function (m) {
          var modNotes = subjectNotes.filter(function (n) {
            return n.moduleNumber === m.number;
          });
          return (
            '<tr>' +
            '<td><strong>Module ' + m.number + '</strong></td>' +
            '<td>' + UI.escapeHtml(m.title) + '</td>' +
            '<td>' + modNotes.length + ' note' + (modNotes.length === 1 ? '' : 's') + '</td>' +
            '<td><a href="library.html?subject=' + encodeURIComponent(activeSub.id) + '&module=' + m.number + '">Filter Library</a></td>' +
            '</tr>'
          );
        })
        .join('');

      detailCard.innerHTML =
        '<div class="card-header">' +
        '<div>' +
        '<span class="subject-code" style="margin-bottom:6px;">' + UI.escapeHtml(activeSub.code) + '</span>' +
        '<h2 class="card-title" style="font-size:19px;">' + UI.escapeHtml(activeSub.name) + '</h2>' +
        '<p class="card-subtitle">' + UI.escapeHtml(activeSub.description) + '</p>' +
        '</div>' +
        '<span class="badge badge-accent">' + subjectNotes.length + ' total submission' + (subjectNotes.length === 1 ? '' : 's') + '</span>' +
        '</div>' +
        '<div class="table-wrap">' +
        '<table class="data-table">' +
        '<thead><tr><th>Module</th><th>Syllabus Focus</th><th>Contributions</th><th>Action</th></tr></thead>' +
        '<tbody>' + moduleRows + '</tbody>' +
        '</table>' +
        '</div>';

      if (subjectNotes.length === 0) {
        notesList.innerHTML =
          '<div class="empty-state">' +
          '<h3>No notes for ' + UI.escapeHtml(activeSub.shortName) + ' yet</h3>' +
          '<p>Be the first student in CSE 1&ndash;5 to contribute notes for ' + UI.escapeHtml(activeSub.name) + '.</p>' +
          '<a href="contribute.html?subject=' + encodeURIComponent(activeSub.id) + '" class="btn btn-primary btn-sm">Upload ' + UI.escapeHtml(activeSub.shortName) + ' Notes</a>' +
          '</div>';
      } else {
        notesList.innerHTML =
          '<div style="display:flex; flex-direction:column; gap:12px;">' +
          subjectNotes
            .map(function (n) {
              return (
                '<div class="note-item">' +
                '<div class="note-item-head">' +
                '<div>' +
                '<strong>Module ' + n.moduleNumber + ': ' + UI.escapeHtml(n.topic) + '</strong>' +
                '<div class="note-meta-row" style="margin-top:4px;">' +
                '<span>' + UI.escapeHtml(n.contributorSection) + '</span> &middot; ' +
                '<span>' + UI.escapeHtml(n.contributorName) + '</span> &middot; ' +
                '<span>' + UI.escapeHtml(n.fileName) + '</span>' +
                '</div>' +
                '</div>' +
                '<span class="' + UI.statusBadgeClass(n.aiStatus) + '">' + UI.escapeHtml(n.aiStatus) + '</span>' +
                '</div>' +
                '</div>'
              );
            })
            .join('') +
          '</div>';
      }
    }

    await render();
  });
})(window);
