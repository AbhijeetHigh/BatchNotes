(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var Auth = global.BatchNotes.Auth;
    var UI = global.BatchNotes.UI;
    var authAlert = document.getElementById('auth-alert');

    if (await Auth.redirectIfAuthenticated()) return;
    if (global.BatchNotes.FirebaseInitError || global.BatchNotes.AuthRuntimeError) {
      var initError = global.BatchNotes.FirebaseInitError || global.BatchNotes.AuthRuntimeError;
      authAlert.textContent = 'Firebase could not start: ' + (initError.message || 'Unknown initialization error') +
        '. Check the Firebase SDK connection and project configuration.';
      authAlert.classList.remove('hidden');
    }

    var sectionSelect = document.getElementById('reg-section');
    UI.populateSectionOptions(sectionSelect, false);

    var registerForm = document.getElementById('register-form');
    var loginForm = document.getElementById('login-form');
    var tabButtons = document.querySelectorAll('.tab-btn');

    function showAuthError(msg) {
      authAlert.textContent = msg;
      authAlert.classList.remove('hidden');
    }

    function clearAuthError() {
      authAlert.classList.add('hidden');
      authAlert.textContent = '';
    }

    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        clearAuthError();
        var target = btn.getAttribute('data-tab');
        tabButtons.forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (target === 'register') {
          registerForm.classList.remove('hidden');
          loginForm.classList.add('hidden');
        } else {
          loginForm.classList.remove('hidden');
          registerForm.classList.add('hidden');
        }
      });
    });

    registerForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearAuthError();
      var res = await Auth.registerWithEmail({
        fullName: document.getElementById('reg-name').value,
        studentId: document.getElementById('reg-student-id').value,
        section: document.getElementById('reg-section').value,
        email: document.getElementById('reg-email').value,
        password: document.getElementById('reg-password').value
      });

      if (!res.ok) {
        showAuthError(res.error);
        return;
      }
      global.location.href = 'dashboard.html';
    });

    loginForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearAuthError();
      var res = await Auth.signInWithEmail({
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-password').value
      });
      if (!res.ok) {
        showAuthError(res.error);
        return;
      }
      global.location.href = res.needsProfileCompletion ? 'complete-profile.html' : 'dashboard.html';
    });

    var googleBtn = document.getElementById('google-signin-open');
    if (googleBtn) {
      googleBtn.addEventListener('click', async function () {
        clearAuthError();
        googleBtn.disabled = true;
        googleBtn.textContent = 'Connecting to Google…';
        var result = await Auth.signInWithGoogle();
        googleBtn.disabled = false;
        googleBtn.textContent = 'Continue with Google';
        if (!result.ok) { showAuthError(result.error); return; }
        global.location.href = result.needsProfileCompletion ? 'complete-profile.html' : 'dashboard.html';
      });
    }
  });
})(window);
