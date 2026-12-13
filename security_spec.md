# Security Specification (Public Submissions + Verified Admin Panel)

## 1. Data Invariants
1. **No Login Required for Public Submissions**: Visitors can submit `/submissions/{submissionId}` without authentication, while `get`, `list`, `update`, and `delete` remain blocked for non-admin clients so submitted PII is never exposed publicly.
2. **Verified Admin-Only Reads & Triage**: Only authenticated Google users with `request.auth.token.email_verified == true` matching an authorized admin email (`dominikphotofficial.lt@gmail.com`, `dev@dominikphotofficial.lt`) can `get`, `list`, `update` (`status`, `adminNotes`, `updatedAt` only), or `delete` submissions.
3. **Initial State Integrity**: Newly created submissions MUST have `status == 'new'`, no `adminNotes` key, `consentGiven == true`, `createdAt == request.time`, and `updatedAt == request.time`.
4. **Update Integrity**: Admin updates MUST preserve `createdAt == existing().createdAt`, enforce `updatedAt == request.time`, validate the full document blueprint via `isValidSubmission(incoming())`, and restrict changes via `affectedKeys().hasOnly(['status', 'adminNotes', 'updatedAt'])`.
5. **Strict Field & Size Validation**: Unknown keys (both top-level and inside `answers`) are rejected via `hasOnly()`. All strings enforce bounded `.size()` limits matching `firebase-blueprint.json`.
6. **ID Hardening**: Document IDs MUST match `^[a-zA-Z0-9_-]{16,128}$`.
