(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var UI = global.BatchNotes.UI;
    var Data = global.BatchNotes.Data;

    var user = await UI.renderAppShell({
      activeKey: 'dashboard',
      title: 'Overview Dashboard'
    });
    if (!user) return;

    document.getElementById('dash-greeting').textContent = 'Welcome, ' + user.fullName;
    document.getElementById('dash-subtitle').textContent =
      'Section ' + user.section + ' · Student ID ' + user.studentId + ' · Collaborative Notes Platform';

    var results = await Promise.all([
      Data.getStats(),
      Data.getSubjects(),
      Data.getContributions()
    ]);

    var stats = results[0];
    var subjects = results[1];
    var notes = results[2].slice(0, 4);

    var statsContainer = document.getElementById('dash-stats');
    statsContainer.innerHTML =
      '<div class="stat-card">' +
      '<div class="stat-label">Total Notes</div>' +
      '<div class="stat-value">' + stats.totalNotes + '</div>' +
      '<div class="stat-meta">Stored on Java backend</div>' +
      '</div>' +
      '<div class="stat-card">' +
      '<div class="stat-label">Your Uploads</div>' +
      '<div class="stat-value">' + stats.myContributions + '</div>' +
      '<div class="stat-meta">Contributed as ' + UI.escapeHtml(user.section) + '</div>' +
      '</div>' +
      '<div class="stat-card">' +
      '<div class="stat-label">AI Verified</div>' +
      '<div class="stat-value">' + stats.verifiedCount + '</div>' +
      '<div class="stat-meta">' + stats.correctionCount + ' correction(s) suggested</div>' +
      '</div>' +
      '<div class="stat-card">' +
      '<div class="stat-label">Subjects &amp; Sections</div>' +
      '<div class="stat-value">' + stats.subjectCount + ' / ' + stats.sectionCount + '</div>' +
      '<div class="stat-meta">CSE 1 through CSE 5</div>' +
      '</div>';

    var theorySubjects = subjects.filter(function (s) {
      return !s.category || s.category === 'Theory';
    });
    var subjectsHtml = '';
    theorySubjects.forEach(function (sub) {
      var count = (stats.bySubject && stats.bySubject[sub.id]) || 0;
      subjectsHtml +=
        '<div class="subject-card">' +
        '<div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">' +
        '<span class="subject-code">' + UI.escapeHtml(sub.code) + '</span>' +
        '<span class="badge">' + count + ' note' + (count === 1 ? '' : 's') + '</span>' +
        '</div>' +
        '<h3 style="font-size:15.5px; margin-bottom:4px;">' + UI.escapeHtml(sub.name) + '</h3>' +
        '<p style="font-size:13px; color:var(--text-secondary);">' + UI.escapeHtml(sub.description) + '</p>' +
        '</div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; border-top:1px solid var(--border-light);">' +
        '<span style="font-size:12px; color:var(--text-muted);">' + sub.modules.length + ' syllabus modules</span>' +
        '<a href="subjects.html?subject=' + encodeURIComponent(sub.id) + '" class="btn btn-secondary btn-sm">Open Subject</a>' +
        '</div>' +
        '</div>';
    });
    document.getElementById('dash-subjects').innerHTML = subjectsHtml;

    var recentEl = document.getElementById('dash-recent-notes');
    if (notes.length === 0) {
      recentEl.innerHTML =
        '<div class="empty-state">' +
        '<h3>No notes uploaded yet</h3>' +
        '<p>BatchNotes starts clean with zero demo submissions. Upload your first PDF contribution to save it on the Java backend.</p>' +
        '<a href="contribute.html" class="btn btn-primary btn-sm">Contribute First Note</a>' +
        '</div>';
    } else {
      recentEl.innerHTML = notes
        .map(function (n) {
          return (
            '<div class="note-item" style="margin-bottom:10px;">' +
            '<div class="note-item-head">' +
            '<div>' +
            '<strong>' + UI.escapeHtml(n.topic) + '</strong>' +
            '<div class="note-meta-row" style="margin-top:4px;">' +
            '<span>' + UI.escapeHtml(n.subjectName) + '</span> &middot; ' +
            '<span>Module ' + n.moduleNumber + '</span> &middot; ' +
            '<span>' + UI.escapeHtml(n.contributorSection) + '</span>' +
            '</div>' +
            '</div>' +
            '<span class="' + UI.statusBadgeClass(n.aiStatus) + '">' + UI.escapeHtml(n.aiStatus) + '</span>' +
            '</div>' +
            '<div style="display:flex; justify-content:space-between; align-items:center; font-size:12.5px; color:var(--text-muted);">' +
            '<span>By ' + UI.escapeHtml(n.contributorName) + ' (' + UI.formatDate(n.createdAt) + ')</span>' +
            '<a href="ai-desk.html?noteId=' + encodeURIComponent(n.id) + '">Inspect in AI Desk &rarr;</a>' +
            '</div>' +
            '</div>'
          );
        })
        .join('');
    }

    var secRows = global.BatchNotes.Config.SECTIONS.map(function (sec) {
      var cnt = (stats.bySection && stats.bySection[sec]) || 0;
      return (
        '<tr>' +
        '<td><strong>' + UI.escapeHtml(sec) + '</strong></td>' +
        '<td>' + cnt + ' contribution' + (cnt === 1 ? '' : 's') + '</td>' +
        '<td><a href="library.html?section=' + encodeURIComponent(sec) + '">Filter</a></td>' +
        '</tr>'
      );
    }).join('');

    document.getElementById('dash-section-breakdown').innerHTML =
      '<div class="table-wrap">' +
      '<table class="data-table">' +
      '<thead><tr><th>Section</th><th>Contributions</th><th>Library</th></tr></thead>' +
      '<tbody>' + secRows + '</tbody>' +
      '</table>' +
      '</div>' +
      '<div style="margin-top:14px; font-size:12.5px; color:var(--text-secondary);">' +
      'Pending AI: <strong>' + stats.pendingCount + '</strong> &middot; ' +
      'Verified: <strong>' + stats.verifiedCount + '</strong> &middot; ' +
      'Corrections: <strong>' + stats.correctionCount + '</strong> &middot; ' +
      'Needs Review: <strong>' + stats.reviewCount + '</strong>' +
      '</div>';
  });
})(window);
