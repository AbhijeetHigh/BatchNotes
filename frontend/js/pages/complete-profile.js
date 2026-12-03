(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var Auth = global.BatchNotes.Auth;
    var UI = global.BatchNotes.UI;

    var user = await Auth.getCurrentUser();
    if (!user) {
      global.location.href = 'index.html';
      return;
    }
    if (!Auth.needsProfileCompletion(user)) {
      global.location.href = 'dashboard.html';
      return;
    }

    var summary = document.getElementById('cp-user-summary');
    summary.innerHTML =
      '<div><strong>Signed in as:</strong> ' +
      UI.escapeHtml(user.fullName) +
      ' (' +
      UI.escapeHtml(user.email) +
      ')</div>';

    var sectionSelect = document.getElementById('cp-section');
    UI.populateSectionOptions(sectionSelect, false);

    document.getElementById('cp-signout-btn').addEventListener('click', function () {
      Auth.signOut();
    });

    var form = document.getElementById('complete-profile-form');
    var errBox = document.getElementById('cp-error');

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      errBox.classList.add('hidden');
      var res = await Auth.completeStudentProfile({
        studentId: document.getElementById('cp-student-id').value,
        section: sectionSelect.value
      });

      if (!res.ok) {
        errBox.textContent = res.error;
        errBox.classList.remove('hidden');
        return;
      }
      global.location.href = 'dashboard.html';
    });
  });
})(window);
