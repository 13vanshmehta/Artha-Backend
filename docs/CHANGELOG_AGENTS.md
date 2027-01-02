# AGENTS COORDINATION CHANGELOG
This changelog documents shared milestones, schema definitions, and contract updates between Frontend and Backend engineering agents.

## [2027-01-02] - Money back counts on the expense it repays
- **Author:** Backend + Frontend
- **Status:** Implemented & tested. No migration. Deploy the backend before the app.
- **Bug:** a refund or reimbursement reduced spending in the month it was received, so an expense repaid a month later stayed "spent" in its own month and made the later month negative.
- **Rule (`src/ledger/shared/money-back.ts`, used by summary, home, spend goal and insights):** linked money back counts on the expense's date and category, up to the purchase's cost; the excess counts on the date received. See `API_CONTRACT.md` §3.3.
- **API:** evidence entries gain `receivedLocalDate`; `linkedRefunds` includes reimbursements; `calcVersion` is `artha-insights-v2`; `PATCH /transactions/:id` accepts `payments`.
- **Also fixed:** editing a purchase paid from several accounts always failed (400); cashback linked to an expense was refused for its category; refunds were refused once the expense's category was archived; `topPayees` ignored money back; home `savingsRatePercent` left out cashback; a multi-account purchase could be dated after money back linked to another of its parts.

## [2027-01-01] - Contract 3.0.0: connected money, new ledger types, groups v3, E2E chat
- **Author:** Backend
- **Status:** Implemented & tested (backend 123 unit; e2e 72/73 incl. new `connected-money.e2e-spec.ts`; the one failure, `app.e2e` root banner 403, predates this). **Needs migrations `20270101120000`, `20270101120100` (drops `ExpenseGroup.description`), `20270101120200` on production; deploy runs them.**
- **Full contract:** `docs/CONNECTED_MONEY_CHAT_CONTRACT.md`.
- **Ledger:** new `REIMBURSEMENT` and `CASHBACK` types; `ADJUSTMENT` retired (422); `expectedReimbursementMinor` on expenses; multi-payment entries (`payments[]`, rows share `entryGroupId`); opening balance set once (`openingBalanceLocked`, 409 `OPENING_BALANCE_LOCKED`); search works on encrypted payee/note again.
- **Connected money:** paying in a group or friend split records your personal EXPENSE; settlements record REIMBURSEMENT / EXPENSE automatically; optional `myPayment` on every money-moving call; `/personal-sync/*` (preferences, pending, record, reconcile).
- **Groups:** description removed, `bannerUrl` added, guests need name, email and phone, join codes (`/groups/:id/join-code`).
- **Chat:** `/chat/*`, E2E encrypted (X25519 + XSalsa20-Poly1305 via tweetnacl), long-poll sync, encrypted chunked media (Postgres or S3-compatible).
- **Fixes found on the way:** notifications written with unknown `groupId/actorId/expenseId` columns crashed guest auto-link and "I've paid" (`report-paid`); encrypted columns were still VARCHAR(60/120) in the DB, so long payees/institutions returned 500.

## [2026-12-06] - Groups screen: contract alignment, People hub, settle-with-person, UPI pay, duplicate check, invite preview
- **Author:** Backend + Frontend (Groups)
- **Status:** Implemented & tested (backend: 94 unit, 65 e2e incl. new `groups-people.e2e-spec.ts`; frontend `GroupsContract` 17/17, Smart Settle 8/8; the 5 suites that already failed still fail for their old reasons). **Needs migration `20261206150000_user_upi_id` (additive: `User.upiId VARCHAR(100)`) on production before deploying.**
- **Contract drift fixed.** Many Groups calls never worked against the real backend:
  - The group balances panel always showed "All settled up" (wrong response shape).
  - Group "Pay"/"Mark paid", "Settle up", transfer ownership, invite by person/email, add guest, invite link, insights and accepting an invite returned 400 or 404.
  - The pending-invites banner never appeared.
  - Everyone was treated as a plain member (no `myRole`).
  - Guests were missing from member lists.
  - Expense rows had no dates, names or "my share".
  
  `docs/GROUPS_API_CONTRACT.md` §4–7 now describes the real wire format. The client adapts in `frontend/src/api/*.ts`. The backend e2e sends the client's exact payloads, and its captured responses (`frontend/__tests__/fixtures/groupsContract.json`, regenerate with `CAPTURE_FIXTURES_DIR`) drive the frontend contract tests.
