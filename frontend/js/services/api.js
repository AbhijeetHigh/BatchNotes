/**
 * BatchNotes — Java backend API transport.
 *
 * Automatically attaches the signed-in Firebase user's JWT ID token
 * (or legacy backend token) as Authorization: Bearer <token>.
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var LEGACY_TOKEN_KEY = 'batchnotes_token_v1';

  function getLegacyToken() {
    try { return global.localStorage.getItem(LEGACY_TOKEN_KEY) || ''; }
    catch (e) { return ''; }
  }

  function waitForFirebaseUser(auth) {
    if (!auth) return Promise.resolve(null);
    if (auth.currentUser) return Promise.resolve(auth.currentUser);
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) { settled = true; resolve(auth.currentUser || null); }
      }, 1500);
      var unsub = auth.onAuthStateChanged(function (u) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(u || null);
        }
      }, function () {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(null);
        }
      });
    });
  }

  async function getAuthToken(forceRefresh) {
    try {
      var auth = BatchNotes.FirebaseAuth;
      var fbUser = await waitForFirebaseUser(auth);
      if (fbUser && typeof fbUser.getIdToken === 'function') {
        return await fbUser.getIdToken(Boolean(forceRefresh));
      }
    } catch (e) {
      // Fall through to legacy token if Firebase SDK token fails
    }
    return getLegacyToken();
  }

  async function request(path, options) {
    var opts = Object.assign({ method: 'GET' }, options || {});
    var headers = Object.assign({}, opts.headers || {});
    var token = await getAuthToken(false);
    if (token) headers.Authorization = 'Bearer ' + token;
    if (opts.body && !(opts.body instanceof global.FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    opts.headers = headers;

    var base = (BatchNotes.Config && BatchNotes.Config.API_BASE_URL) || '/api/v1';
    var url = base.replace(/\/$/, '') + (path.charAt(0) === '/' ? path : '/' + path);
    try {
      var response = await global.fetch(url, opts);
      var contentType = response.headers.get('content-type') || '';
      var data = contentType.indexOf('application/json') !== -1
        ? await response.json().catch(function () { return {}; })
        : {};
      if (!response.ok || data.ok === false) {
        var message = data.error || ('Request failed (' + response.status + ').');
        if (response.status === 404 && url.indexOf('/api/v1') !== -1 && contentType.indexOf('text/html') !== -1) {
          message = 'Backend API endpoint was not found at ' + url + '. Connect your Render backend URL in netlify.toml or firebase-config.js.';
        } else if (response.status === 401 && !token) {
          message = 'Please sign in first so your Firebase session token can be verified by the backend.';
        }
        return { ok: false, status: response.status, error: message };
      }
      return Object.assign({ ok: true, status: response.status }, data);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        error: 'Cannot reach the BatchNotes Java backend at ' + url +
          '. Ensure the Java server is running or configured.'
      };
    }
  }

  BatchNotes.Api = {
    request: request,
    getToken: getLegacyToken,
    getAuthToken: getAuthToken
  };
})(window);
