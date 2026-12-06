/**
 * BatchNotes — Java backend API transport using Firebase ID tokens.
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});

  async function authHeader(forceRefresh) {
    if (!BatchNotes.Auth || !BatchNotes.Auth.getIdToken) return '';
    var token = await BatchNotes.Auth.getIdToken(!!forceRefresh);
    return token ? 'Bearer ' + token : '';
  }

  async function request(path, options) {
    var opts = Object.assign({ method: 'GET' }, options || {});
    var base = (BatchNotes.Config && BatchNotes.Config.API_BASE_URL) || '/api/v1';
    var url = base.replace(/\/$/, '') + (path.charAt(0) === '/' ? path : '/' + path);

    for (var attempt = 0; attempt < 2; attempt++) {
      var headers = Object.assign({}, opts.headers || {});
      var auth = await authHeader(attempt === 1);
      if (auth) headers.Authorization = auth;
      if (opts.body && !(opts.body instanceof global.FormData) && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }

      try {
        var response = await global.fetch(url, Object.assign({}, opts, { headers: headers }));
        if (response.status === 401 && attempt === 0 && BatchNotes.Auth && BatchNotes.Auth.getIdToken) {
          continue;
        }
        var contentType = response.headers.get('content-type') || '';
        var data = contentType.indexOf('application/json') !== -1
          ? await response.json().catch(function () { return {}; })
          : {};
        if (!response.ok || data.ok === false) {
          var message = data.error || ('Request failed (' + response.status + ').');
          if (response.status === 404 && url.indexOf('/api/v1') !== -1 && contentType.indexOf('text/html') !== -1) {
            message = 'Backend API endpoint was not found at ' + url + '. Connect your Render backend URL in netlify.toml or firebase-config.js.';
          } else if (response.status === 401 && !auth) {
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
  }

  BatchNotes.Api = { request: request, authHeader: authHeader };
})(window);
