/**
 * Phase 0 Security TDD Test Suite for SENTINEL Firestore Rules.
 * Verifies all "Dirty Dozen" adversarial payloads return PERMISSION_DENIED.
 * Run with Firebase Emulator Suite (`@firebase/rules-unit-testing`) when testing locally.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read of private memory',
    operation: 'get',
    path: '/users/alice/memories/mem_1',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-tenant read by another signed-in user',
    operation: 'get',
    path: '/users/alice/memories/mem_1',
    auth: { uid: 'bob', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Identity spoofing via mismatched ownerId on create',
    operation: 'create',
    path: '/users/alice/memories/mem_2',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'bob',
      content: 'Likes black coffee',
      category: 'preference',
      source: 'manual',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Write attempted with unverified email token',
    operation: 'create',
    path: '/users/alice/memories/mem_3',
    auth: { uid: 'alice', email_verified: false },
    payload: {
      ownerId: 'alice',
      content: 'Unverified write',
      category: 'fact',
      source: 'manual',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field injection (extra isAdmin field)',
    operation: 'create',
    path: '/users/alice/memories/mem_4',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'alice',
      content: 'Likes ramen',
      category: 'preference',
      source: 'manual',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path ID poisoning with oversized/invalid characters',
    operation: 'create',
    path: `/users/alice/memories/${'a'.repeat(150)}`,
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'alice',
      content: 'Bad doc id',
      category: 'other',
      source: 'manual',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Denial-of-wallet oversized memory content (> 500 chars)',
    operation: 'create',
    path: '/users/alice/memories/mem_5',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'alice',
      content: 'x'.repeat(600),
      category: 'fact',
      source: 'manual',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid category enum value',
    operation: 'create',
    path: '/users/alice/memories/mem_6',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'alice',
      content: 'Valid text',
      category: 'credentials',
      source: 'manual',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Forged client timestamp instead of serverTimestamp()',
    operation: 'create',
    path: '/users/alice/memories/mem_7',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'alice',
      content: 'Backdated memory',
      category: 'fact',
      source: 'manual',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Tampering with immutable ownerId on update',
    operation: 'update',
    path: '/users/alice/memories/mem_1',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'bob',
      content: 'Hijacked',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Orphaned message referencing non-existent parent conversation',
    operation: 'create',
    path: '/users/alice/conversations/ghost_conv/messages/msg_1',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      ownerId: 'alice',
      conversationId: 'other_conv',
      role: 'user',
      content: 'Orphan message',
      modelUsed: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-user list scraping on memories collection',
    operation: 'list',
    path: '/users/alice/memories',
    auth: { uid: 'bob', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
