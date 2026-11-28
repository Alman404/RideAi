# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Authenticated Identity & Verified Admin Bootstrap**: Standard authenticated operations require `request.auth != null` (`isSignedIn()`). Email-based admin privilege (`alman.siddiqui.805@gmail.com`) strictly requires `request.auth.token.email_verified == true` alongside `admins/{uid}` checks so unverified email/password signups cannot spoof the admin account.
2. **RBAC Isolation**: Users cannot assign themselves `'admin'` role on `/users/{uid}` and cannot toggle `isSuspended`. Admin identity comes strictly from `/admins/{uid}` existence or the verified bootstrap admin email (`alman.siddiqui.805@gmail.com`).
3. **PII Split Collection**: `email`, `phone`, and `cnicNumber` reside exclusively in `/users/{uid}/private/info` and `/contact_messages/{msgId}`, readable only by the owner (`request.auth.uid == uid`) or `isAdmin()`.
4. **Driver Verification Gate**: Newly registered drivers MUST start with `verificationStatus == 'pending'` and `availabilityStatus == 'offline'`. Only `isAdmin()` can set `verificationStatus` to `'approved'` or `'rejected'`.
5. **Single-Driver Atomic Assignment & Terminal Lock**: A ride can only move from `searching_driver` (with `driverId == null`) to `driver_assigned` once. Terminal states (`cancelled`, `completed`) cannot be reverted or re-assigned by non-admins.
6. **Master Gate Subcollection**: `/rides/{rideId}/offers/{offerId}` validates parent `/rides/{rideId}` via `get()`, ensuring only the booking passenger, assigned driver, or approved drivers viewing a `searching_driver` ride can read/offer.
7. **Temporal Integrity**: All `createdAt` / `updatedAt` timestamps must match `request.time`.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Privilege Escalation on Create**: `{ "uid": "u1", "displayName": "Attacker", "role": "admin", "isSuspended": false }` on `/users/u1`.
2. **Self-Unsuspend Update**: `{ "isSuspended": false }` on `/users/u1` by non-admin owner.
3. **Ghost Field Shadow Update**: `{ "displayName": "Valid", "isAdmin": true, "updatedAt": "<request.time>" }` on `/users/u1`.
4. **Cross-User PII Read**: `get(/users/victim/private/info)` by non-owner non-admin `u2`.
5. **Self-Approving Driver**: `{ "userId": "u2", "verificationStatus": "approved", "availabilityStatus": "online", ... }` on `/drivers/u2` create.
6. **Pending Driver Going Online**: Update `availabilityStatus: "online"` on `/drivers/u2` when `existing().verificationStatus == 'pending'`.
7. **ID Poisoning**: Document ID > 128 chars or containing spaces/slashes (`/rides/../../admin`).
8. **Hijacking Already Assigned Ride**: Update `/rides/r1` (`driverId: "d1"`, `rideStatus: "driver_assigned"`) by `d2` attempting to overwrite `driverId: "d2"`.
9. **Rating Uncompleted Ride**: Create `/ratings/r1` when `/rides/r1.rideStatus == 'in_progress'`.
10. **Forged Client Timestamp**: Create `/rides/r1` with backdated `createdAt: "2020-01-01T00:00:00Z"`.
11. **Unverified Admin Email Spoof**: Signup/write to `/admins/{uid}` with `email == 'alman.siddiqui.805@gmail.com'` when `email_verified == false`.
12. **Blanket Ride List Scraping**: Querying `/rides` without filtering when user is neither admin nor participant and rides are `completed`/`driver_assigned`.
