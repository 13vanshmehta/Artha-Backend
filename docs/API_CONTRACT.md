# ARTHA PERSONAL EXPENSE TRACKER (PET) — API CONTRACT
**Version:** 1.2.0  
**Status:** Unified Single Source of Truth  
**Last Updated:** 2026-12-05  

This document serves as the binding API contract between Frontend and Backend engineering agents for Artha Personal Expense Tracker. All endpoints, request fields, response envelopes, and enums defined here are harmonized.

---

## 1. Global Standards & Envelopes

### Base URL
- Production: `https://api.artha.app/api/v1`
- Local / Development: `http://localhost:3000/api/v1` (Android Emulator: `http://10.0.2.2:3000/api/v1`)

### Headers
- `Authorization: Bearer <accessToken>` (Required for all protected endpoints)
- `Content-Type: application/json`

### Success Envelope
Every response adheres to the global NestJS `TransformInterceptor`:
```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "timestamp": "2026-11-15T15:30:00.000Z",
    "correlationId": "cor-12345"
  }
}
```

---

## 2. Common Enums

### TransactionType
- `EXPENSE`
- `INCOME`
- `TRANSFER`
- `REFUND`
- `ADJUSTMENT`

### AccountType
- `CASH`
- `BANK`
- `WALLET`
- `CREDIT_CARD`
- `OTHER`

### PaymentMethod
- `CASH`
- `UPI`
- `DEBIT_CARD`
- `CREDIT_CARD`
- `BANK_TRANSFER`
- `WALLET`
- `OTHER`

### Payment method rules by account type
The account the money moves through (source for EXPENSE/TRANSFER, destination for INCOME/REFUND) decides which methods are valid. Every `AccountView` carries these as `paymentMethods: { allowed, default, supportsInstruments }`, so the client never hard-codes them.

| Account type | Allowed | Default when omitted |
| :--- | :--- | :--- |
| `CASH` | `CASH` | `CASH` |
| `WALLET` | `WALLET`, `UPI` | `WALLET` |
| `BANK` | `UPI`, `DEBIT_CARD`, `BANK_TRANSFER`, `OTHER` | none — **required for EXPENSE** (`PAYMENT_METHOD_REQUIRED`), optional otherwise |
| `CREDIT_CARD` | `CREDIT_CARD`, `UPI`, `OTHER` | `CREDIT_CARD` |
| `OTHER` | any | none |

UI guidance: hide the method picker for CASH and WALLET; for BANK / CREDIT_CARD show the account's `paymentInstruments` first, then the `allowed` generic methods.

### AdjustmentDirection
- `INCREASE`
- `DECREASE`

### Named Periods (Period)
- `TODAY`, `YESTERDAY`, `LAST_3_DAYS`, `THIS_WEEK`, `LAST_7_DAYS`, `THIS_MONTH`, `LAST_MONTH`, `LAST_30_DAYS`, `THIS_QUARTER`, `THIS_HALF_YEAR`, `THIS_YEAR`, `THIS_FINANCIAL_YEAR`, `CUSTOM`

---

## 3. Endpoints

### 3.1 Accounts
- `GET /accounts?includeArchived=`: Returns `{ accounts: AccountView[] }` (creates a default Cash account on first use).
- `POST /accounts`: `{ name, type, institution?, currency?, openingBalanceMinor? (or initialBalanceMinor?), isDefault? }` -> `{ account: AccountView }`. At most 50 active accounts (`LIMIT_REACHED`).
- `GET /accounts/:id`, `PATCH /accounts/:id` (`name`, `type`, `institution` (null clears), `openingBalanceMinor`, `isDefault`, `isArchived:false`), `DELETE /accounts/:id` (archive; history kept).
  - `isDefault: false` is ignored on a non-default account and rejected on the default one (`DEFAULT_ACCOUNT_REQUIRED`).
  - Changing `type` is rejected while the account has instruments the new type does not allow.
- `AccountView`: `{ id, name, type, institution, currency, openingBalanceMinor, currentBalanceMinor, isDefault, isArchived, paymentMethods: { allowed, default, supportsInstruments }, paymentInstruments: PaymentInstrumentView[], createdAt, updatedAt }`
  - `institution` is the bank or provider, e.g. `"HDFC Bank"`, `"Amazon Pay"`, `"Google Pay"`.

