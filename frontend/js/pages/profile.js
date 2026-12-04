(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var Auth = global.BatchNotes.Auth;
    var Data = global.BatchNotes.Data;
    var UI = global.BatchNotes.UI;

    var user = await UI.renderAppShell({
      activeKey: 'profile',
      title: 'My Profile'
    });
    if (!user) return;

    var nameEl = document.getElementById('prof-name');
    var studentIdEl = document.getElementById('prof-student-id');
    var sectionEl = document.getElementById('prof-section');
    var emailEl = document.getElementById('prof-email');
    var providerBadge = document.getElementById('prof-provider-badge');
    var alertBox = document.getElementById('prof-alert');
    var historyEl = document.getElementById('prof-history');

    UI.populateSectionOptions(sectionEl, false);

    function loadFields(activeUser) {
      nameEl.value = activeUser.fullName || '';
      studentIdEl.value = activeUser.studentId || '';
      sectionEl.value = activeUser.section || '';
      emailEl.value = activeUser.email || '';
      providerBadge.textContent =
        activeUser.provider === 'google' ? 'Google Account' : 'Email & Password';
    }

    async function renderHistory() {
      var mine = await Data.getContributions({ contributorId: user.id });
      if (mine.length === 0) {
        historyEl.innerHTML =
          '<div class="empty-state">' +
          '<h3>No contributions yet</h3>' +
          '<p>Notes you upload on Contribute Notes will appear here.</p>' +
          '<a href="contribute.html" class="btn btn-primary btn-sm">Contribute Notes</a>' +
          '</div>';
        return;
      }

      historyEl.innerHTML =
        '<div style="display:flex; flex-direction:column; gap:10px;">' +
        mine
          .map(function (n) {
            return (
              '<div class="note-item">' +
              '<div class="note-item-head">' +
              '<div>' +
              '<strong>' + UI.escapeHtml(n.topic) + '</strong>' +
              '<div class="note-meta-row" style="margin-top:4px;">' +
              '<span>' + UI.escapeHtml(n.subjectName) + '</span> &middot; ' +
              '<span>Module ' + n.moduleNumber + '</span> &middot; ' +
              '<span>' + UI.formatDate(n.createdAt) + '</span>' +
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

    loadFields(user);
    await renderHistory();

    document.getElementById('profile-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      alertBox.className = 'alert hidden';
      var res = await Auth.updateProfile({
        fullName: nameEl.value,
        studentId: studentIdEl.value,
        section: sectionEl.value,
        email: emailEl.value
      });

      if (!res.ok) {
        alertBox.className = 'alert alert-danger';
        alertBox.textContent = res.error;
        return;
      }

      user = res.user;
      await UI.renderAppShell({ activeKey: 'profile', title: 'My Profile' });
      loadFields(user);
      alertBox.className = 'alert alert-success';
      alertBox.textContent = res.backendSynced
        ? 'Profile saved and synced with the Java backend.'
        : 'Profile saved locally in this browser (backend sync pending connection).';
      UI.showToast('Profile saved.', 'success');
    });

    document.getElementById('prof-signout-btn').addEventListener('click', function () {
      Auth.signOut();
    });

    document.getElementById('prof-export-btn').addEventListener('click', async function () {
      var json = await Data.exportBackupJson(user);
      var blob = new Blob([json], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'batchnotes-backup.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      UI.showToast('Exported BatchNotes JSON backup.', 'success');
    });

    var clearBtn = document.getElementById('prof-clear-notes-btn');
    if (clearBtn) {
      clearBtn.classList.add('hidden');
    }
  });
})(window);