- **Correctness:**
  - Group and list balances no longer add different currencies together.
  - A new expense defaults to the group's currency, not INR.
  - Friend detail showed your whole net in each shared group as if it were owed between you and that friend. It now shows what you two owe each other.
  - "Settle up" with a friend without picking a group booked a direct-only settlement, which created a new debt in the opposite direction. It now settles across every shared context.
  - Invite links joined silently from a deep link and burned a use when an existing member opened them.
  - Group pay rows recorded money with one tap and no confirmation.
- **New:**
  - `GET /balances/people` (net per person across groups and direct, with breakdown).
  - `POST /balances/people/settle`: one payment settles everything with a person, using bilateral zero-cash offsets so only the net moves. It is idempotent and returns 409 `BALANCE_CHANGED` on stale numbers.
  - Group balances now return `rawBalances` (real pairwise debts), `simplifiedBalances` (artha-opt-v2 minimum), `suggestedRepayments` and `stats`.
  - `POST /shared-expenses/duplicate-check`.
  - `User.upiId` via `PATCH /auth/me`.
  - Names on settlement, activity and expense rows.
- **Frontend:**
  - People section on Groups home, with Pay, Request (share message with your UPI link) and Mark received.
  - `PayPersonSheet`: opens any UPI app with the amount filled in, then asks "Did it go through?" before recording. Part payments are supported.
  - Invite links: preview, then "Join group".
  - "Possible duplicate" prompt before saving an expense.
  - UPI ID field in Account → Profile.
  - Other-currency balances shown on group cards and the group header.
- **Shared code:** `balances/pairwise-obligations.ts` (Smart Settle now uses it too) and `settlements/post-context-settlement.ts` (Smart Settle bookings and settle-with-person).

## [2026-12-06] - Smart Settle v2: proven-minimal payments, correct cross-group booking, zero-cash netting
- **Author:** Backend + Frontend (Smart Settle)
- **Status:** Implemented & tested (backend: 94 unit, 64 e2e; frontend Smart Settle suite 8/8). **Needs migration `20261206120000_smart_settle_v2_routing_netting` (additive) on production before deploying.**
- **Algorithm (`artha-opt-v2`, see `backend/docs/SMART_SETTLE_ALGORITHM.md`):** exact minimum number of payments (zero-sum-partition DP, up to 20 open balances, otherwise a heuristic) instead of largest-first greedy. Pairing prefers people with shared expense history. Payments are routed through a per-group hub network so each group's books stay correct. Debts that cancel across groups become zero-cash netting.
- **Bugs fixed:** cross-group payments were booked entirely into the first group, corrupting every group's balances. Payments could be recorded before approval. Anyone with access could confirm or reject someone else's payment. Staleness was only checked while pending, and for direct plans was computed from the viewer's side. The frontend saved plans with the launch scope instead of the scope the user had selected.
- **API:** `strategy` on preview/plans; `POST /smart-settle/plans/:id/netting/apply`; edge `relationship`, `bookings`, `pendingConfirmations`; plan `nettingEntries`, `nettingAppliedAt`, v2 metrics; new errors `PLAN_NOT_AUTHORIZED`, `PLAN_STALE` (409), `NOT_PAYMENT_PARTY`, `NOT_PAYMENT_RECIPIENT`, `PAYMENT_ALREADY_CONFIRMED`, `NETTING_ALREADY_APPLIED`, `NO_NETTING`.
- **Frontend:** strategy picker with payment counts, "fewest possible" proof card, "Your part" summary, relationship chips, per-group "This payment clears" breakdown, netting card with apply, and recipient confirm / not-received buttons (previously there was no way to confirm in the app).

