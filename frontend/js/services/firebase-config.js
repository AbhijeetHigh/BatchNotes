/** BatchNotes Firebase client configuration and initialization. */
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
  var origin = global.location && global.location.origin ? global.location.origin : '';
  var configuredApiBase = typeof global.BATCHNOTES_API_BASE_URL === 'string'
    ? global.BATCHNOTES_API_BASE_URL.trim()
    : '';
  var isLocalJavaServer = global.location && global.location.port === '8080';
  var apiBase = configuredApiBase || (isLocalJavaServer ? origin + '/api/v1' : '/api/v1');
  BatchNotes.Config = {
    APP_NAME: 'BatchNotes',
    DEPARTMENT: 'Computer Science & Engineering (CSE)',
    MODE: 'firebase-auth-local-profile',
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
