/** BatchNotes Firebase client configuration, initialization, and backend API URL. */
(function (global) {
  'use strict';
  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var firebaseConfig = {
    apiKey: 'AIzaSyDwpx8lF7tlRPY_GfqBQOwLGTO8oC8WsqI',
    authDomain: 'batchnotes-c3d9f.firebaseapp.com',
    projectId: 'batchnotes-c3d9f',
    storageBucket: 'batchnotes-c3d9f.firebasestorage.app',
    messagingSenderId: '539755935125',
    appId: '1:539755935125:web:7c236abf91eeb9d4d4729c',
    measurementId: 'G-T4Y5J6WSV3'
  };

  // Optional: If deploying frontend on Netlify and backend separately on Render,
  // paste your Render service URL here (e.g. 'https://batchnotes-backend.onrender.com')
  // OR configure the /api/* redirect in netlify.toml.
  var RENDER_BACKEND_URL = '';

  var loc = global.location || {};
  var origin = loc.origin || '';
  var host = loc.hostname || '';
  var port = loc.port || '';
  var configuredApiBase = typeof global.BATCHNOTES_API_BASE_URL === 'string'
    ? global.BATCHNOTES_API_BASE_URL.trim()
    : '';
  var isLocalJavaServer = port === '8080';
  var isRenderOrigin = host.indexOf('onrender.com') !== -1;

  var apiBase = configuredApiBase;
  if (!apiBase) {
    if (isLocalJavaServer || isRenderOrigin) {
      apiBase = origin + '/api/v1';
    } else if (RENDER_BACKEND_URL) {
      apiBase = RENDER_BACKEND_URL.replace(/\/$/, '') + '/api/v1';
    } else if (origin.indexOf('file:') === 0 || port === '5500' || port === '5173' || port === '3000') {
      apiBase = 'http://localhost:8080/api/v1';
    } else {
      apiBase = '/api/v1';
    }
  }

  BatchNotes.Config = {
    APP_NAME: 'BatchNotes',
    DEPARTMENT: 'Computer Science & Engineering (CSE)',
    MODE: 'firebase-auth-java-backend',
    API_BASE_URL: apiBase.replace(/\/$/, ''),
    SECTIONS: ['CSE 1', 'CSE 2', 'CSE 3', 'CSE 4', 'CSE 5'],
    AI_STATUSES: {
      PENDING: 'Pending AI Analysis', VERIFIED: 'Verified',
      CORRECTION_SUGGESTED: 'Correction Suggested', NEEDS_REVIEW: 'Needs Review'
    },
    FIREBASE_CONFIG: firebaseConfig
  };
  try {
    if (!global.firebase) throw new Error('Firebase SDK did not load. Check your internet connection.');
    if (!global.firebase.apps.length) global.firebase.initializeApp(firebaseConfig);
    BatchNotes.Firebase = global.firebase;
    BatchNotes.FirebaseAuth = global.firebase.auth();
  } catch (error) {
    BatchNotes.FirebaseInitError = error;
    console.error('BatchNotes Firebase initialization failed:', error);
  }
})(window);
