# Security Specification (Write-Once Public Dropbox)

## 1. Data Invariants
1. **No Login Required, Zero Client Reads**: Visitors can submit `/submissions/{submissionId}` without authentication, while `get`, `list`, `update`, and `delete` are strictly `false` for all client SDKs so no submitted PII is ever exposed.
2. **Initial State Integrity**: Newly created submissions MUST have `status == 'new'`, `consentGiven == true`, `createdAt == request.time`, and `updatedAt == request.time`.
3. **Strict Field & Size Validation**: Unknown keys (both top-level and inside `answers`) are rejected via `hasOnly()`. All strings enforce bounded `.size()` limits matching `firebase-blueprint.json`.
4. **ID Hardening**: Document IDs MUST match `^[a-zA-Z0-9_-]{16,128}$`.
