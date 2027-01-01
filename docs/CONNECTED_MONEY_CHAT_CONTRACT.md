# Connected Money, Ledger Types, Groups v3 & E2E Chat — API Contract 3.0.0

Status: implemented and tested (`test/connected-money.e2e-spec.ts`, 2027-01-01).
Base URL `/api/v1`. Envelope, auth, money format (minor units as integer
strings) and error shape are unchanged: see `API_CONTRACT.md` §1–4.

Migrations (apply in order, `prisma migrate deploy` does it):
`20270101120000_cashback_reimbursement_types`,
`20270101120100_connected_money_groups_chat` (**drops `ExpenseGroup.description`**),
`20270101120200_widen_encrypted_columns`,
`20270101130000_paid_for_money_given` (additive).

---

## 1. Personal ledger

### 1.1 Transaction types

| type | money | accounts | notes |
|---|---|---|---|
| `EXPENSE` | out | `sourceAccountId` | may carry `expectedReimbursementMinor` (≤ amount) |
| `INCOME` | in | `destinationAccountId` | |
| `TRANSFER` | move | both | |
| `REFUND` | in | `destinationAccountId` | `relatedTransactionId` = the expense (optional) |
| `REIMBURSEMENT` | in | `destinationAccountId` | someone paid you back (employer, friend, group). `relatedTransactionId` optional. Counts against the expense's category. |
| `CASHBACK` | in | `destinationAccountId` | reward for a purchase. `relatedTransactionId` optional. Income-type category. |
| `ADJUSTMENT` | — | — | **retired**: `POST` returns 422 `ADJUSTMENTS_RETIRED`. Old rows still list and delete. Don't offer it in the UI. |

`payee` is required for EXPENSE/INCOME (unchanged). For REIMBURSEMENT/CASHBACK it's optional but the UI should ask "Who paid you?".

New transaction view fields (all minor-unit strings or null):

```
reimbursedMinor            // EXPENSE: sum of REIMBURSEMENT rows pointing at it
cashbackMinor              // EXPENSE: sum of CASHBACK rows pointing at it
refundedMinor              // refunds + reimbursements (unchanged name)
expectedReimbursementMinor // EXPENSE: what you expect back
pendingReimbursementMinor  // expected − reimbursed, ≥ 0 ("₹600 still to come back")
netCostMinor               // amount − refunds − reimbursements (cashback excluded: it's its own inflow)
entryGroupId               // rows of one multi-payment entry share this
sharedOrigin               // non-null when Artha recorded it from a group/friend split:
  { kind: 'SHARED_EXPENSE' | 'SETTLEMENT', sharedExpenseId, settlementId,
    groupId, groupName, counterpartyName, yourShareMinor }
source                     // 'MANUAL' | 'SYSTEM' (SYSTEM = auto-recorded)
```

Deleting an expense that has refunds/reimbursements/cashback pointing at it → 409 (delete those first).

### 1.2 Multi-payment entry (part cash, part UPI…)

`POST /transactions` with `payments` (2–5 parts) instead of one account:

```json
{
  "clientTransactionId": "uuid", "type": "EXPENSE", "amountMinor": "120000",
  "occurredAt": "...", "categoryId": "...", "payee": "Croma", "note": "Headphones",
  "expectedReimbursementMinor": null,
  "payments": [
    { "accountId": "<cash>", "amountMinor": "20000", "paymentMethod": "CASH" },
    { "accountId": "<hdfc>", "amountMinor": "100000", "paymentMethod": "UPI", "paymentInstrumentId": null }
  ]
}
```

