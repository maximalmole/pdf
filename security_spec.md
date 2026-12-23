# Security Spec — Lunaider PDF Editor (Firestore Rules)

## 1. Data Invariants
1. **Default-Deny Safety Net**: All paths are denied unless explicitly matched.
2. **Owner/Admin Bootstrap**: Only the verified owner email (`tiendacerrada029@gmail.com` with `email_verified == true`) can manage `/allowedUsers` or list `/users`.
3. **AllowedUser Integrity**:
   - Document ID (`emailHash`) must be a 64-char lowercase hex SHA-256 string (`^[a-f0-9]{64}$`).
   - `email` must be a valid lowercase email string (5–254 chars).
   - `addedBy` must strictly equal `request.auth.uid`.
   - `createdAt` must strictly equal `request.time`.
   - No shadow fields allowed (`hasAll` + `hasOnly`).
   - Non-admin users can only `get` their own allowlist doc (`resource.data.email == request.auth.token.email.lower()` or `resource == null` on hash check), never `list`, `create`, `update`, or `delete`.
4. **UserSession Integrity**:
   - Document ID (`userId`) must strictly equal `request.auth.uid` and match `isValidId()`.
   - `uid` in payload must equal `request.auth.uid` and remain immutable on update.
   - `createdAt` must equal `request.time` on create and remain immutable on update.
   - `lastLoginAt` must equal `request.time` on both create and update.
   - PII isolation: no email/phone/address stored in `/users/{userId}`, and reads are restricted to owner or admin.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/allowedUsers/{hash}`
2. Unauthenticated write on `/users/{uid}`
3. Email spoofing: `email == 'tiendacerrada029@gmail.com'` with `email_verified == false` writing `/allowedUsers/{hash}`
4. Non-admin user calling `list` on `/allowedUsers`
5. Non-admin user reading another user's `/allowedUsers/{otherHash}`
6. Non-admin user creating `/allowedUsers/{hash}` to self-authorize
7. Admin creating `/allowedUsers/{hash}` with shadow field `{ isSuperAdmin: true }`
8. Admin creating `/allowedUsers/{hash}` with invalid document ID (`../../bad!`)
9. Admin creating `/allowedUsers/{hash}` with forged `createdAt` timestamp (not `request.time`)
10. User creating `/users/{otherUid}` (identity spoofing)
11. User updating `/users/{uid}` with mutated `createdAt` or `uid` (immutable field attack)
12. User creating `/users/{uid}` with oversized `displayName` (> 120 chars)