## [2026-12-05] - No "Other" category
- **Author:** Backend Engineering Agent
- **Status:** Implemented & tested. Needs migration `20261205180000_remove_other_categories` (archives `expense.other` and `income.other`; history keeps them).
- **Changes:** defaults are now 4 EXPENSE (Food & Dining, Transport, Shopping, Bills & Utilities) + 4 INCOME (Salary, Freelance, Investments, Gift). A custom category named "Other"/"Others" → `CATEGORY_NAME_TOO_VAGUE` (400).

## [2026-12-05] - Refunds always belong to an expense
- **Author:** Backend Engineering Agent
- **Status:** Backend implemented & tested (57 e2e, 59 unit). No migration needed.
- **Changes:** refund amounts are no longer capped at the expense (`REFUND_EXCEEDS_ORIGINAL` and `AMOUNT_BELOW_REFUNDED` are gone): a refund may be partial or larger than what was paid. REFUND now requires `relatedTransactionId`; a refund dated before its expense → `REFUND_BEFORE_EXPENSE` (422), and an expense cannot move after its first refund. Responses add `refundOf` (on refunds) and `refundedMinor` / `refundableMinor` (on expenses).
- **Frontend:** the refund sheet picks the expense day by day (`GET /transactions?type=EXPENSE&startDate=D&endDate=D`); "Spent" figures use `netSpendingMinor` (expenses − refunds); lists show "Refund for …" / "₹x refunded".

## [2026-12-05] - Accounts, payment methods, broad categories, richer Overview (contract 1.2.0)
- **Author:** Backend Engineering Agent
- **Status:** Backend implemented & tested (57 e2e, 59 unit). Needs DB migration `20261205120000_accounts_instruments_broad_categories` before deploy.
- **Frontend action items:**
  - Categories now include `isCustom` (the client already reads it — custom categories were previously never shown). Defaults are 5 broad EXPENSE + 5 INCOME. Long-press ✕ can now call `DELETE /categories/:id` for **built-in** categories too (hidden for this user only); drop the "Default categories cannot be deleted" toast.
  - Accounts: send/show `institution` ("HDFC Bank", "Amazon Pay"). Use `account.paymentMethods.allowed/default` instead of hard-coded method lists; hide the picker when there is a default and one option.
  - New per-account payment instruments (`/accounts/:id/payment-instruments`) — show them in "Paid from → method" and send `paymentInstrumentId`.
  - `payee` is now required for EXPENSE and INCOME (the modal already enforces it).
  - Server no longer guesses: an unknown `category` name → `CATEGORY_NOT_FOUND`; UPI from a Cash account → `PAYMENT_METHOD_NOT_ALLOWED`; EXPENSE from a bank without a method → `PAYMENT_METHOD_REQUIRED`.
  - `GET /home` adds `balances` (by type, assets, liabilities), `pace`, `lastMonthToDate`, `topPayees`, `month.savingsRatePercent`, `todaySpending.transactionCount`.
  - History filters: `sourceAccountId` / `paymentMethod` query params now work (previously rejected with 400); `paymentInstrumentIds` added.
- **Fixes:** create-account response showed balance 0 instead of the opening balance; `isDefault:false` on a non-default account returned 400; PATCH could not clear `payee`; legacy aliases (`amount`, `merchant`, `notes`, `originalTransactionId`, `adjustmentDirection`) were unvalidated (`amount:"abc"` → 500); non-UUID account ids could be silently re-routed to the default account.
- **Security:** production CORS no longer allows every browser origin when `CORS_ORIGINS` is empty, and no longer sends credentialed CORS (auth is Bearer-only); `/health/live` hides process memory in production.

