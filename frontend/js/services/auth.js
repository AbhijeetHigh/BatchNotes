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
      'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase Authentication.'
    };
    return messages[error && error.code] || (error && error.message) || 'Authentication failed. Please try again.';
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
  async function getCurrentUser() {
    var fbUser = await currentFirebaseUser();
    if (!fbUser) { global.localStorage.removeItem(ACTIVE_KEY); return null; }
    var user = profileFor(fbUser); saveProfile(user); return user;
  }
  async function registerWithEmail(payload) {
    try {
      var credential = await auth.createUserWithEmailAndPassword(payload.email.trim(), payload.password);
      await credential.user.updateProfile({ displayName: payload.fullName.trim() });
      var user = saveProfile({
        id: credential.user.uid, uid: credential.user.uid,
        fullName: payload.fullName.trim(), studentId: payload.studentId.trim(),
        section: payload.section, email: credential.user.email, provider: 'password',
        profileCompleted: true, createdAt: new Date().toISOString()
      });
      return { ok: true, user: user, needsProfileCompletion: false };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function signInWithEmail(payload) {
    try {
      var credential = await auth.signInWithEmailAndPassword(payload.email.trim(), payload.password);
      var user = profileFor(credential.user); saveProfile(user);
      return { ok: true, user: user, needsProfileCompletion: needsProfileCompletion(user) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function signInWithGoogle() {
    try {
      var provider = new global.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      var credential = await auth.signInWithPopup(provider);
      var user = profileFor(credential.user); saveProfile(user);
      return { ok: true, user: user, needsProfileCompletion: needsProfileCompletion(user) };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function completeGoogleProfile(payload) {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) return { ok: false, error: 'Your session expired. Please sign in again.' };
      var user = profileFor(fbUser);
      user.studentId = payload.studentId.trim(); user.section = payload.section;
      user.profileCompleted = true; user.updatedAt = new Date().toISOString();
      saveProfile(user); return { ok: true, user: user };
    } catch (error) { return { ok: false, error: errorMessage(error) }; }
  }
  async function updateProfile(payload) {
    try {
      var fbUser = await currentFirebaseUser();
      if (!fbUser) return { ok: false, error: 'Please sign in again.' };
      if (payload.fullName && payload.fullName.trim() !== fbUser.displayName) await fbUser.updateProfile({ displayName: payload.fullName.trim() });
      var user = Object.assign({}, profileFor(fbUser), {
        fullName: payload.fullName.trim(), studentId: payload.studentId.trim(),
        section: payload.section, profileCompleted: true, updatedAt: new Date().toISOString()
      });
      saveProfile(user); return { ok: true, user: user };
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
    signInWithGoogle: signInWithGoogle, completeGoogleProfile: completeGoogleProfile,
    updateProfile: updateProfile, signOut: signOut,
    requireAuth: requireAuth, redirectIfAuthenticated: redirectIfAuthenticated
  };
})(window);
