(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    await global.BatchNotes.UI.renderAppShell({
      activeKey: 'architecture',
      title: 'Architecture & Java Backend API'
    });
  });
})(window);
