/**
 * BatchNotes — Shared Multi-Page App Shell & UI Helpers (Async Backend Edition)
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});

  var NAV_ITEMS = [
    { group: 'Workspace', label: 'Overview', href: 'dashboard.html', key: 'dashboard', icon: '&#9635;' },
    { group: 'Workspace', label: 'Notes Library', href: 'library.html', key: 'library', icon: '&#128218;' },
    { group: 'Workspace', label: 'Contribute Notes', href: 'contribute.html', key: 'contribute', icon: '&#8679;' },
    { group: 'Workspace', label: 'AI Study Desk', href: 'ai-desk.html', key: 'ai-desk', icon: '&#10022;' },
    { group: 'Workspace', label: 'Subjects & Modules', href: 'subjects.html', key: 'subjects', icon: '&#128193;' },
    { group: 'Account', label: 'My Profile', href: 'profile.html', key: 'profile', icon: '&#9786;' }
  ];

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(isoString) {
    if (!isoString) return '—';
    var d = new Date(isoString);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function formatFileSize(bytes) {
    var b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function initials(name) {
    var parts = String(name || 'ST').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function statusBadgeClass(aiStatus) {
    var statuses = BatchNotes.Config.AI_STATUSES;
    if (aiStatus === statuses.VERIFIED) return 'badge badge-success';
    if (aiStatus === statuses.CORRECTION_SUGGESTED) return 'badge badge-warning';
    if (aiStatus === statuses.NEEDS_REVIEW) return 'badge badge-danger';
    return 'badge badge-info';
  }

  function downloadBlob(data, filename, mimeType) {
    var blob = data instanceof global.Blob ? data : new global.Blob([data], { type: mimeType || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function showToast(message, variant) {
    var container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    var toast = document.createElement('div');
    toast.className = 'toast' + (variant ? ' toast-' + variant : '');
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3400);
  }

  function populateSectionOptions(selectEl, includeAllOption) {
    if (!selectEl) return;
    var html = includeAllOption
      ? '<option value="">All Sections (CSE 1–5)</option>'
      : '<option value="">Select section...</option>';
    BatchNotes.Config.SECTIONS.forEach(function (sec) {
      html += '<option value="' + escapeHtml(sec) + '">' + escapeHtml(sec) + '</option>';
    });
    selectEl.innerHTML = html;
  }

  async function populateSubjectOptions(selectEl, includeAllOption) {
    if (!selectEl) return;
    var html = includeAllOption
      ? '<option value="">All Subjects</option>'
      : '<option value="">Select subject...</option>';
    var subjects = await BatchNotes.Data.getSubjects();
    var grouped = {};
    var order = [];
    subjects.forEach(function (sub) {
      var cat = sub.category || 'Courses';
      if (!grouped[cat]) {
        grouped[cat] = [];
        order.push(cat);
      }
      grouped[cat].push(sub);
    });
    order.forEach(function (cat) {
      html += '<optgroup label="' + escapeHtml(cat) + '">';
      grouped[cat].forEach(function (sub) {
        html +=
          '<option value="' +
          escapeHtml(sub.id) +
          '">' +
          escapeHtml(sub.name) +
          ' (' +
          escapeHtml(sub.code) +
          ')</option>';
      });
      html += '</optgroup>';
    });
    selectEl.innerHTML = html;
  }

  async function renderAppShell(options) {
    var user = await BatchNotes.Auth.requireAuth();
    if (!user) return null;

    var activeKey = (options && options.activeKey) || 'dashboard';
    var pageTitle = (options && options.title) || 'BatchNotes';

    var sidebar = document.getElementById('app-sidebar');
    var topbar = document.getElementById('app-topbar');

    if (sidebar) {
      var groups = {};
      NAV_ITEMS.forEach(function (item) {
        groups[item.group] = groups[item.group] || [];
        groups[item.group].push(item);
      });

      var navHtml = '';
      Object.keys(groups).forEach(function (groupName) {
        navHtml += '<div class="nav-section-label">' + escapeHtml(groupName) + '</div>';
        groups[groupName].forEach(function (item) {
          var activeClass = item.key === activeKey ? ' active' : '';
          navHtml +=
            '<a class="nav-link' +
            activeClass +
            '" href="' +
            escapeHtml(item.href) +
            '">' +
            '<span class="nav-icon" aria-hidden="true">' +
            item.icon +
            '</span>' +
            '<span>' +
            escapeHtml(item.label) +
            '</span>' +
            '</a>';
        });
      });

      sidebar.innerHTML =
        '<div class="sidebar-brand">' +
        '<span class="brand-mark">BN</span>' +
        '<div class="brand-text">' +
        '<span class="brand-name">BatchNotes</span>' +
        '<span class="brand-tag">CSE 1–5 Academic Hub</span>' +
        '</div>' +
        '</div>' +
        '<nav class="sidebar-nav" aria-label="Primary navigation">' +
        navHtml +
        '</nav>' +
        '<div class="sidebar-footer">' +
        '<div class="user-pill">' +
        '<div class="user-avatar">' +
        escapeHtml(initials(user.fullName)) +
        '</div>' +
        '<div class="user-meta">' +
        '<div class="user-name">' +
        escapeHtml(user.fullName) +
        '</div>' +
        '<div class="user-sub">' +
        escapeHtml(user.section) +
        ' &middot; ' +
        escapeHtml(user.studentId) +
        '</div>' +
        '</div>' +
        '</div>' +
        '<button type="button" id="sidebar-signout-btn" class="btn btn-secondary btn-sm btn-block">Sign Out</button>' +
        '</div>';

      var signOutBtn = document.getElementById('sidebar-signout-btn');
      if (signOutBtn) {
        signOutBtn.addEventListener('click', function () {
          BatchNotes.Auth.signOut();
        });
      }
    }

    if (topbar) {
      topbar.innerHTML =
        '<div class="topbar-left">' +
        '<button type="button" id="mobile-menu-toggle" class="mobile-menu-btn" aria-label="Toggle menu">&#9776;</button>' +
        '<span class="topbar-title">' +
        escapeHtml(pageTitle) +
        '</span>' +
        '</div>' +
        '<div class="topbar-right">' +
        '<span class="badge badge-accent">' +
        escapeHtml(user.section) +
        '</span>' +
        '<span class="badge badge-success">Firebase + Java API</span>' +
        '<a href="contribute.html" class="btn btn-primary btn-sm">+ Contribute Notes</a>' +
        '</div>';

      var toggleBtn = document.getElementById('mobile-menu-toggle');
      if (toggleBtn && sidebar) {
        toggleBtn.addEventListener('click', function () {
          sidebar.classList.toggle('open');
        });
      }
    }

    return user;
  }

  BatchNotes.UI = {
    escapeHtml: escapeHtml,
    formatDate: formatDate,
    formatFileSize: formatFileSize,
    statusBadgeClass: statusBadgeClass,
    showToast: showToast,
    downloadBlob: downloadBlob,
    populateSectionOptions: populateSectionOptions,
    populateSubjectOptions: populateSubjectOptions,
    renderAppShell: renderAppShell
  };
})(window);
