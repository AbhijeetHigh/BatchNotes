/** Firebase Authentication + temporary browser-local student profiles. */
(function (global) {
  'use strict';
  var BatchNotes = (global.BatchNotes = global.BatchNotes || {});
  var PROFILE_KEY = 'batchnotes_profiles_v1';
  var ACTIVE_KEY = 'batchnotes_current_user_v1';
  var auth = BatchNotes.FirebaseAuth;

  function profiles() {
    try { return JSON.parse(global.localStorage.getItem(PROFILE_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function saveProfile(profile) {
    var all = profiles(); all[profile.id] = profile;
    global.localStorage.setItem(PROFILE_KEY, JSON.stringify(all));
    global.localStorage.setItem(ACTIVE_KEY, JSON.stringify(profile));
    return profile;
  }
  function cachedUser() {
    try { return JSON.parse(global.localStorage.getItem(ACTIVE_KEY) || 'null'); }
    catch (e) { return null; }
  }
  function profileFor(firebaseUser) {
    if (!firebaseUser) return null;
    var existing = profiles()[firebaseUser.uid] || {};
    return Object.assign({}, existing, {
      id: firebaseUser.uid,
      uid: firebaseUser.uid,
      fullName: existing.fullName || firebaseUser.displayName || (firebaseUser.email || 'student').split('@')[0],
      email: firebaseUser.email || existing.email || '',
      provider: firebaseUser.providerData && firebaseUser.providerData.some(function (p) { return p.providerId === 'google.com'; }) ? 'google' : (existing.provider || 'password')
    });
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
  function validateStudentDetails(studentId, section, currentUid) {
    var cleanId = String(studentId || '').trim();
    var cleanSection = String(section || '').trim();
    if (cleanId.length < 3) return 'Please enter a valid Student ID (at least 3 characters).';
    if (BatchNotes.Config.SECTIONS.indexOf(cleanSection) === -1) return 'Please select a valid section (CSE 1 to CSE 5).';
    var all = profiles();
    var duplicate = Object.keys(all).some(function (uid) {
      return uid !== currentUid && String(all[uid].studentId || '').trim().toLowerCase() === cleanId.toLowerCase();
    });
    if (duplicate) return 'This Student ID is already saved in this browser. Please check the ID.';
    return '';
  }
  function needsProfileCompletion(user) {
    return !!user && (!user.studentId || BatchNotes.Config.SECTIONS.indexOf(user.section) === -1);
  }
  function currentFirebaseUser() {
    if (!auth) return Promise.reject(BatchNotes.FirebaseInitError || new Error('Firebase Auth is unavailable.'));
    if (auth.currentUser) return Promise.resolve(auth.currentUser);
    return new Promise(function (resolve) {
      var unsubscribe = auth.onAuthStateChanged(function (user) { unsubscribe(); resolve(user); }, function () { unsubscribe(); resolve(null); });
    });
  }
  async function syncWithBackend(user) {
    if (!BatchNotes.Api || !user) return { ok: true, synced: false };
    var res = await BatchNotes.Api.request('/auth/firebase-sync', {
      method: 'POST',
      body: JSON.stringify({
        fullName: user.fullName || '',
        email: user.email || '',
        studentId: user.studentId || '',
        section: user.section || ''
      })
    });
    if (res.ok && res.user) {
      var merged = Object.assign({}, user, res.user, { uid: user.uid || res.user.id });
      saveProfile(merged);
      return { ok: true, synced: true, user: merged };
    }
    return res;
  }

  async function hydrateFromBackend(user) {
    if (!BatchNotes.Api || !user) return user;
    var res = await BatchNotes.Api.request('/auth/me');
    if (res.ok && res.user) {
      var merged = Object.assign({}, user, {
        fullName: user.fullName || res.user.fullName,
        studentId: user.studentId || res.user.studentId || '',
        section: user.section || res.user.section || '',
        profileCompleted: Boolean(user.profileCompleted || res.user.profileCompleted)
      });
      saveProfile(merged);
      return merged;
    }
    return user;
  }

  async function getCurrentUser() {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) { global.localStorage.removeItem(ACTIVE_KEY); return null; }
      var user = profileFor(fbUser);
      if (needsProfileCompletion(user)) {
        user = await hydrateFromBackend(user);
      }
      saveProfile(user);
      return user;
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
      if (fullName.length < 2) return { ok: false, error: 'Please enter your full name.' };
      var validationError = validateStudentDetails(studentId, section, '');
      if (validationError) return { ok: false, error: validationError };
      if (!email) return { ok: false, error: 'Please enter your email address.' };
      if (!payload.password || String(payload.password).length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
      var credential = await auth.createUserWithEmailAndPassword(email, payload.password);
      await credential.user.updateProfile({ displayName: fullName });
      var user = saveProfile({
        id: credential.user.uid, uid: credential.user.uid,
        fullName: fullName, studentId: studentId,
        section: section, email: credential.user.email, provider: 'password',
        profileCompleted: true, createdAt: new Date().toISOString()
      });
      var syncRes = await syncWithBackend(user);
      if (syncRes && syncRes.status === 409) return { ok: false, error: syncRes.error };
      return { ok: true, user: (syncRes && syncRes.user) || user, needsProfileCompletion: false };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function signInWithEmail(payload) {
    try {
      if (!auth) throw (BatchNotes.FirebaseInitError || new Error('Firebase Auth is unavailable.'));
      var email = String(payload.email || '').trim();
      if (!email || !payload.password) return { ok: false, error: 'Enter both your email and password.' };
      var credential = await auth.signInWithEmailAndPassword(email, payload.password);
      var user = profileFor(credential.user);
      if (needsProfileCompletion(user)) user = await hydrateFromBackend(user);
      saveProfile(user);
      return { ok: true, user: user, needsProfileCompletion: needsProfileCompletion(user) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function signInWithGoogle() {
    try {
      if (!auth || !global.firebase) throw (BatchNotes.FirebaseInitError || new Error('Firebase Auth is unavailable.'));
      var provider = new global.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      var credential = await auth.signInWithPopup(provider);
      var user = profileFor(credential.user);
      if (needsProfileCompletion(user)) user = await hydrateFromBackend(user);
      saveProfile(user);
      return { ok: true, user: user, needsProfileCompletion: needsProfileCompletion(user) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function completeStudentProfile(payload) {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) return { ok: false, error: 'Your session expired. Please sign in again.' };
      var studentId = String(payload.studentId || '').trim();
      var section = String(payload.section || '').trim();
      var validationError = validateStudentDetails(studentId, section, fbUser.uid);
      if (validationError) return { ok: false, error: validationError };
      var user = profileFor(fbUser);
      user.studentId = studentId; user.section = section;
      user.profileCompleted = true; user.updatedAt = new Date().toISOString();
      saveProfile(user);
      var syncRes = await syncWithBackend(user);
      if (syncRes && syncRes.status === 409) return { ok: false, error: syncRes.error };
      return { ok: true, user: (syncRes && syncRes.user) || user, backendSynced: Boolean(syncRes && syncRes.synced) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function updateProfile(payload) {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) return { ok: false, error: 'Please sign in again.' };
      var fullName = String(payload.fullName || '').trim();
      var studentId = String(payload.studentId || '').trim();
      var section = String(payload.section || '').trim();
      if (fullName.length < 2) return { ok: false, error: 'Please enter your full name.' };
      var validationError = validateStudentDetails(studentId, section, fbUser.uid);
      if (validationError) return { ok: false, error: validationError };
      if (fullName !== fbUser.displayName) await fbUser.updateProfile({ displayName: fullName });
      var user = Object.assign({}, profileFor(fbUser), {
        fullName: fullName, studentId: studentId,
        section: section, profileCompleted: true, updatedAt: new Date().toISOString()
      });
      saveProfile(user);
      var syncRes = await syncWithBackend(user);
      if (syncRes && syncRes.status === 409) return { ok: false, error: syncRes.error };
      return { ok: true, user: (syncRes && syncRes.user) || user, backendSynced: Boolean(syncRes && syncRes.synced) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function signOut() {
    try { if (auth) await auth.signOut(); } finally {
      global.localStorage.removeItem(ACTIVE_KEY); global.location.href = 'index.html';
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
    getCurrentUser: getCurrentUser, getCachedUser: cachedUser,
    needsProfileCompletion: needsProfileCompletion,
    registerWithEmail: registerWithEmail, signInWithEmail: signInWithEmail,
    signInWithGoogle: signInWithGoogle, completeStudentProfile: completeStudentProfile,
    completeGoogleProfile: completeStudentProfile,
    updateProfile: updateProfile, signOut: signOut,
    requireAuth: requireAuth, redirectIfAuthenticated: redirectIfAuthenticated
  };
})(window);
