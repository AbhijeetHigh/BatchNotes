/**
 * BatchNotes — Authentication Service (Java Backend API Adapter)
 *
 * Communicates with /api/v1/auth/* on the segregated Java backend.
 * Stores the active Bearer token & cached student profile in localStorage.
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var TOKEN_KEY = 'batchnotes_token_v1';
  var USER_KEY = 'batchnotes_current_user_v1';

  function getToken() {
    return global.localStorage.getItem(TOKEN_KEY) || '';
  }

  function saveAuth(token, user) {
    if (token) global.localStorage.setItem(TOKEN_KEY, token);
    if (user) global.localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearAuth() {
    global.localStorage.removeItem(TOKEN_KEY);
    global.localStorage.removeItem(USER_KEY);
  }

  function getCachedUser() {
    try {
      var raw = global.localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function needsProfileCompletion(user) {
    if (!user) return false;
    return (
      !user.profileCompleted ||
      !user.studentId ||
      BatchNotes.Config.SECTIONS.indexOf(user.section) === -1
    );
  }

  async function apiRequest(path, options) {
    var opts = Object.assign({ method: 'GET' }, options || {});
    var headers = Object.assign({}, opts.headers || {});
    var token = getToken();
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }
    if (!(opts.body instanceof FormData) && opts.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    opts.headers = headers;

    try {
      var resp = await global.fetch(BatchNotes.Config.API_BASE_URL + path, opts);
      var data = await resp.json().catch(function () {
        return {};
      });
      if (!resp.ok || data.ok === false) {
        return {
          ok: false,
          status: resp.status,
          error: data.error || 'Request failed (' + resp.status + ')'
        };
      }
      return Object.assign({ ok: true, status: resp.status }, data);
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error:
          'Cannot reach Java backend at ' +
          BatchNotes.Config.API_BASE_URL +
          '. Make sure the Java server is running.'
      };
    }
  }

  BatchNotes.Api = {
    request: apiRequest,
    getToken: getToken
  };

  async function getAuthConfig() {
    var res = await apiRequest('/auth/config');
    if (!res.ok) {
      return { googleOAuthEnabled: false, googleClientId: '' };
    }
    return {
      googleOAuthEnabled: Boolean(res.googleOAuthEnabled),
      googleClientId: res.googleClientId || ''
    };
  }

  async function signInWithGoogleIdToken(idToken) {
    var res = await apiRequest('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken: idToken })
    });
    if (res.ok) {
      saveAuth(res.token, res.user);
    }
    return res;
  }

  async function signInWithGooglePrototype(payload) {
    var res = await apiRequest('/auth/google', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      saveAuth(res.token, res.user);
    }
    return res;
  }

  async function completeGoogleProfile(payload) {
    var res = await apiRequest('/auth/complete-profile', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.ok && res.user) {
      saveAuth(getToken(), res.user);
    }
    return res;
  }

  async function registerWithEmail(payload) {
    var res = await apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      saveAuth(res.token, res.user);
    }
    return res;
  }

  async function signInWithEmail(payload) {
    var res = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      saveAuth(res.token, res.user);
    }
    return res;
  }

  async function fetchCurrentUser() {
    if (!getToken()) return null;
    var res = await apiRequest('/auth/me');
    if (!res.ok) {
      if (res.status === 401) clearAuth();
      return null;
    }
    saveAuth(getToken(), res.user);
    return res.user;
  }

  async function updateProfile(payload) {
    var res = await apiRequest('/auth/me', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    if (res.ok && res.user) {
      saveAuth(getToken(), res.user);
    }
    return res;
  }

  async function signOut() {
    if (getToken()) {
      await apiRequest('/auth/logout', { method: 'POST' });
    }
    clearAuth();
    global.location.href = 'index.html';
  }

  async function requireAuth() {
    var user = await fetchCurrentUser();
    if (!user) {
      global.location.href = 'index.html';
      return null;
    }
    if (needsProfileCompletion(user)) {
      global.location.href = 'complete-profile.html';
      return null;
    }
    return user;
  }

  async function redirectIfAuthenticated() {
    var user = await fetchCurrentUser();
    if (!user) return false;
    if (needsProfileCompletion(user)) {
      global.location.href = 'complete-profile.html';
      return true;
    }
    global.location.href = 'dashboard.html';
    return true;
  }

  BatchNotes.Auth = {
    getCurrentUser: fetchCurrentUser,
    getCachedUser: getCachedUser,
    getAuthConfig: getAuthConfig,
    needsProfileCompletion: needsProfileCompletion,
    signInWithGoogleIdToken: signInWithGoogleIdToken,
    signInWithGooglePrototype: signInWithGooglePrototype,
    completeGoogleProfile: completeGoogleProfile,
    registerWithEmail: registerWithEmail,
    signInWithEmail: signInWithEmail,
    updateProfile: updateProfile,
    signOut: signOut,
    requireAuth: requireAuth,
    redirectIfAuthenticated: redirectIfAuthenticated
  };
})(window);
