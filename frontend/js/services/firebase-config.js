/**
 * BatchNotes — Backend & Firebase Configuration
 *
 * Connected to the segregated Java 21 Backend (/api/v1).
 * Firebase config placeholder remains here for future cloud deployment.
 */
(function (global) {
  'use strict';

  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var origin = global.location && global.location.origin ? global.location.origin : '';
  var isJavaOrigin =
    origin &&
    origin.indexOf('http') === 0 &&
    origin.indexOf(':8080') !== -1;

  BatchNotes.Config = {
    APP_NAME: 'BatchNotes',
    DEPARTMENT: 'Computer Science & Engineering (CSE)',
    MODE: 'java-backend',
    API_BASE_URL: isJavaOrigin ? origin + '/api/v1' : 'http://localhost:8080/api/v1',
    SECTIONS: ['CSE 1', 'CSE 2', 'CSE 3', 'CSE 4', 'CSE 5'],
    AI_STATUSES: {
      PENDING: 'Pending AI Analysis',
      VERIFIED: 'Verified',
      CORRECTION_SUGGESTED: 'Correction Suggested',
      NEEDS_REVIEW: 'Needs Review'
    },
    FIREBASE_CONFIG: {
      apiKey: 'YOUR_FIREBASE_API_KEY',
      authDomain: 'your-project.firebaseapp.com',
      projectId: 'your-project-id',
      storageBucket: 'your-project.appspot.com',
      messagingSenderId: '000000000000',
      appId: '1:000000000000:web:placeholder'
    }
  };
})(window);
