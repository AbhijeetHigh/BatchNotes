# Firebase Authentication Integration Update

## Fixed
- Set the Netlify publish directory to `frontend/` in `netlify.toml`.
- Removed obsolete root-level duplicate HTML pages that contained the old Google prototype and were not the canonical frontend.
- Confirmed all nine frontend pages load Firebase App/Auth compat SDK before the application services.
- Added the missing `frontend/js/services/api.js` transport so `data.js` has a defined `BatchNotes.Api` adapter and backend failures are handled without an undefined-object crash.
- Improved Firebase error messages, student profile validation, and local duplicate Student ID checks.
- Updated outdated onboarding and architecture copy to reflect the actual Firebase/local-profile state.
- Removed local backend runtime JSON data and compiled Java output from the package. These files can contain user-specific data or generated artifacts and should not be committed.

## Current boundary
Firebase Authentication is active for frontend identity. Student ID and section remain in browser `localStorage`. The Java backend still requires its own legacy session token and does not yet verify Firebase ID tokens. The new API adapter intentionally does not misrepresent Firebase ID tokens as Java session tokens. Notes, uploads, downloads, and AI backend actions therefore need a separate Firebase-to-Java authorization integration phase.

## Checks performed
- JavaScript syntax check (`node --check`) across all frontend JS files.
- Java 21 compilation of backend source and test files.
- `BackendSelfTest`: all assertions passed.
- Checked local HTML asset references and script loading order across all frontend pages.
- Live Firebase popup/account creation cannot be verified from this offline source inspection; test it on localhost and the deployed HTTPS domain after enabling the Firebase providers and authorized domains.
