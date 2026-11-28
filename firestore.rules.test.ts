// Security Verification Matrix (Phase 0 & Phase 5 Dirty Dozen checks for Ride AI Firestore Rules)
export interface SecurityTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  reason: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Reject role=admin self-registration on /users/{uid}',
    collectionPath: '/users/attacker1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidUserProfile and allow create restrict role to passenger or driver.',
  },
  {
    id: 2,
    name: 'Reject non-admin toggling isSuspended on /users/{uid}',
    collectionPath: '/users/attacker1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'affectedKeys().hasOnly([displayName, updatedAt]) blocks isSuspended mutation.',
  },
  {
    id: 3,
    name: 'Reject shadow ghost field (e.g. isVerified) on /users/{uid}',
    collectionPath: '/users/attacker1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Strict hasOnly schema gate rejects unrecognized keys.',
  },
  {
    id: 4,
    name: 'Reject cross-user PII read on /users/{victim}/private/info',
    collectionPath: '/users/victim1/private/info',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'Private PII sub-document requires request.auth.uid == userId || isAdmin().',
  },
  {
    id: 5,
    name: 'Reject driver self-approval on /drivers/{uid} create',
    collectionPath: '/drivers/driverAttacker',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Create enforces verificationStatus == pending and availabilityStatus == offline.',
  },
  {
    id: 6,
    name: 'Reject pending driver switching availabilityStatus to online',
    collectionPath: '/drivers/driverPending',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Only approved drivers or admins may set availabilityStatus online/busy.',
  },
  {
    id: 7,
    name: 'Reject oversized/malformed path ID (>128 chars or invalid characters)',
    collectionPath: '/rides/' + 'x'.repeat(130),
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId enforces size <= 128 and ^[a-zA-Z0-9_\\-]+$.',
  },
  {
    id: 8,
    name: 'Reject second driver overwriting driverId on assigned ride',
    collectionPath: '/rides/rideAssigned1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'DriverClaim requires existing().rideStatus == searching_driver && existing().driverId == null.',
  },
  {
    id: 9,
    name: 'Reject rating creation before ride reaches completed state',
    collectionPath: '/ratings/rideActive1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Rating create verifies parent rideStatus == completed via get().',
  },
  {
    id: 10,
    name: 'Reject client-spoofed createdAt timestamp on ride create',
    collectionPath: '/rides/rideFakeTime',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Temporal integrity requires incoming().createdAt == request.time.',
  },
  {
    id: 11,
    name: 'Reject unverified email spoof on /admins/{uid} create',
    collectionPath: '/admins/spoofAdmin',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isAdmin() requires request.auth.token.email_verified == true when matching bootstrap email.',
  },
  {
    id: 12,
    name: 'Reject unauthenticated or unfiltered listing of /rides',
    collectionPath: '/rides',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'allow list requires isSignedIn() and participant/admin/searching scope.',
  },
];
