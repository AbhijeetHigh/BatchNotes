# Age Policy & Consent Decision Record

- **Chosen `MIN_AGE`:** `16` (self-declared; no date of birth collected)
- **Decision Date:** `2026-12-15`
- **Single Source of Truth Constants:**
  - Backend: `MIN_AGE = 16` in `backend/app/config.py` (configurable via `MIN_AGE` environment variable)
  - Frontend: `MIN_AGE` in `frontend/src/lib/agePolicy.ts` (configurable via `NEXT_PUBLIC_MIN_AGE`, mirrored cleanly at runtime via `/api/v1/auth/me` `minAge`)
- **Review Deadline:** **1 April 2027**

---

## 1. Why `MIN_AGE = 16` Was Chosen

BatchNotes serves first-year MAKAUT B.Tech engineering students at campus (sections `CSE 1–5` and allied departments). Incoming first-year college students in India routinely enter university at ages 16–18. Setting `MIN_AGE = 16` allows first-year classmates who are 16 or 17 to participate in collaborative syllabus notes under a mandatory self-declaration gate while explicitly excluding users under 16 and keeping date of birth uncollected.

To avoid lock-in, each user's confirmed threshold is persisted as an integer (`age_confirmed_min`) alongside `age_confirmed_at` and `policy_version_accepted`. Raising `MIN_AGE` later (for example to `18`) requires changing a single configuration constant (`MIN_AGE`), which immediately re-triggers the blocking confirmation screen (`AgeConsentGate`) on the next login for any user whose stored `age_confirmed_min` is below the new threshold.

---

## 2. Known Legal Risk (India DPDP Act)

- **16–17 Year Olds Are Children Under the DPDP Act:** Under India's Digital Personal Data Protection (DPDP) Act, individuals under the age of 18 (including ages 16 and 17) are legally defined as children.
- **Effective Date of Consent Rules:** The DPDP Act children's verifiable parental consent provisions take effect on **13 May 2027**.
- **Self-Declaration Is Not Verifiable Parental Consent:** BatchNotes' unchecked confirmation checkbox (*"I confirm I am {MIN_AGE} or older and have read the Privacy Policy"*) is a self-declaration only. BatchNotes does **not** verify date of birth, does **not** obtain verifiable parental consent, and makes **no claim of compliance** with the DPDP Act's children's provisions.
- **Privacy Policy Disclosure:** The age section of `/privacy` explicitly marks `TODO_LEGAL_REVIEW` until legal counsel reviews the age threshold and consent posture.

---

## 3. Baseline Protections Applied Regardless of Age

Because 16–17 year old students are treated as potentially underage users:
1. **No Tracking, Profiling, or Ads:** BatchNotes collects zero date-of-birth records, embeds zero third-party analytics SDKs, sets zero cross-site tracking cookies, performs zero behavioural profiling, and serves zero targeted advertising. Admin usage counters (`/api/v1/admin/stats`) compute aggregate platform totals only.
2. **Minor-Safe Display & Moderation:** Shared note views (`/library`, `/dashboard`, `/subjects`, `/ai-desk`, PDF watermarks) and the moderation queue (`/admin/moderation`, `/api/v1/notes`, `/api/v1/admin/moderation`) do not publicly display user full names or email addresses. Email addresses appear only in the self-owned profile and audited admin user-detail inspection (`/admin/users`).
3. **Underage Account Removal:** Any discovered or reported account belonging to a user under `MIN_AGE` can be immediately deleted along with uploaded PDFs and reports via self-service deletion, maintainer email request (`/account-deletion`), or admin deletion (`/admin/users`).

---

## 4. Mandatory Action Before 1 April 2027

Maintainers must complete legal review and decide **by 1 April 2027** (ahead of the **13 May 2027** DPDP Act commencement date) between:
1. **Option A — Raise `MIN_AGE` to `18`:** Change `MIN_AGE` to `18` (`NEXT_PUBLIC_MIN_AGE=18` + `MIN_AGE=18`). Existing users with `age_confirmed_min < 18` will automatically be blocked by `AgeConsentGate` on next login until they confirm `18+` or delete their accounts.
2. **Option B — Implement Verifiable Parental Consent:** Design and ship a DPDP-compliant verifiable parental/guardian consent flow for users under 18 before 13 May 2027.
