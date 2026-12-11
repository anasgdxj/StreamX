# StreamX Firestore Access Policy

## Authority boundary

The active StreamX application uses the PostgreSQL-backed API as its sole authority for users, roles, subscriptions, payments, catalog records, media-source records, devices, watch history, notifications, and audit logs.

The active UI obtains application data through `/api/v1/*`. Firebase Authentication is used to obtain and verify identity tokens; it is not an authorization database. The legacy client Firestore service is not part of the active application data path.

## Rules

`firestore.rules` intentionally applies a default-deny policy:

- Anonymous clients may only read the fixed `test/connection` document used by the Firebase connectivity probe.
- All other document reads and writes are denied, including for authenticated users.
- No Firestore document grants an administrator role, subscription, payment status, entitlement, or media access.
- PostgreSQL RBAC and the API are the only application authorization path.

## Deployment requirement

Updating `firestore.rules` in GitHub does not publish the rules to Firebase automatically. Publish the file to the StreamX Firebase project through the Firebase Console or an explicitly configured Firebase CLI deployment.

After publishing, verify:
1. A read of `test/connection` succeeds.
2. Reads of `users/{uid}`, `admins/{uid}`, `media_sources/{id}`, `subscriptions/{id}`, and catalog collections are denied, including for a signed-in user.
3. Every attempted Firestore write is denied.

Do not re-enable legacy collection permissions without an explicit architecture review and tests. Never hard-code an owner email into Firestore rules; administrator identity and grants belong to PostgreSQL RBAC.