## [2026-11-15] - PET Contract Alignment & Integration Complete
- **Author:** Frontend Engineering Agent & Backend Engineering Agent
- **Status:** Integrated & Verified
- **Updates:**
  - Contract harmonized to `Version 1.1.0` in `docs/API_CONTRACT.md`.
  - Harmonized endpoints:
    - `GET /accounts`, `POST /accounts`
    - `GET /categories`, `POST /categories`
    - `GET /transactions/recent` (3 calendar days in user timezone)
    - `GET /transactions` (Cursor pagination, search, sorting, filtering)
    - `POST /transactions` (`clientTransactionId` idempotency, multi-type support, account validation)
    - `GET /transactions/:id`, `PATCH /transactions/:id`, `DELETE /transactions/:id`, `POST /transactions/:id/restore`
    - `GET /home` (Real monthly totals, today's spending, top categories, recent transactions, total balance)
    - `GET /summary` (Period analytics: day, week, month, quarter, half_year, year, financial year, custom)
  - Frontend implementations:
    - Mock data completely removed from production UI (removed dummy ₹120,000 / ₹35,500 fallbacks, removed hardcoded transactions).
    - Dynamic PE Tracker header date replaces static November 2026 with midnight rollover check.
    - Balanced 48dp height for Search Bar and Add Button.
    - Removed horizontal filter chips from PE Tracker to eliminate page swipe gesture conflict.
    - Real 3-day grouped list on PE Tracker with daily spending totals.
    - Dedicated History & Insights screen with period selector, Indian Financial Year support, cursor pagination, search, sort, and horizontal bar charts.
    - Universal Transaction modal supporting EXPENSE, INCOME (with mandatory account destination check), TRANSFER (preventing same source/dest), REFUND, and ADJUSTMENT.
    - Inline custom category creation with persistence to backend.
    - Idempotency with `clientTransactionId`.
    - Soft delete with Undo toast and restore endpoint via `toast.action`.
    - Duplicate transaction flow.
    - Full transparent normalizers in `frontend/src/api/` for minor-unit integer strings (`amountMinor`, `incomeMinor`, `expenseMinor`, `netSpendingMinor`, `netFlowMinor`, `totalBalanceMinor`, `averageDailySpendMinor`) across `/home`, `/summary`, and `/transactions`.
    - Pruned dead obsolete mock files (`frontend/src/data/mockData.ts`).
    - Verified strict TypeScript compliance (`npx tsc --noEmit`: 0 errors).
    - Verified test suite: 11 test suites, 92 passing unit tests.
    - Implemented centralized money utilities in `frontend/src/utils/money.ts` (`decimalInputToPaiseMinor`, `paiseMinorToDecimal`, `formatPaise`, `comparePaise`, `addPaise`, `subPaise`).
    - Enforced minor-unit paise strings (`amountMinor`) across all financial requests without floating-point conversion issues.
    - Documented Section 4 (Money Representation) and Section 5 (Mock Replacement Mapping Table) in `docs/API_CONTRACT.md`.

## [2026-11-15] - Transaction Form UX Refinement (FE & BE)
- **Author:** Frontend & Backend Engineering Agents
- **Status:** Completed & Verified
- **Field Behavior & UX Updates:**
  - **Income:** Removed Payment Method completely. Uses human label `Received Into` mapping to `destinationAccountId`. Does not send `paymentMethod`.
  - **Expense:** Uses human label `Paid From` mapping to `sourceAccountId`. Displays semantic `Payment Method` with options (UPI, Cash, Debit Card, Credit Card, Bank Transfer, Wallet, Other).
  - **Transfer:** Displays `Transfer From` and `Transfer To` with arrow separator. Omits Payment Method and Category. Validates `sourceAccountId !== destinationAccountId`.
  - **Refund:** Uses human label `Received Into` mapping to `destinationAccountId`. Omits Payment Method. Shows optional original transaction reference.
  - **Adjustment:** Uses label `Account`, `Direction` (Increase / Decrease), and required `Reason` field. Omits Payment Method and Category.
  - **Account Selection & UX:** Displays actual user-owned accounts with distinct emojis (`💵 Cash`, `🏦 HDFC Savings`, `👛 Paytm Wallet`, `💳 HDFC Credit Card`, etc.).
  - **Add Account Flow:** Added `+ Add Account` trigger on every account selector. Allows creating real accounts via `POST /accounts` on the backend, automatically invalidates accounts query, and auto-selects newly created account.
  - **Backend Support:** Added `reason` as an alias for `note` (required for ADJUSTMENT) and `initialBalanceMinor` alias for `openingBalanceMinor`. Sanitizes `accountId` as `sourceAccountId` for Expense/Transfer and `destinationAccountId` for Income/Refund.
  - **Verification:** 11 frontend test suites (96 tests passing), 6 backend test suites (59 tests passing), 0 TypeScript errors.


## [2026-12-05] - Release 2: Social Identity, Mutual Connections, Groups & Collaborative Expense Tracker (Contract 2.0.0)
- **Author:** Backend Engineering Agent
- **Status:** Implemented, migrated (`20261205233500_release2_collaborative_groups_and_social`), and verified.
- **Database Changes:**
  - Added `username`, `normalizedUsername`, `bio`, `usernameUpdatedAt` to `User`.
  - Extended `ExpenseGroup` (`description`, `category`, `imageUrl`, `simplifyDebts`, `allowMemberInvites`, `allowMemberExpenseEdit`, `isArchived`, `archivedAt`, `deletedAt`, `version`) and `ExpenseGroupMember` (`status`, `leftAt`, `removedById`, `updatedAt`).
  - Added `UserPrivacyPreference`, `UserConnection`, `UserBlock`, `GuestIdentity`, `GroupInvitation`, `SharedExpense`, `ExpensePayer`, `ExpenseSplit`, `ExpenseItem`, `ExpenseItemAllocation`, `ExpenseAttachment`, `ExpenseComment`, `Settlement`, `CollaborativeLedgerEntry`, `BalanceProjection`, `ActivityEvent`, `Notification`, `NotificationPreference`, `RecurringExpense`, `PersonalExpenseLink`, `IdempotencyRecord` with PostgreSQL `CHECK` constraints and composite indexes.
- **Implemented Modules & Features:**
  - **SocialModule (`src/social/`):** Case-insensitive unique usernames with reserved list & 14-day cooldown, privacy preferences, paginated discovery, public profiles with QR/share links, canonical mutual connections with deterministic cross-request auto-accept, and blocking.
  - **GroupsModule (`src/groups/`):** Full group lifecycle (settings, role changes, ownership transfer, leave/remove with zero-balance enforcement, archive/restore, history-preserving delete), expiring cryptographic invitations, guest members, and transactional verified guest-to-user claiming.
  - **CollaborativeModule (`src/collaborative/`):**
    - Pure deterministic `SplitEngine` (`EQUAL`, `EXACT`, `PERCENTAGE`, `SHARES`, `ADJUSTMENT`, `ITEMIZED` with tax/tip/service/discount).
    - Append-only `CollaborativeLedgerEntry` with zero-sum invariant and reconcilable `BalanceProjection`.
    - `BalancesService` + `simplifyDebts` per currency, `SettlementsService` with over-settlement protection and reversal, `ActivityNotificationsService` with rate-limited reminders, `PetIntegrationService` (preventing consumption double-counting), `RecurringExpensesService`, `ExtrasService` (comments, private receipt attachments, summary reports, CSV export).
  - **Account Deletion Preservation:** Updated `AuthService.deleteAccount` to preserve shared financial history and anonymize social identity fields.


## [2026-12-05] - Release 2: Explainable Debt Optimization & Smart Settle Engine (Contract 2.1.0)
- **Author:** Backend Engineering Agent
- **Status:** Implemented, migrated (`20261205234500_smart_settle_engine`), and verified.
- **Database Changes:**
  - Added `DebtOptimizationPlan`, `OptimizedPaymentInstruction`, `ObligationAllocation`, `SettlementPlanApproval`, `SmartSettlePaymentLink`, and `OptimizationAuditEvent` with PostgreSQL `CHECK` constraints.
- **Implemented Features (`src/collaborative/smart-settle/`):**
  - **Optimization Engine (`optimization-engine.ts`):** Deterministic `DIRECT_NETTING`, `CIRCULAR_DEBT_CANCELLATION`, chain compression with BFS path decomposition, residual debtor-creditor matching, full calculation provenance (`transformationSteps`, `chainSteps`, `beforeBalances`/`afterBalances`, `authorizedExpenseRefs`), and metrics.
  - **SmartSettleService (`smart-settle.service.ts`):** Read-only `preview` and `simulate`, persistent versioned plans with `sourceRevisionHash` staleness detection, participant authorization lifecycle, idempotent settlement recording & confirmation/reversal, cross-group scope support, and immutable `OptimizationAuditEvent` trail.
