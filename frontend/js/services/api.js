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
        var data = await response.json().catch(function () { return {}; });
        if (!response.ok || data.ok === false) {
          return {
            ok: false,
            status: response.status,
            error: data.error || ('Request failed (' + response.status + ').')
          };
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
  }

  BatchNotes.Api = { request: request, authHeader: authHeader };
})(window);
