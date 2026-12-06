/**
 * BatchNotes — Academic Data & Contributions Service (Java Backend API Adapter)
 *
 * Talks to /api/v1/subjects, /api/v1/notes/*, and /api/v1/ai/*.
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var cachedSubjects = null;

  async function getSubjects() {
    if (cachedSubjects) return cachedSubjects;
    var res = await BatchNotes.Api.request('/subjects');
    if (res.ok && Array.isArray(res.subjects)) {
      cachedSubjects = res.subjects;
      return cachedSubjects;
    }
    return [];
  }

  async function getSubjectById(subjectId) {
    var subs = await getSubjects();
    for (var i = 0; i < subs.length; i++) {
      if (subs[i].id === subjectId) return subs[i];
    }
    return null;
  }

  async function addContribution(payload) {
    var form = new FormData();
    form.append('subjectId', payload.subjectId || '');
    form.append('moduleNumber', String(payload.moduleNumber || ''));
    form.append('topic', payload.topic || '');
    form.append('section', payload.section || '');
    form.append('description', payload.description || '');
    form.append('sourceText', payload.sourceText || '');
    if (payload.file) {
      form.append('file', payload.file);
    }

    return BatchNotes.Api.request('/notes', {
      method: 'POST',
      body: form
    });
  }

  async function getContributions(filters) {
    var params = new URLSearchParams();
    if (filters) {
      if (filters.query) params.set('query', filters.query);
      if (filters.subjectId) params.set('subjectId', filters.subjectId);
      if (filters.section) params.set('section', filters.section);
      if (filters.moduleNumber) params.set('module', String(filters.moduleNumber));
      if (filters.aiStatus) params.set('aiStatus', filters.aiStatus);
      if (filters.contributorId) params.set('contributorId', filters.contributorId);
    }
    var qs = params.toString();
    var res = await BatchNotes.Api.request('/notes' + (qs ? '?' + qs : ''));
    return res.ok && Array.isArray(res.notes) ? res.notes : [];
  }

  async function getContributionById(id) {
    var res = await BatchNotes.Api.request('/notes/' + encodeURIComponent(id));
    return res.ok ? res.note : null;
  }

  async function downloadPdf(noteId, fileName) {
    var url = BatchNotes.Config.API_BASE_URL + '/notes/' + encodeURIComponent(noteId) + '/download';
    try {
      var auth = await BatchNotes.Api.authHeader(false);
      var resp = await global.fetch(url, {
        headers: auth ? { Authorization: auth } : {}
      });
      if (!resp.ok) {
        var errBody = await resp.json().catch(function () { return {}; });
        return { ok: false, error: errBody.error || 'Failed to download PDF from server (' + resp.status + ').' };
      }
      var blob = await resp.blob();
      var blobUrl = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName || 'batchnotes.pdf';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: 'Cannot reach the BatchNotes server to download this PDF.' };
    }
  }

  async function deleteContribution(noteId) {
    return BatchNotes.Api.request('/notes/' + encodeURIComponent(noteId), {
      method: 'DELETE'
    });
  }

  async function getStats() {
    var res = await BatchNotes.Api.request('/notes/stats');
    return res.ok && res.stats
      ? res.stats
      : {
          totalNotes: 0,
          myContributions: 0,
          verifiedCount: 0,
          correctionCount: 0,
          reviewCount: 0,
          pendingCount: 0,
          subjectCount: 4,
          sectionCount: 5,
          bySubject: {},
          bySection: {}
        };
  }

  async function analyzeNote(noteId) {
    return BatchNotes.Api.request('/ai/analyze', {
      method: 'POST',
      body: JSON.stringify({ noteId: noteId })
    });
  }

  async function synthesizeModule(subjectId, moduleNumber) {
    return BatchNotes.Api.request('/ai/synthesize', {
      method: 'POST',
      body: JSON.stringify({
        subjectId: subjectId,
        moduleNumber: Number(moduleNumber)
      })
    });
  }

  async function exportBackupJson(currentUser) {
    var notes = await getContributions();
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        mode: BatchNotes.Config.MODE,
        student: currentUser || null,
        contributions: notes
      },
      null,
      2
    );
  }

  BatchNotes.Data = {
    getSubjects: getSubjects,
    getSubjectById: getSubjectById,
    addContribution: addContribution,
    getContributions: getContributions,
    getContributionById: getContributionById,
    downloadPdf: downloadPdf,
    deleteContribution: deleteContribution,
    getStats: getStats,
    analyzeNote: analyzeNote,
    synthesizeModule: synthesizeModule,
    exportBackupJson: exportBackupJson
  };
})(window);