### 3.1a Payment instruments (user-defined ways to pay, per account)
For BANK, CREDIT_CARD, WALLET and OTHER accounts (not CASH: `INSTRUMENTS_NOT_SUPPORTED`).
- `GET /accounts/:id/payment-instruments?includeArchived=` -> `{ paymentInstruments: PaymentInstrumentView[] }`
- `POST /accounts/:id/payment-instruments`: `{ method, label }` -> `{ paymentInstrument }`. `method` must be in the account's `allowed`. Label unique per account (`PAYMENT_INSTRUMENT_NAME_TAKEN`). Max 20 per account.
- `PATCH /accounts/:id/payment-instruments/:instrumentId`: `{ label?, method? }`
- `DELETE /accounts/:id/payment-instruments/:instrumentId`: archive (past entries keep it; it cannot be used again: `PAYMENT_INSTRUMENT_ARCHIVED`).
- `PaymentInstrumentView`: `{ id, accountId, method, label, isArchived, createdAt }`

### 3.2 Categories
Built-in defaults are deliberately broad. EXPENSE: Food & Dining, Transport, Shopping, Bills & Utilities, Other. INCOME: Salary, Freelance, Investments, Gift, Other. Users add their own.
- `GET /categories?type=&includeArchived=`: Returns `{ categories: CategoryView[] }` — built-in + the user's own, minus anything the user archived/hid.
- `POST /categories`: `{ name, type, icon?, color? }` -> `{ category: CategoryView }`. Max 100 active custom categories.
- `DELETE /categories/:id`: removes it from **this user's** pickers. Custom → archived; built-in → hidden for this user only. History and analytics keep it either way. (Long-press ✕ in the UI.)
- `PATCH /categories/:id`: custom: `name`, `icon`, `color`, `sortOrder`, `isArchived:false`. Built-in: only `{ isArchived: false }` (show again); anything else → `SYSTEM_CATEGORY_READ_ONLY`.
- `CategoryView`: `{ id, name, type, icon, color, isSystem, isCustom, systemKey, isArchived, isHidden, sortOrder }`

### 3.3 Transactions
- `GET /transactions/recent`: Returns `{ days: [{ date, label, items }] }` for 3 calendar days (Today, Yesterday, 2 Days Ago) in the user's timezone.
- `GET /transactions`: Cursor pagination, text search (`search`), and filters: `type`, `categoryIds`, `accountIds` (source OR destination; single-value aliases `accountId` / `sourceAccountId` / `destinationAccountId`), `paymentMethods` (alias `paymentMethod`), `paymentInstrumentIds`, `minAmount`, `maxAmount`, `period` / `from` / `to`, `sort` (`NEWEST`, `OLDEST`, `HIGHEST_AMOUNT`, `LOWEST_AMOUNT`), `cursor`, `limit`.
- `TransactionView` adds `paymentInstrumentId` and `paymentInstrument: { id, label, method, isArchived } | null`.
- `POST /transactions`:
  - `clientTransactionId`: string (unique client UUID for idempotency replay detection)
  - `type`: `TransactionType`
  - `amountMinor`: string / integer (paise) OR `amount`: number
  - `occurredAt`: ISO-8601 string
  - `sourceAccountId`: string (required for EXPENSE, TRANSFER; forbidden for others)
  - `destinationAccountId`: string (required for INCOME, TRANSFER, REFUND; forbidden for others)
  - `accountId`: string (required for ADJUSTMENT; forbidden for others)
  - `direction`: `INCREASE` | `DECREASE` (required for ADJUSTMENT; forbidden for others)
  - `categoryId`: string (required for EXPENSE, INCOME; forbidden for TRANSFER, ADJUSTMENT)
  - `paymentMethod`: `PaymentMethod` — validated against the paying/receiving account (see §2 rules); filled in for CASH/WALLET/CREDIT_CARD; required for an EXPENSE from a BANK. Forbidden for ADJUSTMENT.
  - `paymentInstrumentId`: string (optional) — an instrument on that same account; sets `paymentMethod` (`PAYMENT_INSTRUMENT_MISMATCH` if it disagrees or belongs to another account).
  - `payee`: string — **required for EXPENSE** ("Paid to") **and INCOME** ("Received from") → `PAYEE_REQUIRED`; optional for TRANSFER, REFUND (merchant that refunded), ADJUSTMENT.
  - `note`: string (optional for EXPENSE, INCOME, TRANSFER, REFUND; required reason for ADJUSTMENT)
  - `reason`: string (optional alias for note)
  - `relatedTransactionId`: string (**required** for REFUND) — the EXPENSE being refunded. The amount is not capped (a refund may be partial or more than was paid), the refund cannot be dated before the expense (`REFUND_BEFORE_EXPENSE`, 422; an expense also cannot be moved after its first refund), and the refund inherits its category so category spending is netted.
  - Every transaction response carries `refundOf` (REFUND: `{id, payee, amountMinor, occurredAt, isDeleted}` of the expense) and `refundedMinor` / `refundableMinor` (EXPENSE: refunded so far / not yet refunded, floored at 0 and informational only; `null` for other types).
  - `category`: string (optional) — category *name*, used only when `categoryId` is absent; must exactly (case-insensitively) match one of the user's active categories of the right type, otherwise `CATEGORY_NOT_FOUND`. The server never guesses.
  - Legacy aliases still accepted and validated like their canonical fields (canonical wins when both are sent): `amount` (major units, ≤ 2 dp), `incurredAt`, `merchant`, `notes`, `originalTransactionId`, `adjustmentDirection`, and `accountId` as the single account of EXPENSE/TRANSFER (source) or INCOME/REFUND (destination).