- Parts must add up to `amountMinor` and use different accounts, else 422 `INVALID_PAYMENTS`.
- Stored as one row per part (each account's balance stays exact) sharing `entryGroupId`. `GET /transactions/:id` returns `entryRows` (all parts).
- Editing payee/note/category/date on one part updates all parts. Deleting or restoring one part acts on the whole entry.
- UI: show an entry as **one card** ("₹1,200 · Cash ₹200 + HDFC UPI ₹1,000") by grouping list rows on `entryGroupId`.
- Only EXPENSE and INCOME support `payments`.

### 1.3 Opening balance: set once

- Account view has `openingBalanceLocked: boolean`.
- Given at creation → locked immediately. Created without one (e.g. the default Cash account) → can be set **once** with `PATCH /accounts/:id {openingBalanceMinor}`, then locked.
- Changing a locked value → 409 `OPENING_BALANCE_LOCKED` (resending the same value is fine).
- UI: after the one set, show the opening balance read-only with "To correct your balance, add an income or expense."

### 1.4 Accounts, cards, wallets (already existed)

Account types `CASH | BANK | WALLET | CREDIT_CARD | OTHER`. Cards are **payment
instruments under an account**: `GET/POST /accounts/:id/payment-instruments`,
`PATCH /accounts/:id/payment-instruments/:instrumentId`. Payment method rules per account type
(in `src/ledger/shared/payment-rules.ts`): CASH→CASH; WALLET→WALLET|UPI; BANK→UPI|DEBIT_CARD|BANK_TRANSFER|OTHER (required for expenses);
CREDIT_CARD→CREDIT_CARD|UPI|OTHER.

### 1.5 Search

`GET /transactions?search=` matches payee, note and category name, case-insensitive. Payee and note are encrypted at rest, so the server scans the newest 5,000 rows that match the other filters.

---

## 2. Connected money (group and friend splits → my tracker)

Cash-basis rules. Artha records **only money that really moved for you**:

| Event | What lands in your personal tracker |
|---|---|
| You paid a shared expense (group or friend) | `EXPENSE` for what **you paid** (₹1,000), `expectedReimbursementMinor` = paid − your share (₹800) |
| Someone pays you back (settlement) | `REIMBURSEMENT` rows linked to your open shared expenses, oldest first (extra amount is unlinked) |
| You pay someone back | `EXPENSE` to them ("Settled up in Goa"), category taken from what you owed |
| You owe but haven't paid | nothing yet (no cash moved) |
| Expense edited | the auto row is updated (amount, expected) |
| Expense deleted | auto row removed (kept with expectation cleared if money already came back) |
| Settlement reversed/rejected | auto rows for it removed on both sides |

Auto rows have `source: 'SYSTEM'` and `sharedOrigin`. A row the user linked by hand is never touched.

### 2.1 `myPayment` (optional on every money-moving call)

Accepted on `POST /shared-expenses`, `PATCH /shared-expenses/:id`, `POST /settlements`,
`POST /groups/:groupId/settlements`, `POST /balances/people/settle`, Smart Settle `POST /smart-settle/plans/:planId/payments`:

```json
"myPayment": {
  "record": true,               // false = don't put this in my tracker
  "accountId": "uuid",          // paid from (or received into); default: preference → default account → Cash
  "paymentInstrumentId": null,  // a card under that account
  "paymentMethod": "UPI",       // must fit the account type (see 1.4)
  "payee": "Fisherman's Wharf", // "to whom / where" (default: expense title or the person)
  "note": "Team dinner",        // optional
  "categoryId": null            // default: matches the group expense category
}
```

Validated **before** anything is written: a bad account returns 4xx and the group expense is not created. If the personal write fails afterwards (rare), the group record still stands and the item appears under "pending".

**Split-expense screen ("You paid" section):** when the current user is a payer, show *Paid from* (account chips: Cash / bank / wallet, plus a card picker for instruments), *Paid to / where* (payee), *Note*, and the toggle "Add to my expenses" (default on). When settling: "Paid from" / "Received into".

### 2.1a "Paid for someone" and "money given" (not a split)

`POST /shared-expenses` accepts `kind` (fixed after creation; default `SPLIT`). Works in DIRECT (friends) and GROUP context.

| kind | meaning | shape |
|---|---|---|
| `SPLIT` | a shared bill | as before |
| `PAID_FOR` | one person paid a bill for the others ("I paid ₹500 for Rahul's ticket", or "Rahul paid for me") | exactly **one payer**, who is **not** in `participants`; participants owe the whole amount (any split method among them) |
| `MONEY_GIVEN` | one person handed cash/UPI to the others, to be paid back ("I gave Rahul ₹500") | same shape as PAID_FOR |

A wrong shape returns 400 `INVALID_PAID_FOR`. Balances, settle-up, Smart Settle and payment requests treat these exactly like splits. Views carry `kind`.

Personal tracker:
- **Payer**: `EXPENSE` for the full amount with `expectedReimbursementMinor` = full amount; paying back → `REIMBURSEMENT` (net cost 0).
- **PAID_FOR participant**: nothing until they pay back, then `EXPENSE` (real spending).
- **MONEY_GIVEN receiver**: `INCOME` right away into the chosen/default account (their cash really went up; payee = the giver, note "… · to pay back <name>"); paying back → `EXPENSE`. It appears in `/personal-sync/pending` with `direction: 'IN'` when not recorded.
- `myPayment` applies to the actor's side: "Paid from" when they paid, "Received into" when they received money.

Example: "Rahul gave me ₹300", recorded by me:
```json
{ "context": "DIRECT", "counterpartyUserId": "<rahul>", "kind": "MONEY_GIVEN", "title": "Cash for auto",
  "totalAmountMinor": "30000", "currency": "INR", "splitMethod": "EQUAL",
  "payers": [{ "userId": "<rahul>", "paidAmountMinor": "30000" }], "participants": [{ "userId": "<me>" }],
  "myPayment": { "accountId": "<my cash>" } }
```

### 2.2 Preferences & pending

- `GET /personal-sync/preferences` → `{ autoRecord: boolean, defaultAccountId: string|null }`
- `PATCH /personal-sync/preferences` `{ autoRecord?, defaultAccountId? }`
- `GET /personal-sync/pending` → `{ items: [{ kind: 'SHARED_EXPENSE'|'SETTLEMENT', id, title, groupName, direction: 'OUT'|'IN', amountMinor, currency, occurredAt }] }`: money you moved that isn't in your tracker (auto-record off, or opted out).
- `POST /personal-sync/pending/record` `{ kind, id, payment?: MyPayment }` → records it, returns the new pending list.
- `POST /personal-sync/reconcile` (3/min): re-applies sync for everything since 2027-01-01; idempotent. Use for a "Fix my tracker" button.

Only activity created on or after **2027-01-01** syncs automatically. Older splits stay as they were.

---

## 3. Groups v3

- `description` **removed** from create/update/responses (sending it → 400).
- New `bannerUrl` (https URL or `data:image/(jpeg|png|webp);base64,...`, ≤ ~1.3 MB image) alongside `imageUrl` (DP). `bannerUrl` is omitted from `GET /groups` (the list) to keep it light; fetch `GET /groups/:id` for it.
- **Guests:** `POST /groups/:groupId/guests` now **requires** `displayName`, `email`, `phoneNumber` (`^\+?[0-9][0-9\s-]{6,20}$`). If that email (or a verified, discoverable phone) already belongs to an Artha user, they're added as a member directly: response `{ autoLinked: true, member, guest: null }`; otherwise `{ autoLinked: false, guest }`. When the guest later signs up and verifies that email/phone, they take over the guest's place and balances.
- **Join code** (short, shareable, no link needed):
  - `GET /groups/:groupId/join-code` → `{ invitationId, code: "K7QM-3RPX", rawCode: "K7QM3RPX", expiresAt, usesLeft }` (stable until rotated; 30 days, 200 uses; members with invite rights).
  - `POST /groups/:groupId/join-code/rotate` → new code, old one stops working.
  - Joining: `POST /invitations/preview {token: code}` then `POST /invitations/redeem {token: code}`. Codes are case-insensitive, with or without the dash. Alphabet excludes 0/O/1/I.
- Add friend as member: unchanged (`POST /groups/:groupId/members {userId}`).

---

## 4. Chat (end-to-end encrypted)

The server stores and relays **ciphertext only**. It never sees message text, media or keys in the clear.

### 4.1 Crypto (client, libsodium-compatible `tweetnacl`)

- **Device key:** on first chat use, `nacl.box.keyPair()` (X25519). Keep `secretKey` in secure storage (Keychain/Keystore; web: the encrypted IndexedDB shim). `POST /chat/devices { publicKey: base64(32 bytes) /*44 chars*/, label: "iPhone 15", platform: "ios"|"android"|"web" }` → `{ id, publicKey, label, platform, createdAt, lastSeenAt }`. Send `X-Chat-Device: <id>` on every chat call. Max 10 active devices; `DELETE /chat/devices/:id` revokes one.
- **Send:** `msgKey = random(32)`, `nonce = random(24)`, `ciphertext = secretbox(utf8(JSON(payload)), nonce, msgKey)`.
  For **every** device from `GET /chat/conversations/:id/devices` (this includes your own devices): `wn = random(24)`, `wrappedKey = box(msgKey, wn, device.publicKey, mySecretKey)`.
- **Receive:** `msgKey = box.open(key.wrappedKey, key.nonce, key.senderPublicKey, mySecretKey)`, then `secretbox.open(ciphertext, nonce, msgKey)`. If it fails, show "Couldn't decrypt this message".
- **Payload JSON** (inside the ciphertext, `v: 1`):
  - text: `{ v, t: "text", body }`
  - media: `{ v, t: "image"|"video"|"audio"|"file", mediaKey: b64(32), noncePrefix: b64(16), mime, name?, size, w?, h?, durationMs?, thumb?: "data:image/jpeg;base64,..." (≤ 8 KB), caption? }`

### 4.2 Conversations

- `GET /chat/conversations` → `{ conversations: [{ id, kind: 'GROUP'|'DIRECT', groupId, friendUserId, title, subtitle, avatarUrl, isArchived, lastSeq, lastReadSeq, clearedBeforeSeq, unreadCount, lastMessageAt, mutedUntil }] }`. Every group you're in has a chat.
- `POST /chat/direct { userId }` → `{ conversationId }` (accepted connections only, not blocked).
- `POST /chat/groups/:groupId` → `{ conversationId }`.
- `PATCH /chat/conversations/:id { mutedUntil: ISO | null }`, `POST /chat/conversations/:id/clear` (clears for you only).
- Archived group / ex-friend: history stays readable, sending → 403.

### 4.3 Messages

- `POST /chat/conversations/:id/messages` (60/min):
  ```json
  { "clientMessageId": "8-64 [A-Za-z0-9_-]", "kind": "TEXT|IMAGE|VIDEO|AUDIO|FILE",
    "ciphertext": "b64 ≤ 65,536 chars", "nonce": "b64 24 bytes",
    "replyToId": null, "mediaId": null,
    "keys": [{ "deviceId": "...", "wrappedKey": "b64", "nonce": "b64 24 bytes" }] }
  ```
  → `201 { message, replayed: false }`. Same `clientMessageId` again → the same message with `replayed: true`, so retries are safe.
  **409 `DEVICE_LIST_CHANGED`** with `{ devices: [...] }` when `keys` don't cover exactly the current devices: re-wrap for that list and resend (same clientMessageId).
- Message view: `{ id, conversationId, seq, cursor, senderId, senderDeviceId, clientMessageId, kind, ciphertext, nonce, key: { wrappedKey, nonce, senderPublicKey } | null, replyToId, mediaId, deleted, createdAt }`. `seq` is gapless per conversation; `cursor` is global.
- `GET /chat/conversations/:id/messages?beforeSeq=&limit=` → older pages (`{ messages, hasMore }`), newest last.
- `DELETE /chat/messages/:messageId`: sender only, within 48 h, deletes for everyone (ciphertext and keys are wiped).
- `POST /chat/messages/:messageId/report { reason: SPAM|ABUSE|FRAUD|OTHER, evidence? }`: `evidence` is the decrypted text, which the reporter chooses to reveal.
- `POST /chat/conversations/:id/read { seq }`: read receipt (a `READ` event for the others).

### 4.4 Sync (long-poll, one loop for all chats)

`GET /chat/sync?cursor=<last cursor>&waitMs=25000` returns as soon as anything new arrives for this device (or empty after `waitMs`):

```json
{ "cursor": "1234", "messages": [ ... ], "events": [{ "conversationId", "kind": "MESSAGE_DELETED|READ|MEMBERS_CHANGED", "actorId", "messageId", "seq", "cursor", "createdAt" }], "hasMore": false }
```

Loop: store `cursor` durably **after** saving messages; if `hasMore`, call again immediately. On app foreground call with `waitMs=0`. Network error: back off 1s → 2s → 5s → 15s. Run only while the chat tab or app is in foreground (no push yet).

### 4.5 Media (encrypted chunks)

1. Encrypt: `mediaKey = random(32)`, `noncePrefix = random(16)`; split plaintext into 768 KiB (786,432 B) chunks; chunk *i* → `secretbox(chunk, noncePrefix ‖ uint64BE(i), mediaKey)` (16 bytes bigger).
2. `POST /chat/media { conversationId, kind, sizeBytes: <total encrypted bytes>, chunkCount }` → `{ mediaId, storage: 'db'|'s3', chunkSize, uploadUrls: string[] | null }`.
3. Upload each chunk: s3 → `PUT uploadUrls[i]` raw bytes; db → `PUT /chat/media/:mediaId/chunks/:i { data: base64 }`.
4. `POST /chat/media/:mediaId/complete`, then send the message with `mediaId` and the media payload.
5. Download: `GET /chat/media/:mediaId` → `{ kind, sizeBytes, chunkCount, chunkSize, storage, downloadUrls | null }`. Then s3 → GET the URLs; db → `GET /chat/media/:mediaId/chunks/:i` → `{ index, data: base64 }`. Decrypt each chunk.

Limits: image 15 MB, audio 16 MB, file 25 MB, video 64 MB. Client should downscale images (≤ 1600 px, JPEG 0.8) and compress video before encrypting. Unfinished uploads are deleted after 24 h.

Server env for S3-compatible storage (optional): `CHAT_S3_ENDPOINT`, `CHAT_S3_REGION`, `CHAT_S3_BUCKET`, `CHAT_S3_ACCESS_KEY_ID`, `CHAT_S3_SECRET_ACCESS_KEY`. Without them chunks live in Postgres.

### 4.6 Limits & abuse controls

Per-route rate limits (devices 10/min, send 60/min, sync 120/min, read 120/min, report 10/min, media 30/min, chunk 240/min). Direct chat needs an accepted connection, and blocking stops it. Group chat follows live group membership. Removed members stop receiving messages immediately (the device list changes).
