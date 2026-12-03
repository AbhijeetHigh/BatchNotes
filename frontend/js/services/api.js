/**
 * BatchNotes — Java backend API transport.
 *
 * Firebase Authentication currently protects the frontend only. The Java API
 * still expects its own legacy session token; Firebase ID tokens are NOT sent
 * as if they were Java session tokens. A future backend-auth phase must verify
 * Firebase ID tokens server-side before protected data endpoints can be enabled.
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var LEGACY_TOKEN_KEY = 'batchnotes_token_v1';

  function getToken() {
    try { return global.localStorage.getItem(LEGACY_TOKEN_KEY) || ''; }
    catch (e) { return ''; }
  }

  async function request(path, options) {
    var opts = Object.assign({ method: 'GET' }, options || {});
    var headers = Object.assign({}, opts.headers || {});
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (opts.body && !(opts.body instanceof global.FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    opts.headers = headers;

    var base = (BatchNotes.Config && BatchNotes.Config.API_BASE_URL) || '/api/v1';
    var url = base.replace(/\/$/, '') + (path.charAt(0) === '/' ? path : '/' + path);
    try {
      var response = await global.fetch(url, opts);
      var data = await response.json().catch(function () { return {}; });
      if (!response.ok || data.ok === false) {
        var message = data.error || ('Request failed (' + response.status + ').');
        if (response.status === 401 && !token) {
          message = 'The Java data API still requires its own backend session. Firebase sign-in is active, but backend authorization has not yet been connected.';
        }
        return { ok: false, status: response.status, error: message };
      }
      return Object.assign({ ok: true, status: response.status }, data);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        error: 'Cannot reach the BatchNotes data API at ' + url +
          '. Check the backend deployment and API URL.'
      };
    }
  }

  BatchNotes.Api = { request: request, getToken: getToken };
})(window);
