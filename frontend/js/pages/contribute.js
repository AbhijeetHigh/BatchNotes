(function (global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', async function () {
    var UI = global.BatchNotes.UI;
    var Data = global.BatchNotes.Data;

    var user = await UI.renderAppShell({
      activeKey: 'contribute',
      title: 'Contribute Notes'
    });
    if (!user) return;

    var subjectEl = document.getElementById('contrib-subject');
    var moduleEl = document.getElementById('contrib-module');
    var sectionEl = document.getElementById('contrib-section');
    var fileInput = document.getElementById('contrib-file');
    var dropzone = document.getElementById('pdf-dropzone');
    var dropTitle = document.getElementById('dropzone-title');
    var dropSub = document.getElementById('dropzone-sub');
    var errBox = document.getElementById('contrib-alert');
    var okBox = document.getElementById('contrib-success');
    var form = document.getElementById('contribute-form');

    await UI.populateSubjectOptions(subjectEl, false);
    UI.populateSectionOptions(sectionEl, false);
    sectionEl.value = user.section;

    var params = new URLSearchParams(global.location.search);
    if (params.get('subject')) {
      subjectEl.value = params.get('subject');
    }

    async function updateModules() {
      var sub = await Data.getSubjectById(subjectEl.value);
      if (!sub) {
        moduleEl.innerHTML = '<option value="">Select subject first...</option>';
        return;
      }
      moduleEl.innerHTML =
        '<option value="">Select module...</option>' +
        sub.modules
          .map(function (m) {
            return (
              '<option value="' +
              m.number +
              '">Module ' +
              m.number +
              ': ' +
              UI.escapeHtml(m.title) +
              '</option>'
            );
          })
          .join('');
    }

    subjectEl.addEventListener('change', updateModules);
    await updateModules();
    if (params.get('module')) {
      moduleEl.value = params.get('module');
    }

    var selectedFile = null;

    function handleFile(file) {
      if (!file) return;
      var isPdf =
        file.type === 'application/pdf' ||
        String(file.name || '').toLowerCase().slice(-4) === '.pdf';
      if (!isPdf) {
        errBox.textContent = 'Please attach a valid .pdf file.';
        errBox.classList.remove('hidden');
        selectedFile = null;
        return;
      }
      errBox.classList.add('hidden');
      selectedFile = file;
      dropTitle.textContent = file.name;
      dropSub.textContent = 'Selected PDF · ' + UI.formatFileSize(file.size) + ' · Ready to upload to Java backend';
    }

    dropzone.addEventListener('click', function () {
      fileInput.click();
    });

    dropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });

    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) {
        handleFile(fileInput.files[0]);
      }
    });

    dropzone.addEventListener('dragover', function (e) {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', function () {
      dropzone.classList.remove('drag-over');
    });

    dropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFile(e.dataTransfer.files[0]);
      }
    });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      errBox.classList.add('hidden');
      okBox.classList.add('hidden');

      if (!selectedFile) {
        errBox.textContent = 'Please select or drop a .pdf file to upload.';
        errBox.classList.remove('hidden');
        return;
      }

      var submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Uploading PDF...';

      var res = await Data.addContribution({
        subjectId: subjectEl.value,
        moduleNumber: moduleEl.value,
        topic: document.getElementById('contrib-topic').value,
        section: sectionEl.value,
        description: document.getElementById('contrib-desc').value,
        sourceText: document.getElementById('contrib-snippet').value,
        file: selectedFile
      });

      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Notes for AI Verification';

      if (!res.ok) {
        errBox.textContent = res.error;
        errBox.classList.remove('hidden');
        return;
      }

      okBox.innerHTML =
        '<div><strong>Uploaded to Java backend!</strong> "' +
        UI.escapeHtml(res.note.topic) +
        '" was saved under ' +
        UI.escapeHtml(res.note.subjectName) +
        ' (Module ' +
        res.note.moduleNumber +
        '). ' +
        '<a href="ai-desk.html?noteId=' +
        encodeURIComponent(res.note.id) +
        '">Analyze in AI Study Desk</a> or <a href="library.html">view in Library</a>.</div>';
      okBox.classList.remove('hidden');

      form.reset();
      sectionEl.value = user.section;
      await updateModules();
      selectedFile = null;
      dropTitle.textContent = 'Drop your PDF here or click to browse';
      dropSub.textContent = 'Only .pdf files · Uploaded directly to backend/uploads/';
      UI.showToast('PDF uploaded to Java backend.', 'success');
    });
  });
})(window);
