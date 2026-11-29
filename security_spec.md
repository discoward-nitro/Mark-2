# SENTINEL Firestore Security Specification

## 1. Data Invariants
1. **Strict Owner Isolation**: Every collection sits under `/users/{userId}` and contains an `ownerId` matching both `{userId}` and `request.auth.uid`. Cross-user reads, lists, writes, or deletes are always denied.
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Parent Integrity (Master Gate)**: Every subcollection write (`memories`, `conversations`, `settings`) verifies the parent `/users/{userId}` workspace exists. Every message write verifies the parent `/users/{userId}/conversations/{conversationId}` exists and `incoming().conversationId == conversationId`.
4. **Zero Shadow Fields & Strict Bounds**: Every create enforces `hasAll` + `hasOnly`, strict types, `.size()` bounds on every string, allowlisted enums, and `isValidId()` on single-document path IDs.
5. **Temporal & Ownership Immutability**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on both create and update. `ownerId` is immutable.
6. **Zero PII Storage**: No email, phone, address, password, or credential fields exist in Firestore documents.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Reading `/users/alice/memories/m1` with `auth == null`.
2. **Cross-Tenant Read**: User `bob` reading `/users/alice/memories/m1`.
3. **Identity Spoofing on Create**: User `alice` creating `/users/alice/memories/m1` with `ownerId: "bob"`.
4. **Unverified Email Write**: User `alice` (`email_verified: false`) creating a memory.
5. **Shadow / Ghost Field Injection**: Creating a memory with extra field `isAdmin: true`.
6. **ID Poisoning**: Creating `/users/alice/memories/<200-char-invalid-id>` or special chars `../bad`.
7. **Denial-of-Wallet Oversized String**: Creating a memory with `content` > 500 characters.
8. **Invalid Enum Injection**: Creating a memory with `category: "passwords"` or `source: "hacked"`.
9. **Client Timestamp Forgery**: Creating a memory with a backdated client timestamp instead of `request.time`.
10. **Immutable Field Tampering**: Updating a memory's `ownerId` or `createdAt`.
11. **Orphaned Message Write**: Creating `/users/alice/conversations/nonexistent/messages/msg1` without an existing parent conversation, or with mismatched `conversationId`.
12. **Blanket List Scraping**: User `bob` listing `/users/alice/memories` (must be blocked by `resource.data.ownerId == request.auth.uid`).
