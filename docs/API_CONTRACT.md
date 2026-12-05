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
- `GET /transactions/:id`: Fetch single transaction.
- `PATCH /transactions/:id`: Update editable fields.
- `DELETE /transactions/:id`: Soft-delete transaction (reverses account balance effect).
- `POST /transactions/:id/restore`: Restores soft-deleted transaction (Undo flow).

### 3.4 Home Dashboard
- `GET /home?currency=INR`: Everything the Overview needs in one call:
  - `month`: `{ from, to, incomeMinor, expenseMinor, refundsMinor, netSpendingMinor, netFlowMinor, transferVolumeMinor, transactionCount, savingsRatePercent }` — `savingsRatePercent` is net flow ÷ income (may be negative), `null` with no income.
  - `pace`: `{ daysElapsed, daysInMonth, averageDailySpendMinor, projectedMonthSpendMinor }`
  - `lastMonthToDate`: `{ from, to, incomeMinor, netSpendingMinor, spendingChangePercent }` — same days of last month; change is signed, `null` when last month had no spending.
  - `todaySpending`: `{ expenseMinor, refundsMinor, netSpendingMinor, transactionCount }`
  - `topExpenseCategories`: `CategoryBreakdownView[]` (top 5)
  - `topPayees`: `[{ payee, expenseMinor, transactionCount }]` (top 3 this month)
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

