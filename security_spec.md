# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Identity Integrity**: Every document in `/submissions/{submissionId}` MUST have `ownerId == request.auth.uid`, `ownerEmail == request.auth.token.email`, and `request.auth.token.email_verified == true`.
2. **Initial State Integrity**: Newly created submissions MUST have `status == 'new'`, `consentGiven == true`, `createdAt == request.time`, and `updatedAt == request.time`.
3. **Immutable Ownership & Provenance**: After creation, `ownerId`, `ownerEmail`, `reference`, `consentGiven`, `consentVersion`, and `createdAt` can NEVER be changed.
4. **Terminal State Locking**: Once a submission reaches `'accepted'` or `'declined'`, non-admin users cannot update it, and even admins cannot modify immutable provenance fields (`ownerId`, `createdAt`, `reference`).
5. **PII Isolation**: Only the submission owner (`existing().ownerId == request.auth.uid`) or verified administrator (`isAdmin()`) can `get` or `list` submissions. All list queries are gated by `resource.data.ownerId == request.auth.uid || isAdmin()`.
6. **Admin Isolation**: `/admins/{adminId}` is never client-writable; only the owner of the admin record or verified admin can read it.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Create**: Create `/submissions/req_1234567890abcdef` with `request.auth == null`.
2. **Unverified Email Create**: Create submission with `request.auth.token.email_verified == false`.
3. **Identity Spoofing**: Create submission with `ownerId: "victim-uid"` when `request.auth.uid == "attacker-uid"`.
4. **Shadow / Ghost Field**: Create submission including an extra field `isAdminApproved: true`.
5. **State Shortcutting on Create**: Create submission with `status: "accepted"`.
6. **Client-Forged Timestamp**: Create submission with `createdAt` set to a past client timestamp instead of `request.time`.
7. **ID Poisoning**: Create `/submissions/` with a 300-character ID or invalid characters (`foo$bar`).
8. **Payload Exhaustion ("Denial of Wallet")**: Create submission with `description` exceeding 4,000 characters or `answers` containing disallowed keys.
9. **Cross-User PII Read**: Read (`get` or `list`) another user's `/submissions/{id}` when not admin.
10. **Email Spoof Admin Escalation**: Sign in with matching admin email string where `email_verified == false` and attempt to list all submissions or change `status`.
11. **Non-Admin Status Tampering**: Owner attempts to `update` their own submission's `status` from `'new'` to `'accepted'`.
12. **Terminal State / Immutable Field Mutation**: Owner attempts to update `description` after `status == 'accepted'`, or attempts to change `ownerId` / `createdAt`.
