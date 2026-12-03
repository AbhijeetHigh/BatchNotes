(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var Auth = global.BatchNotes.Auth;
    var UI = global.BatchNotes.UI;

    if (await Auth.redirectIfAuthenticated()) return;

    var sectionSelect = document.getElementById('reg-section');
    UI.populateSectionOptions(sectionSelect, false);

    var authAlert = document.getElementById('auth-alert');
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

    var protoBtn = document.getElementById('google-signin-open');
    var gsiContainer = document.getElementById('google-gsi-container');
    var modal = document.getElementById('google-modal');
    var modalAlert = document.getElementById('google-modal-alert');
    var googleForm = document.getElementById('google-proto-form');

    function initGoogleIdentity(clientId) {
      var attempts = 0;
      function tryRender() {
        if (global.google && global.google.accounts && global.google.accounts.id) {
          global.google.accounts.id.initialize({
            client_id: clientId,
            callback: async function (response) {
              clearAuthError();
              var res = await Auth.signInWithGoogleIdToken(response && response.credential);
              if (!res.ok) {
                showAuthError(res.error || 'Google sign-in failed.');
                return;
              }
              global.location.href = res.needsProfileCompletion
                ? 'complete-profile.html'
                : 'dashboard.html';
            }
          });
          protoBtn.classList.add('hidden');
          gsiContainer.classList.remove('hidden');
          global.google.accounts.id.renderButton(gsiContainer, {
            theme: 'outline',
            size: 'large',
            text: 'continue_with',
            width: 380
          });
          return;
        }
        if (attempts++ < 30) {
          setTimeout(tryRender, 150);
        }
      }
      tryRender();
    }

    var authConfig = await Auth.getAuthConfig();
    if (authConfig.googleOAuthEnabled && authConfig.googleClientId) {
      initGoogleIdentity(authConfig.googleClientId);
    }

    function openModal() {
      modalAlert.classList.add('hidden');
      modal.classList.remove('hidden');
      document.getElementById('google-name').focus();
    }

    function closeModal() {
      modal.classList.add('hidden');
    }

    protoBtn.addEventListener('click', openModal);
    document.getElementById('google-modal-close').addEventListener('click', closeModal);
    document.getElementById('google-modal-cancel').addEventListener('click', closeModal);

    googleForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      modalAlert.classList.add('hidden');
      var res = await Auth.signInWithGooglePrototype({
        name: document.getElementById('google-name').value,
        email: document.getElementById('google-email').value
      });
      if (!res.ok) {
        modalAlert.textContent = res.error;
        modalAlert.classList.remove('hidden');
        return;
      }
      global.location.href = res.needsProfileCompletion ? 'complete-profile.html' : 'dashboard.html';
    });
  });
})(window);
