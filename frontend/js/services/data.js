/**
 * BatchNotes — Academic Data & Contributions Service (Java Backend API Adapter)
 *
 * Talks to /api/v1/subjects, /api/v1/notes/*, and /api/v1/ai/*.
 * Includes the complete MAKAUT 2026 First-Year Syllabus catalog as fallback so
 * every subject and module remains selectable even before the backend responds.
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var cachedSubjects = null;

  var MAKAUT_2026_SUBJECTS = [
    {
      id: 'maths',
      code: '26-BS-M101',
      name: 'Mathematics – I',
      shortName: 'Maths – I',
      category: 'Theory',
      semesterNote: 'Both groups · Sem I · 3 Credits',
      description: 'Differential and integral calculus of one and several variables, multiple integrals, matrices and linear algebra.',
      modules: [
        { number: 1, title: 'Calculus of a Single Variable' },
        { number: 2, title: 'Calculus of Several Variables' },
        { number: 3, title: 'Multiple Integrals' },
        { number: 4, title: 'Matrices and Linear Algebra' }
      ]
    },
    {
      id: 'physics',
      code: '26-BS-PH101',
      name: 'Physics',
      shortName: 'Physics',
      category: 'Theory',
      semesterNote: 'CSE & allied (Sem I) / Others (Sem II) · 3 Credits',
      description: 'Oscillations and waves, wave optics, electromagnetism, quantum physics, and solid-state physics.',
      modules: [
        { number: 1, title: 'Oscillations and Waves' },
        { number: 2, title: 'Wave Optics' },
        { number: 3, title: 'Electromagnetism' },
        { number: 4, title: 'Quantum Physics' },
        { number: 5, title: 'Solid-State and Modern Physics' }
      ]
    },
    {
      id: 'chemistry',
      code: '26-BS-CH101',
      name: 'Chemistry',
      shortName: 'Chemistry',
      category: 'Theory',
      semesterNote: 'Others (Sem I) / CSE & allied (Sem II) · 3 Credits',
      description: 'Atomic and molecular structure, thermodynamics, electrochemistry and corrosion, engineering materials, water and spectroscopy.',
      modules: [
        { number: 1, title: 'Atomic and Molecular Structure' },
        { number: 2, title: 'Thermodynamics, Equilibrium and Kinetics' },
        { number: 3, title: 'Electrochemistry and Corrosion' },
        { number: 4, title: 'Engineering Materials and Water' },
        { number: 5, title: 'Instrumental Methods of Analysis' }
      ]
    },
    {
      id: 'bee',
      code: '26-ES-EE101',
      name: 'Basic Electrical and Electronics Engineering',
      shortName: 'Basic Electrical & Electronics',
      category: 'Theory',
      semesterNote: 'Both groups · Sem I · 4 Credits',
      description: 'Electrical wiring and safety, DC & AC circuits, transformers, rotating machines, semiconductors, diodes, BJT/FET, and op-amps.',
      modules: [
        { number: 1, title: 'Basics of Electrical Wiring and Safety' },
        { number: 2, title: 'Direct-Current Circuits' },
        { number: 3, title: 'Alternating-Current Circuits' },
        { number: 4, title: 'Transformers and Rotating Machines' },
        { number: 5, title: 'Semiconductor Fundamentals and Diode Applications' },
        { number: 6, title: 'Transistors and Operational Amplifiers' }
      ]
    },
    {
      id: 'english',
      code: '26-AEC-101',
      name: 'English for Communication Skills',
      shortName: 'English',
      category: 'Theory',
      semesterNote: 'Both groups · Sem I · 2 Credits',
      description: 'Grammar and vocabulary of technical English, reading comprehension, technical writing, listening, speaking and employability.',
      modules: [
        { number: 1, title: 'The Grammar and Vocabulary of Technical English' },
        { number: 2, title: 'Reading and Comprehension' },
        { number: 3, title: 'Technical Writing' },
        { number: 4, title: 'Listening, Speaking and Employability' }
      ]
    },
    {
      id: 'physics-lab',
      code: '26-BS-PH191',
      name: 'Physics Laboratory',
      shortName: 'Physics Lab',
      category: 'Practical / Lab',
      semesterNote: 'CSE & allied (Sem I) / Others (Sem II) · 1.5 Credits',
      description: 'Ten laboratory experiments covering pendulum, spring constant, Newton\'s rings, spectrometer, bridges, diode/thermistor, optical fibre and Planck constant.',
      modules: [
        { number: 1, title: 'Exp 1: Acceleration due to gravity (Bar / Kater\'s pendulum)' },
        { number: 2, title: 'Exp 2: Spring constant & g by helical spring' },
        { number: 3, title: 'Exp 3: Wavelength of light by Newton\'s rings' },
        { number: 4, title: 'Exp 4: Wavelength of spectral lines (diffraction grating)' },
        { number: 5, title: 'Exp 5: Refractive index of prism by spectrometer' },
        { number: 6, title: 'Exp 6: Unknown resistance by Carey Foster bridge' },
        { number: 7, title: 'Exp 7: p-n junction diode / thermistor characteristics' },
        { number: 8, title: 'Exp 8: Specific resistance of wire by metre bridge' },
        { number: 9, title: 'Exp 9: Numerical aperture of optical fibre / laser wavelength' },
        { number: 10, title: 'Exp 10: Planck constant using LEDs' }
      ]
    },
    {
      id: 'chemistry-lab',
      code: '26-BS-CH191',
      name: 'Chemistry Laboratory',
      shortName: 'Chemistry Lab',
      category: 'Practical / Lab',
      semesterNote: 'Others (Sem I) / CSE & allied (Sem II) · 1.5 Credits',
      description: 'Eleven volumetric, titrimetric, conductometric, pH-metric, colorimetric, viscosity, and polymer synthesis experiments.',
      modules: [
        { number: 1, title: 'Exp 1: Lab safety, standard solution & uncertainty' },
        { number: 2, title: 'Exp 2: Hardness of water by EDTA method' },
        { number: 3, title: 'Exp 3: Carbonate-bicarbonate mixture titration' },
        { number: 4, title: 'Exp 4: Iron estimation by redox titration' },
        { number: 5, title: 'Exp 5: Rate constant of acid-catalysed ester hydrolysis' },
        { number: 6, title: 'Exp 6: Acid strength by conductometric titration' },
        { number: 7, title: 'Exp 7: Weak acid dissociation constant (pH-metric)' },
        { number: 8, title: 'Exp 8: Beer-Lambert law & colorimetry' },
        { number: 9, title: 'Exp 9: Viscosity of liquid vs concentration' },
        { number: 10, title: 'Exp 10: Cell constant & equivalent conductance' },
        { number: 11, title: 'Exp 11: Polymer or metal complex preparation' }
      ]
    },
    {
      id: 'bee-lab',
      code: '26-ES-EE191',
      name: 'Basic Electrical and Electronics Engineering Laboratory',
      shortName: 'BEEE Lab',
      category: 'Practical / Lab',
      semesterNote: 'Both groups · Sem I · 1.5 Credits',
      description: 'Twelve experiments verifying KVL/KCL, network theorems, RLC resonance, transformers/DC machines, diodes, BJT, JFET, and op-amp.',
      modules: [
        { number: 1, title: 'Exp 1: Electrical safety, multimeter, CRO & function generator' },
        { number: 2, title: 'Exp 2: Verification of KVL and KCL' },
        { number: 3, title: 'Exp 3: Verification of superposition theorem' },
        { number: 4, title: 'Exp 4: Thevenin, Norton & maximum power transfer' },
        { number: 5, title: 'Exp 5: Series RLC circuit resonance & Q-factor' },
        { number: 6, title: 'Exp 6: AC power, power factor & capacitor improvement' },
        { number: 7, title: 'Exp 7: Single-phase transformer OC/SC test or DC machine' },
        { number: 8, title: 'Exp 8: p-n junction diode & Zener diode characteristics' },
        { number: 9, title: 'Exp 9: Half/full-wave rectifier & Zener regulator' },
        { number: 10, title: 'Exp 10: BJT input & output characteristics (CE)' },
        { number: 11, title: 'Exp 11: JFET characteristics' },
        { number: 12, title: 'Exp 12: Operational amplifier inverting & non-inverting modes' }
      ]
    },
    {
      id: 'graphics',
      code: '26-ES-ME191',
      name: 'Engineering Graphics and Design',
      shortName: 'Engg. Graphics & Design',
      category: 'Practical / Lab',
      semesterNote: 'CSE & allied (Sem I) / Others (Sem II) · 2 Credits',
      description: 'Twelve drawing & CAD exercises covering BIS SP 46, conic sections, orthographic/isometric projections, sections, development, and 2D/3D CAD.',
      modules: [
        { number: 1, title: 'Ex 1: Drawing instruments, BIS SP 46, lettering & scales' },
        { number: 2, title: 'Ex 2: Conic sections, cycloid & involute' },
        { number: 3, title: 'Ex 3: Orthographic projection of points & lines' },
        { number: 4, title: 'Ex 4: Projection of planes' },
        { number: 5, title: 'Ex 5: Projection of solids (prism, pyramid, cylinder, cone)' },
        { number: 6, title: 'Ex 6: Section of solids & true shape' },
        { number: 7, title: 'Ex 7: Development of surfaces' },
        { number: 8, title: 'Ex 8: Isometric projection & isometric view' },
        { number: 9, title: 'Ex 9: Pictorial to orthographic conversion' },
        { number: 10, title: 'Ex 10: Introduction to CAD commands' },
        { number: 11, title: 'Ex 11: 2D engineering drawing in CAD with dimensioning' },
        { number: 12, title: 'Ex 12: Introduction to 3D CAD part modelling' }
      ]
    },
    {
      id: 'workshop',
      code: '26-ES-ME192',
      name: 'Workshop Practice',
      shortName: 'Workshop Practice',
      category: 'Practical / Lab',
      semesterNote: 'Others (Sem I) / CSE & allied (Sem II) · 2 Credits',
      description: 'Eight fabrication and manufacturing exercises in fitting, carpentry, sheet metal, welding, lathe machining, foundry/smithy, and 3D printing/CNC.',
      modules: [
        { number: 1, title: 'Ex 1: Workshop safety & engineering materials' },
        { number: 2, title: 'Ex 2: Fitting shop job' },
        { number: 3, title: 'Ex 3: Carpentry joint' },
        { number: 4, title: 'Ex 4: Sheet-metal article' },
        { number: 5, title: 'Ex 5: Arc & gas welding joint' },
        { number: 6, title: 'Ex 6: Lathe machining (plain & step turning)' },
        { number: 7, title: 'Ex 7: Foundry / smithy mould or forging' },
        { number: 8, title: 'Ex 8: Modern manufacturing (3D printing / CNC demo)' }
      ]
    },
    {
      id: 'constitution',
      code: '26-MC-181',
      name: 'Indian Constitution',
      shortName: 'Indian Constitution',
      category: 'Mandatory (Non-Credit)',
      semesterNote: 'CSE & allied (Sem I) / Others (Sem II) · Non-Credit',
      description: 'Making of the Constitution, fundamental rights/duties, directive principles, Union & State governance, and local bodies.',
      modules: [
        { number: 1, title: 'The Making and Framework of the Constitution' },
        { number: 2, title: 'Fundamental Rights, Duties and Directive Principles' },
        { number: 3, title: 'The Union and the States' },
        { number: 4, title: 'Local Government and Constitutional Bodies' }
      ]
    },
    {
      id: 'iks',
      code: '26-MC-182',
      name: 'Indian Knowledge System',
      shortName: 'Indian Knowledge System',
      category: 'Mandatory (Non-Credit)',
      semesterNote: 'Others (Sem I) / CSE & allied (Sem II) · Non-Credit',
      description: 'Indian knowledge traditions, mathematics & astronomy, metallurgy/architecture/water systems, and health & sustainability.',
      modules: [
        { number: 1, title: 'Introduction to the Indian Knowledge System' },
        { number: 2, title: 'Mathematics and Astronomy' },
        { number: 3, title: 'Materials, Construction and Technology' },
        { number: 4, title: 'Health, Environment and the Engineering Connection' }
      ]
    },
    {
      id: 'vac',
      code: '26-VAC-181',
      name: 'NCC / NSS / Yoga and Sports',
      shortName: 'NCC / NSS / Yoga',
      category: 'Sessional',
      semesterNote: 'Both groups · Sem I · 2 Credits',
      description: 'Stream-based activity log and reflective report for NCC, NSS, or Yoga and Sports.',
      modules: [
        { number: 1, title: 'NCC Stream — Drill, Discipline & Camp Activity' },
        { number: 2, title: 'NSS Stream — Community Service & Special Camp' },
        { number: 3, title: 'Yoga and Sports Stream — Asana, Pranayama & Sport' },
        { number: 4, title: 'Semester Activity Log & Reflective Report' }
      ]
    },
    {
      id: 'sec',
      code: '26-SEC-181',
      name: 'Skill Enhancement Course — MOOCs / Skills',
      shortName: 'SEC (MOOCs / Skills)',
      category: 'Sessional',
      semesterNote: 'Both groups · Sem I · 1 Credit',
      description: 'Approved SWAYAM/NPTEL/Future Skills Prime course completion, applied artefact, and reflective note.',
      modules: [
        { number: 1, title: 'Published Basket Course Selection & Study' },
        { number: 2, title: 'MOOC / Institutional Skill Assessment Notes' },
        { number: 3, title: 'Applied Task / Mini-Project Artefact' },
        { number: 4, title: 'Reflective Note & Employability Mapping' }
      ]
    }
  ];

  async function getSubjects() {
    if (cachedSubjects) return cachedSubjects;
    var res = await BatchNotes.Api.request('/subjects');
    if (res.ok && Array.isArray(res.subjects) && res.subjects.length) {
      cachedSubjects = res.subjects;
      return cachedSubjects;
    }
    return MAKAUT_2026_SUBJECTS.slice();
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
    var token = BatchNotes.Api.getAuthToken
      ? await BatchNotes.Api.getAuthToken(false)
      : BatchNotes.Api.getToken();
    var resp = await global.fetch(
      BatchNotes.Config.API_BASE_URL + '/notes/' + encodeURIComponent(noteId) + '/download',
      {
        headers: token ? { Authorization: 'Bearer ' + token } : {}
      }
    );
    if (!resp.ok) {
      return { ok: false, error: 'Failed to download PDF from server.' };
    }
    var blob = await resp.blob();
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'batchnotes.pdf';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { ok: true };
  }

  async function deleteContribution(noteId) {
    return BatchNotes.Api.request('/notes/' + encodeURIComponent(noteId), {
      method: 'DELETE'
    });
  }

  async function getStats() {
    var subjects = await getSubjects();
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
          subjectCount: subjects.length,
          sectionCount: 5,
          bySubject: {},
          bySection: {}
        };
  }

  async function analyzeNote(noteId, outcome) {
    return BatchNotes.Api.request('/ai/analyze', {
      method: 'POST',
      body: JSON.stringify({
        noteId: noteId,
        outcome: outcome || ''
      })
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

  async function getAiStatus() {
    return BatchNotes.Api.request('/ai/status');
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
    getAiStatus: getAiStatus,
    exportBackupJson: exportBackupJson
  };
})(window);