- **Which type to use** (the modal's tabs):
  - EXPENSE — money left you to someone else. TRANSFER — money moved between two of *your* accounts (cash → bank deposit, bank → wallet top-up); it is never income or spending. REFUND — money came back for an earlier expense (link it with `relatedTransactionId`). ADJUSTMENT — correct an account's balance to match reality (reason required). INCOME — money earned or received.
- **Where money back counts** (`/summary`, `/home`, spend goal, `/ledger/insights`): a REFUND or REIMBURSEMENT linked to an expense reduces spending on the **expense's** date and category, up to what the whole purchase cost (all parts of a multi-account entry together). Anything beyond that counts on the date received. Example: ₹1,349 spent on 27 Dec and ₹1,500 paid back on 2 Jan gives December −₹1,349 and January −₹151. Unlinked money back counts on the date received. `refundsMinor`, `netSpendingMinor` and `netFlowMinor` all follow this rule. Account balances, transaction lists and `transactionCount` keep the real cash dates.
- CASHBACK sent with an expense category is saved without a category. Money can come back for an expense whose category was archived since.
- `GET /transactions/:id`: Fetch single transaction.
- `PATCH /transactions/:id`: Update editable fields. `payments` (EXPENSE/INCOME, 1–5 parts) replaces how the whole entry was paid; one part makes it a single-account transaction. `INVALID_PAYMENTS` if the parts do not add up, or the row was recorded from a group. Changing an expense's category also moves its refunds and reimbursements that were in the old category.
- `DELETE /transactions/:id`: Soft-delete transaction (reverses account balance effect).
- `POST /transactions/:id/restore`: Restores soft-deleted transaction (Undo flow).

### 3.4 Home Dashboard
- `GET /home?currency=INR`: Everything the Overview needs in one call:
  - `month`: `{ from, to, incomeMinor, expenseMinor, refundsMinor, netSpendingMinor, netFlowMinor, transferVolumeMinor, transactionCount, savingsRatePercent }` — `savingsRatePercent` is net flow ÷ income (may be negative), `null` with no income.
  - `pace`: `{ daysElapsed, daysInMonth, averageDailySpendMinor, projectedMonthSpendMinor }`
  - `lastMonthToDate`: `{ from, to, incomeMinor, netSpendingMinor, spendingChangePercent }` — same days of last month; change is signed, `null` when last month had no spending.
  - `todaySpending`: `{ expenseMinor, refundsMinor, netSpendingMinor, transactionCount }`
  - `topExpenseCategories`: `CategoryBreakdownView[]` (top 5)
  - `topPayees`: `[{ payee, expenseMinor, transactionCount }]` (top 3 this month; `expenseMinor` is net of what came back)
  - `recentTransactions`: `TransactionView[]` (latest 5)
  - `accounts`: `AccountView[]`
  - `balances`: `{ totalMinor, assetsMinor, liabilitiesMinor, byType: [{ type, balanceMinor, accountCount }] }` — liabilities = money owed on accounts below zero (credit cards).
  - `totalBalanceMinor`: string (same as `balances.totalMinor`)

### 3.5 Analytics & Insights
- `GET /summary`: Returns totals, breakdown, series, and average daily spend for requested period or from/to dates.

---

### 3.6 Error codes added in 1.2.0
`PAYEE_REQUIRED`, `PAYMENT_METHOD_REQUIRED`, `PAYMENT_METHOD_NOT_ALLOWED` (details.allowed), `PAYMENT_INSTRUMENT_NOT_FOUND`, `PAYMENT_INSTRUMENT_MISMATCH`, `PAYMENT_INSTRUMENT_ARCHIVED`, `PAYMENT_INSTRUMENT_NAME_TAKEN`, `INSTRUMENTS_NOT_SUPPORTED`, `DEFAULT_ACCOUNT_REQUIRED`, `LIMIT_REACHED`. Field-level codes carry `details.field` so the form can highlight it.

---

## 4. Money Representation & Financial Calculations
- All monetary amounts in database and over the wire are base-10 strings of integer minor units (paise for INR). Example: ₹500.25 -> `"50025"`.
- Never routed through floating-point IEEE-754 numbers in network payloads.
- Client utility `frontend/src/utils/money.ts`:
  - `decimalInputToPaiseMinor(input)`: User decimal currency input -> string paise
  - `paiseMinorToDecimal(minor)`: String paise -> decimal for charts
  - `formatPaise(minor, options)`: Formats string paise -> localized display currency string (e.g. `"₹500.25"`)
  - `comparePaise(a, b)`: BigInt amount comparison
  - `addPaise(...amounts)`: Safe summation
  - `subPaise(a, b)`: Safe subtraction

---

## 5. Mock Data Replacement Mapping Table

| Legacy Mock Source | Replacement Endpoint / Architecture | Target Client Service | Status |
| :--- | :--- | :--- | :--- |
| `src/mock/transactions.mock.ts` | `GET /transactions/recent`, `GET /transactions`, `POST /transactions` | `src/api/transactions.ts` | **Fully Replaced** |
| `src/mock/categories.mock.ts` | `GET /categories`, `POST /categories` | `src/api/categories.ts` | **Fully Replaced** |
| `src/mock/insights.mock.ts` | `GET /home`, `GET /summary` | `src/api/home.ts`, `src/api/analytics.ts` | **Fully Replaced** |
| `src/data/mockData.ts` | `GET /home`, `GET /transactions/recent`, `GET /accounts` | Cleaned up & Removed | **Fully Removed** |
| Hardcoded balances (₹120k / ₹35.5k) | Real user balances from `GET /home` & `GET /accounts` | Sourced from `totalBalanceMinor` | **Fully Replaced** |



---

## 6. Release 2: Social Identity, Mutual Connections, Groups & Collaborative Expense Tracker (Contract 2.0.0)

### 6.1 Release 2 Money & Currency Rules
- All monetary amounts remain `BIGINT` minor units in PostgreSQL and base-10 integer strings on the wire (`"50025"`).
- **ISO 4217 Currency Precision:** 0-decimal currencies (`JPY`, `KRW`, `VND`, etc.), 3-decimal currencies (`BHD`, `KWD`, `OMR`, `JOD`, `TND`, etc.), and 2-decimal default (`INR`, `USD`, `EUR`, etc.) are supported via `src/common/money/currency.ts`.
- **Deterministic Rounding:** All splits (`EQUAL`, `PERCENTAGE`, `SHARES`, `ADJUSTMENT`, `ITEMIZED`) use Hamilton largest-remainder allocation with tie-breaking by `participantKey` ascending (`u:<uuid>` or `g:<uuid>`).
- **Percentages:** Scaled by `10,000` (`100% = 1_000_000`, supporting up to 4 decimal places such as `33.3333% = 333333`), or passed as decimal strings/numbers via `percentage`.
- **Zero-Sum Ledger Invariant:** Every expense and settlement posts balanced entries to `CollaborativeLedgerEntry` such that `sum(deltaMinor) === 0` per currency and context.

### 6.2 Release 2 Enums
- `ConnectionStatus`: `PENDING`, `ACCEPTED`, `DECLINED`, `CANCELLED`
- `ConnectionRequestPolicy`: `EVERYONE`, `MUTUAL_CONNECTIONS`, `NOBODY`
- `ConnectionPolicy`: `CONNECTIONS_ONLY`, `ANYONE`
- `GroupRole`: `OWNER`, `ADMIN`, `MEMBER`
- `GroupCategory`: `TRIP`, `HOME`, `COUPLE`, `EVENT`, `PROJECT`, `FRIENDS`, `OTHER`
- `GroupMemberStatus`: `ACTIVE`, `LEFT`, `REMOVED`
- `InvitationChannel`: `IN_APP`, `LINK`, `EMAIL`, `PHONE`
- `InvitationStatus`: `PENDING`, `ACCEPTED`, `DECLINED`, `REVOKED`, `EXPIRED`
- `SharedExpenseContext`: `GROUP`, `DIRECT`
- `SplitMethod`: `EQUAL`, `EXACT`, `PERCENTAGE`, `SHARES`, `ADJUSTMENT`, `ITEMIZED`
- `AdditionalChargeAllocation`: `PROPORTIONAL`, `EQUAL`, `EXPLICIT`
- `SettlementStatus`: `COMPLETED`, `REVERSED`
- `RecurrenceFrequency`: `DAILY`, `WEEKLY`, `BIWEEKLY`, `MONTHLY`, `YEARLY`
- `RecurringStatus`: `ACTIVE`, `PAUSED`, `COMPLETED`, `INVALID`
- `PersonalLinkRole`: `OUTFLOW_PAID`, `PERSONAL_SHARE`, `SETTLEMENT_PAID`, `SETTLEMENT_RECEIVED`

### 6.3 Social Identity, Discovery, Connections & Blocks
All endpoints require `Authorization: Bearer <accessToken>`.

- `GET /users/username/availability?username=` -> `{ username, normalizedUsername, available }` (rate-limited 30/min)
- `PATCH /users/me/username` `{ username }` -> `{ id, username, normalizedUsername, usernameUpdatedAt }` (14-day cooldown after initial assignment; `USERNAME_TAKEN` 409, `USERNAME_RESERVED` 400)
- `GET /users/me/privacy` & `PATCH /users/me/privacy` -> `{ preferences }` (`discoverableByUsername`, `discoverableByDisplayName`, `discoverableByEmail`, `discoverableByPhone`, `connectionRequestPolicy`, `allowDirectExpensesFrom`)
- `GET /users/discover?query=&exactEmail=&exactPhone=&cursor=&limit=` -> `{ items, nextCursor, hasMore }` (excludes blocked users; email/phone require target opt-in; rate-limited 30/min)
- `GET /users/:identifier/profile` -> `{ profile }` (lookup by UUID or `@username`; never exposes email, phone, or personal finances; includes `connectionStatus`, `mutualConnectionCount`, `profileShareUrl`, `qrPayload`)
- `GET /connections?search=&cursor=&limit=` -> `{ items, nextCursor, hasMore }`
- `GET /connections/requests/incoming?cursor=&limit=` & `GET /connections/requests/outgoing?cursor=&limit=`
- `POST /connections/requests` `{ recipientId }` -> `{ connection, autoAccepted }` (simultaneous cross-requests auto-accept; rate-limited 20/min)
- `POST /connections/requests/:connectionId/accept` | `decline` | `cancel` -> `{ connection }`
- `DELETE /connections/:userId` -> `{ removed: true, userId }`
- `GET /blocks`, `POST /blocks` `{ userId, reason? }`, `DELETE /blocks/:userId`

### 6.4 Groups, Invitations & Guest Members
- `POST /groups` `{ name, description?, category?, imageUrl?, currency?, simplifyDebts?, allowMemberInvites?, allowMemberExpenseEdit? }` -> `{ group }`
- `GET /groups?includeArchived=` -> `{ groups }` (each with `myNetBalanceMinor`/`balanceDirection` in the **group currency only**, plus `balancesByCurrency`, `hasOtherCurrencyBalances`)
- `GET /groups/:groupId` -> `{ group }` (active members + unclaimed guests; `myRole`, `memberCount`, `totalSpendingMinor` in group currency, `spendingByCurrency`)
- `PATCH /groups/:groupId` `{ name?, description?, category?, imageUrl?, currency?, simplifyDebts?, allowMemberInvites?, allowMemberExpenseEdit?, version? }` -> `{ group }` (ADMIN/OWNER; `VERSION_CONFLICT` 409)
- `POST /groups/:groupId/members` `{ userId, role? }` -> `{ member }` (ADMIN/OWNER; OWNER required for ADMIN role)
- `PATCH /groups/:groupId/members/:userId/role` `{ role }` -> `{ member }` (OWNER only)
- `DELETE /groups/:groupId/members/:userId` -> `{ member }` (ADMIN/OWNER; blocked if `MEMBER_HAS_OUTSTANDING_BALANCE` 409)
- `POST /groups/:groupId/leave` -> `{ member }` (blocked for OWNER or if `MEMBER_HAS_OUTSTANDING_BALANCE` 409)
- `POST /groups/:groupId/transfer-ownership` `{ newOwnerUserId }` -> `{ member }` (OWNER only)
- `POST /groups/:groupId/archive` & `POST /groups/:groupId/restore` -> `{ group }` (OWNER only)
- `DELETE /groups/:groupId` -> `{ deleted, softDeleted, groupId }` (OWNER only; blocked if `GROUP_HAS_OUTSTANDING_BALANCES` 409; soft-deletes if expense history exists)
- `POST /groups/:groupId/invitations`, `GET /groups/:groupId/invitations`, `POST /groups/:groupId/invitations/:invitationId/revoke`
- `GET /invitations` -> `{ items }` (with `groupName`, `groupCategory`, `inviterName`; never `tokenHash`), `POST /invitations/:invitationId/accept`, `POST /invitations/:invitationId/decline`
- `POST /invitations/preview` `{ token }` -> `{ preview }` (read-only, never consumes a use; 30/min), `POST /invitations/redeem` `{ token }` (no use consumed when the caller is already an active member)
- `POST /groups/:groupId/guests` `{ displayName, email?, phoneNumber? }`, `GET /groups/:groupId/guests`, `POST /guests/:guestId/claim` `{ invitationToken? }` (requires verified email/phone match or bound invitation token; never merges on display name alone)

### 6.5 Shared Expenses, Balances, Debt Simplification & Settlements
- `POST /shared-expenses/preview` -> `{ preview }` (uses exact same Split Engine without DB writes)
- `POST /shared-expenses` & `POST /groups/:groupId/expenses` -> `{ expense, replayed }` (supports `Idempotency-Key` header or `idempotencyKey` body field; `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD` 409)
- `GET /shared-expenses?cursor=&limit=` & `GET /groups/:groupId/expenses?cursor=&limit=` -> `{ items, nextCursor, hasMore }`
- `GET /shared-expenses/:expenseId` -> `{ expense }`
- `PATCH /shared-expenses/:expenseId` -> `{ expense }` (supports optimistic `version` check; atomically reverses & replaces ledger entries)
- Expense responses include `groupName`, `createdByName`, `commentCount`, and `displayName` on every payer/split. A new expense's `currency` defaults to the group's currency.
- `POST /shared-expenses/duplicate-check` `{ groupId? | counterpartyUserId?, totalAmountMinor, currency?, expenseDate?, excludeExpenseId? }` -> `{ duplicates }` (same context, total and currency, ±1 day)
- `DELETE /shared-expenses/:expenseId` & `POST /shared-expenses/:expenseId/restore` & `POST /shared-expenses/:expenseId/duplicate`
- `GET /balances` -> `{ byCurrency, contexts }` (never mixes currencies)
- `GET /groups/:groupId/balances` -> `{ groupId, groupCurrency, simplifyDebts, memberNetBalances, rawBalances, simplifiedBalances, suggestedRepayments, stats, simplifyDebtsEnabled, currencies }`. `rawBalances` = pairwise debts from expenses netted per pair (`balances/pairwise-obligations.ts`). `simplifiedBalances` = artha-opt-v2 minimum payments (`balances/group-repayments.ts`). `suggestedRepayments` = whichever the group uses. `toUpiId` only for the viewer's own debts. The legacy `currencies` shape is kept.
- `GET /balances/people` -> `{ people, totalsByCurrency }`, `GET /balances/people/:counterpartyKey` -> `{ person }`: net per person across all groups (their `suggestedRepayments`) and direct balances; `upiId` only when you owe them (`balances/people-balances.service.ts`)
- `POST /balances/people/settle` `{ clientRequestId?, counterpartyKey, currency, expectedNetMinor, amountMinor?, paymentMethod?, settledAt?, notes? }` -> `{ direction, cashAmountMinor, offsetAmountMinor, isFullSettle, settlements, replayed }`: one transaction; full settle books cash plus bilateral zero-cash offsets; partial settle books same-direction contexts largest first; `BALANCE_CHANGED` 409, `NOTHING_TO_SETTLE` 400, `SETTLEMENT_EXCEEDS_BALANCE` 400
- `POST /groups/:groupId/balances/reconcile` -> `{ contextKey, reconciledCount, driftedCount }` (ADMIN/OWNER)
- `GET /friends/:userId/balances` -> `{ friendUserId, directPairKey, directBalances, sharedGroups }` (separates direct vs group balances without double-counting)
- `POST /settlements` & `POST /groups/:groupId/settlements` -> `{ settlement, replayed }` (supports `Idempotency-Key`; rejects over-settlement unless `allowOverpayment: true`)
- `GET /settlements?cursor=&limit=` & `GET /groups/:groupId/settlements?cursor=&limit=` (rows include `payerDisplayName`, `recipientDisplayName`, `groupName`)
- `POST /settlements/:settlementId/reverse` `{ reason? }` -> `{ settlement }`

### 6.6 Activity, Notifications, PET Integration, Recurring, Comments, Attachments & Reports
- `GET /activity?cursor=&limit=` & `GET /groups/:groupId/activity?cursor=&limit=` (rows include `actorDisplayName`, `groupName`)
- `GET /notifications?unreadOnly=&cursor=&limit=`, `POST /notifications/:notificationId/read`, `POST /notifications/read-all`
- `GET /notifications/preferences`, `PATCH /notifications/preferences`
- `POST /reminders` `{ targetUserId, groupId?, currency? }` (rate-limited; 12h per-target cooldown)
- `GET /shared-expenses/:expenseId/personal-impact` -> `{ actualCashOutflowMinor, personalConsumptionMinor, receivableMinor, payableMinor, links }`
- `POST /shared-expenses/:expenseId/link-personal` & `POST /settlements/:settlementId/link-personal` (prevents double-counting; never mutates personal accounts without explicit user action)
- `POST /recurring-expenses`, `GET /recurring-expenses`, `POST /recurring-expenses/:id/pause`, `POST /recurring-expenses/:id/resume`, `POST /recurring-expenses/process-due`
- `GET /shared-expenses/:expenseId/comments`, `POST /shared-expenses/:expenseId/comments`, `DELETE /shared-expenses/:expenseId/comments/:commentId`
- `POST /shared-expenses/:expenseId/attachments` (multipart `file`, JPEG/PNG/WebP/PDF <= 5MB), `GET /shared-expenses/:expenseId/attachments`, `GET /shared-expenses/:expenseId/attachments/:attachmentId/download`, `DELETE /shared-expenses/:expenseId/attachments/:attachmentId`
- `GET /groups/:groupId/reports/summary?from=&to=&currency=` & `GET /groups/:groupId/reports/export.csv?from=&to=&currency=`


---

## 7. Release 2: Explainable Debt Optimization & Smart Settle Engine (Contract 2.1.0)

### 7.1 Smart Settle Endpoints
All endpoints require `Authorization: Bearer <accessToken>` and return the standard `TransformInterceptor` envelope.

- `POST /smart-settle/preview` `{ scopeType, groupId?, groupIds?, friendUserId?, currency, memberIds? }` -> `{ preview: SmartSettlePlanView }` (read-only; computes original obligation graph, net balances, direct netting, circular debt cycles, chain compression, residual matching, full calculation provenance, and metrics).
- `POST /smart-settle/simulate` `{ ...previewDto, hypotheticalPayments: [{ edgeId, amountMinor }] }` -> `{ simulation: { plan, simulatedRemainingBalances, simulatedRemainingMovementMinor } }` (read-only partial/full simulation).
- `POST /smart-settle/plans` `{ ...previewDto, clientRequestId }` -> `{ plan: SmartSettlePlanView }` (idempotent plan persistence with `sourceRevisionHash` and `SettlementPlanApproval[]`).
- `GET /smart-settle/plans/:planId` -> `{ plan: SmartSettlePlanView }` (checks `isStale` against current ledger/expense revision).
- `GET /smart-settle/plans/:planId/graph` -> `{ nodes, originalEdges, optimizedEdges, circularCycles }`.
- `GET /smart-settle/plans/:planId/explanation` -> `{ metrics, transformationSteps, circularCycles }`.
- `GET /smart-settle/plans/:planId/payments/:paymentId/explanation` -> `{ explanation, edge }`.
- `POST /smart-settle/plans/:planId/authorize` (and `/approve` alias) `{ approve, comment? }` -> `{ plan }` (transitions `PENDING_AUTHORIZATION` -> `READY` once all affected participants approve, or `CANCELLED` on rejection).
- `POST /smart-settle/plans/:planId/cancel` `{ reason? }` -> `{ plan }` (preserves completed settlements).
- `POST /smart-settle/plans/:planId/payments` `{ clientRequestId, edgeId, amountMinor, settledAt, paymentMethod, notes?, proofUrl? }` -> `{ plan, settlementId }` (idempotent settlement creation + zero-sum ledger posting + instruction remaining-amount update).
- `POST /smart-settle/plans/:planId/payments/:settlementId/confirm` `{ confirmed, reason? }` -> `{ plan }` (confirms payment and completes plan when all instructions reach 0, or reverses settlement and restores instruction capacity).
- `POST /smart-settle/plans/:planId/netting/apply` -> `{ plan }` (v2.2: books zero-cash cross-group netting; requires full approval and a non-stale plan; idempotent via `nettingAppliedAt`).
- `GET /smart-settle/plans/:planId/audit` -> `{ audit: { planId, version, calculationExplanation, originalObligationCount, optimizedTransferCount, events } }`.

**v2.2 (`artha-opt-v2`).** Preview and plan requests accept `strategy: 'MIN_TRANSFERS' | 'DIRECT_ONLY'`. The new response fields and execution rules are listed in `docs/GROUPS_API_CONTRACT.md` §8, and the algorithm is described in `backend/docs/SMART_SETTLE_ALGORITHM.md`. Requires migration `20261206120000_smart_settle_v2_routing_netting`.

### 7.2 Smart Settle Accounting Invariants
1. Original and optimized participant net positions are identical (`sum(net) === 0`).
2. Every optimized payment instruction carries `ObligationAllocation[]` bounded by each underlying obligation's residual capacity.
3. No cash movement is recorded for `preview`, `simulate`, or `CIRCULAR_DEBT_CANCELLATION` steps.
4. A recorded payment posts one `Settlement` + `CollaborativeLedgerEntry` pair **per context it clears** (v2), all linked via `SmartSettlePaymentLink` with a shared `batchId` and never double-counted. After all payments and netting, every participant's position in every group is exactly zero.
5. Netting settlements move no money (`paymentMethod: OTHER`) and are recorded on the plan (`nettingSettlementIds`).
