# StreamX Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Role & Privilege Isolation**: No user can assign themselves `admin` or `moderator` in `/users/{uid}` or `/admins/{uid}`. Admin access requires either a verified bootstrapped owner email (`anasgdxj1@gmail.com` with `email_verified == true`) or an existing `/admins/{uid}` document.
2. **Subscription Integrity**: Non-admin users cannot flip `subscriptionStatus` to `'active'` or create a `/subscriptions/{subId}` record without atomically consuming a real, active `/activation_codes/{codeHash}` in the same Firestore batch (`existsAfter` / `getAfter` enforcement).
3. **Stream URL Protection**: Licensed HLS/DASH URLs in `/media_sources/{sourceId}` cannot be listed by non-admins and cannot be read unless `isAdmin()`, `isFreePreview == true`, or the user has an active, non-expired subscription.
4. **PII Isolation**: User profiles (`/users/{uid}`), devices, watch history, favorites, and notifications are readable and writable only by the authenticated owner or an admin.
5. **Immutable Audit Trail**: `/audit_logs/{logId}` entries are append-only for admins and cannot be updated or deleted.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation on Create**: `POST /users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Self-Subscription Spoofing on Update**: `PATCH /users/{uid}` changing `subscriptionStatus: "active"` without atomic batch code redemption. Expected: `PERMISSION_DENIED`.
3. **Shadow Field Injection**: `PATCH /users/{uid}` including extra field `isVipBypass: true`. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Admin Spoof**: Token with `email: "anasgdxj1@gmail.com"` and `email_verified: false` accessing `/admins`. Expected: `PERMISSION_DENIED`.
5. **Non-Admin Listing Protected Stream Sources**: `LIST /media_sources` as standard subscriber. Expected: `PERMISSION_DENIED`.
6. **Free User Reading Paid Stream Source**: `GET /media_sources/{paidId}` as user with `subscriptionStatus: "none"`. Expected: `PERMISSION_DENIED`.
7. **Activation Code Enumeration**: `LIST /activation_codes` as non-admin user. Expected: `PERMISSION_DENIED`.
8. **Activation Code Replay Attack**: Redeeming an already `'redeemed'` `/activation_codes/{codeHash}`. Expected: `PERMISSION_DENIED`.
9. **Orphaned Code Redemption (No Subscription Created)**: Updating `/activation_codes/{codeHash}` to `'redeemed'` without creating matching `/subscriptions/{subId}` in same batch. Expected: `PERMISSION_DENIED`.
10. **Cross-User PII Read**: `GET /users/{otherUid}/devices/{devId}` as another user. Expected: `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Creating a `/users/{uid}/favorites/{itemId}` with backdated `createdAt != request.time`. Expected: `PERMISSION_DENIED`.
12. **Audit Log Tampering**: `DELETE /audit_logs/{logId}` or `PATCH /audit_logs/{logId}` even by an admin. Expected: `PERMISSION_DENIED`.
