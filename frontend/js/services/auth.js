/** Firebase Authentication + backend-synced student profiles. */
(function (global) {
  'use strict';
  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var ACTIVE_KEY = 'batchnotes_current_user_v1';
  var auth = BatchNotes.FirebaseAuth;

  function cacheActiveUser(profile) {
    try {
      if (profile) global.localStorage.setItem(ACTIVE_KEY, JSON.stringify(profile));
      else global.localStorage.removeItem(ACTIVE_KEY);
    } catch (e) {}
    return profile;
  }

  function profileFor(firebaseUser) {
    if (!firebaseUser) return null;
    var isGoogle = firebaseUser.providerData && firebaseUser.providerData.some(function (p) {
      return p.providerId === 'google.com';
    });
    return {
      id: firebaseUser.uid,
      uid: firebaseUser.uid,
      fullName: firebaseUser.displayName || (firebaseUser.email || 'student').split('@')[0],
      email: firebaseUser.email || '',
      provider: isGoogle ? 'google' : 'password',
      studentId: '',
      section: '',
      profileCompleted: false
    };
  }

  function errorMessage(error) {
    var messages = {
      'auth/email-already-in-use': 'An account with this email already exists. Please sign in instead.',
      'auth/invalid-email': 'Please enter a valid email address.',
      'auth/weak-password': 'Password must be at least 6 characters.',
      'auth/user-not-found': 'No account was found with this email.',
      'auth/wrong-password': 'Incorrect password. Please try again.',
      'auth/invalid-credential': 'Incorrect email or password.',
      'auth/popup-closed-by-user': 'The Google sign-in window was closed before completion.',
      'auth/popup-blocked': 'Your browser blocked the Google sign-in popup. Allow popups and try again.',
      'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase Authentication.',
      'auth/unauthorized-domain': 'This website domain is not authorized in Firebase. Add it under Authentication → Settings → Authorized domains.',
      'auth/network-request-failed': 'Network error. Check your internet connection and try again.',
      'auth/too-many-requests': 'Too many attempts. Please wait a while and try again.',
      'auth/account-exists-with-different-credential': 'An account already exists with this email using another sign-in method. Sign in using that method first.',
      'auth/cancelled-popup-request': 'Another sign-in popup is already open. Finish or close it before trying again.'
    };
    return messages[error && error.code] || (error && error.message) || 'Authentication failed. Please try again.';
  }

  function validateStudentDetails(fullName, studentId, section) {
    if (fullName !== null && String(fullName || '').trim().length < 2) {
      return 'Please enter your full name.';
    }
    var cleanId = String(studentId || '').trim();
    var cleanSection = String(section || '').trim();
    if (cleanId.length < 3) return 'Please enter a valid Student ID (at least 3 characters).';
    if (BatchNotes.Config.SECTIONS.indexOf(cleanSection) === -1) return 'Please select a valid section (CSE 1 to CSE 5).';
    return '';
  }

  function needsProfileCompletion(user) {
    return !!user && (!user.profileCompleted || !user.studentId || BatchNotes.Config.SECTIONS.indexOf(user.section) === -1);
  }

  function currentFirebaseUser() {
    if (!auth) return Promise.reject(BatchNotes.FirebaseInitError || new Error('Firebase Auth is unavailable.'));
    if (auth.currentUser) return Promise.resolve(auth.currentUser);
    return new Promise(function (resolve) {
      var unsubscribe = auth.onAuthStateChanged(function (user) { unsubscribe(); resolve(user); }, function () { unsubscribe(); resolve(null); });
    });
  }

  async function getIdToken(forceRefresh) {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) return '';
      return await fbUser.getIdToken(!!forceRefresh);
    } catch (e) {
      return '';
    }
  }

  async function getCurrentUser() {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) { cacheActiveUser(null); return null; }
      var res = await BatchNotes.Api.request('/auth/me');
      if (res.ok && res.user) {
        return cacheActiveUser(Object.assign({ uid: res.user.id }, res.user));
      }
      if (res.status === 0) {
        return cacheActiveUser(profileFor(fbUser));
      }
      cacheActiveUser(null);
      return null;
    } catch (error) {
      BatchNotes.AuthRuntimeError = error;
      return null;
    }
  }

  async function registerWithEmail(payload) {
    try {
      if (!auth) throw (BatchNotes.FirebaseInitError || new Error('Firebase Auth is unavailable.'));
      var fullName = String(payload.fullName || '').trim();
      var email = String(payload.email || '').trim();
      var studentId = String(payload.studentId || '').trim();
      var section = String(payload.section || '').trim();
      var validationError = validateStudentDetails(fullName, studentId, section);
      if (validationError) return { ok: false, error: validationError };
      if (!email) return { ok: false, error: 'Please enter your email address.' };
      if (!payload.password || String(payload.password).length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };

      var credential = await auth.createUserWithEmailAndPassword(email, payload.password);
      try {
        await credential.user.updateProfile({ displayName: fullName });
        var res = await BatchNotes.Api.request('/auth/me', {
          method: 'PUT',
          body: JSON.stringify({ fullName: fullName, studentId: studentId, section: section })
        });
        if (!res.ok) {
          await credential.user.delete().catch(function () {});
          return { ok: false, error: res.error };
        }
        var user = cacheActiveUser(Object.assign({ uid: res.user.id }, res.user));
        return { ok: true, user: user, needsProfileCompletion: false };
      } catch (innerErr) {
        await credential.user.delete().catch(function () {});
        throw innerErr;
      }
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }

  async function signInWithEmail(payload) {
    try {
      if (!auth) throw (BatchNotes.FirebaseInitError || new Error('Firebase Auth is unavailable.'));
      var email = String(payload.email || '').trim();
      if (!email || !payload.password) return { ok: false, error: 'Enter both your email and password.' };
      await auth.signInWithEmailAndPassword(email, payload.password);
      var user = await getCurrentUser();
      if (!user) return { ok: false, error: 'Signed in, but could not load your profile from the server.' };
      return { ok: true, user: user, needsProfileCompletion: needsProfileCompletion(user) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }

  async function signInWithGoogle() {
    try {
      if (!auth || !global.firebase) throw (BatchNotes.FirebaseInitError || new Error('Firebase Auth is unavailable.'));
      var provider = new global.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await auth.signInWithPopup(provider);
      var user = await getCurrentUser();
      if (!user) return { ok: false, error: 'Signed in, but could not load your profile from the server.' };
      return { ok: true, user: user, needsProfileCompletion: needsProfileCompletion(user) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }

  async function completeStudentProfile(payload) {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) return { ok: false, error: 'Your session expired. Please sign in again.' };
      var studentId = String(payload.studentId || '').trim();
      var section = String(payload.section || '').trim();
      var validationError = validateStudentDetails(null, studentId, section);
      if (validationError) return { ok: false, error: validationError };
      var fallbackName = fbUser.displayName || (fbUser.email || 'Student').split('@')[0];
      var res = await BatchNotes.Api.request('/auth/me', {
        method: 'PUT',
        body: JSON.stringify({ fullName: fallbackName, studentId: studentId, section: section })
      });
      if (!res.ok) return { ok: false, error: res.error };
      var user = cacheActiveUser(Object.assign({ uid: res.user.id }, res.user));
      return { ok: true, user: user };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }

  async function updateProfile(payload) {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) return { ok: false, error: 'Please sign in again.' };
      var fullName = String(payload.fullName || '').trim();
      var studentId = String(payload.studentId || '').trim();
      var section = String(payload.section || '').trim();
      var validationError = validateStudentDetails(fullName, studentId, section);
      if (validationError) return { ok: false, error: validationError };
      if (fullName !== fbUser.displayName) await fbUser.updateProfile({ displayName: fullName });
      var res = await BatchNotes.Api.request('/auth/me', {
        method: 'PUT',
        body: JSON.stringify({ fullName: fullName, studentId: studentId, section: section })
      });
      if (!res.ok) return { ok: false, error: res.error };
      var user = cacheActiveUser(Object.assign({ uid: res.user.id }, res.user));
      return { ok: true, user: user };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }

  async function signOut() {
    try { if (auth) await auth.signOut(); } finally {
      cacheActiveUser(null);
      global.location.href = 'index.html';
    }
  }

  async function requireAuth() {
    var user = await getCurrentUser();
    if (!user) { global.location.href = 'index.html'; return null; }
    if (needsProfileCompletion(user)) { global.location.href = 'complete-profile.html'; return null; }
    return user;
  }

  async function redirectIfAuthenticated() {
    var user = await getCurrentUser();
    if (!user) return false;
    global.location.href = needsProfileCompletion(user) ? 'complete-profile.html' : 'dashboard.html';
    return true;
  }

  BatchNotes.Auth = {
    getCurrentUser: getCurrentUser,
    getIdToken: getIdToken,
    needsProfileCompletion: needsProfileCompletion,
    registerWithEmail: registerWithEmail,
    signInWithEmail: signInWithEmail,
    signInWithGoogle: signInWithGoogle,
    completeStudentProfile: completeStudentProfile,
    updateProfile: updateProfile,
    signOut: signOut,
    requireAuth: requireAuth,
    redirectIfAuthenticated: redirectIfAuthenticated
  };
})(window);
