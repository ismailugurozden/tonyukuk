# Firestore Security Specification — Sentinels of Tonyukuk

## 1. Data Invariants
1. **Default Deny**: All unspecified document paths deny reads and writes.
2. **Owner-Only Private Profiles (`/players/{userId}`)**:
   - `get` is restricted to the authenticated owner where `request.auth.uid == userId` and `isValidId(userId)`.
   - `create`, `update`, and `delete` require an authenticated, email-verified owner (`isVerifiedOwner(userId)` — `request.auth.uid == userId && request.auth.token.email_verified == true`). Owner-scoped `delete` is enabled solely for in-app account deletion compliance (Apple Guideline 5.1.1(v) & Google Play Data Safety via `deleteCloudAccountAndData`).
   - `list` is strictly denied on `/players/{userId}` to prevent scraping; cross-user `get` and `delete` are strictly denied.
   - Zero PII (no email, phone, or address) is stored in Firestore.
   - `uid` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
   - `weaponSkins` map strictly allows only the 7 known weapon keys and only the 4 valid Neo-Göktürk skin IDs.
3. **Public Split Collection (`/leaderboard/{userId}`)**:
   - Zero PII: contains only `uid`, `callsign`, `rankedPoints`, `xp`, `matchesWon`, `totalElims`, `favoriteSkin`, `isPublic`, `createdAt`, `updatedAt`.
   - `get` allows the signed-in owner OR any caller when `resource != null && resource.data.isPublic == true`.
   - `list` explicitly enforces `resource.data.isPublic == true`.
   - `create`, `update`, and `delete` require an authenticated, email-verified owner (`isVerifiedOwner(userId)` and `isValidId(userId)`), exact schema key allowlists (`hasAll` + `hasOnly`), bounded numeric ranges, and server timestamps (`request.time`).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Rejected)
1. **Identity Spoofing on Create**: User A attempts to create `/players/userB` with `uid: "userB"`.
2. **UID Field Mismatch**: User A creates `/players/userA` with `uid: "userB"`.
3. **Shadow / Ghost Field Injection**: User A creates `/players/userA` with extra field `isAdmin: true`.
4. **Unverified Email Write**: Authenticated user with `email_verified: false` writes or deletes `/players/userA`.
5. **Immutable Field Tampering**: User A updates `/players/userA` changing `createdAt` or `uid`.
6. **Client Timestamp Forgery**: User A creates `/players/userA` with a backdated client timestamp (`createdAt != request.time`).
7. **Resource Poisoning (Oversized ID)**: User A writes `/players/aaa...200chars` violating `isValidId`.
8. **String Size Exhaustion**: User A writes `callsign` longer than 24 characters (`"A".repeat(120)`).
9. **Numeric Out-of-Bounds / Type Poisoning**: User A updates `rankedPoints: 999999` or `rankedPoints: "9999"`.
10. **Invalid Enum / Skin Map Poisoning**: User A writes `weaponSkins: { mpt76x: "hacked_skin" }` or an unknown 8th key.
11. **Cross-User Profile Read/Delete (Privacy Leak & Tamper)**: User A attempts `get`, `list`, or `delete` on `/players/userB`.
12. **Private Leaderboard Hide / Cross-User Tamper**: User A sets `isPublic: false` on `/leaderboard/userA`, or updates/deletes `/leaderboard/userB`.
