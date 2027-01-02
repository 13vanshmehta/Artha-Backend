import {
  allocateLargestRemainderBps,
  buildInsightsResponse,
  computeValidatedForecast,
  decodeEvidenceRef,
  detectRepeatPayments,
  encodeEvidenceRef,
  projectEvents,
  RawAccountMeta,
  RawInsightsTx,
  resolveInsightsWindow,
} from './insights.math';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const OTHER_USER_ID = '22222222-2222-2222-2222-222222222222';
const TZ = 'Asia/Kolkata';
const AS_OF = new Date('2026-12-20T13:30:00.000Z'); // 20 Dec 2026, 19:00 Asia/Kolkata
const SECRET = 'test-secret-key';

const ACCOUNTS: RawAccountMeta[] = [
  { id: 'acc-bank', name: 'HDFC Bank', type: 'BANK', currency: 'INR', isArchived: false },
  { id: 'acc-wallet', name: 'Paytm Wallet', type: 'WALLET', currency: 'INR', isArchived: false },
  { id: 'acc-cash', name: 'Cash', type: 'CASH', currency: 'INR', isArchived: false },
];

function makeTx(overrides: Partial<RawInsightsTx> & { id: string; amountMinor: bigint; occurredAt: Date }): RawInsightsTx {
  const acc = ACCOUNTS.find((a) => a.id === (overrides.sourceAccountId ?? overrides.destinationAccountId));
  return {
    userId: USER_ID,
    type: 'EXPENSE',
    currency: 'INR',
    deletedAt: null,
    categoryId: 'cat-food',
    categoryName: 'Food & Dining',
    categoryColor: '#F59E0B',
    categoryIcon: 'Utensils',
    sourceAccountId: overrides.type === 'INCOME' || overrides.type === 'REFUND' ? null : (overrides.sourceAccountId ?? 'acc-bank'),
    sourceAccountName: overrides.type === 'INCOME' || overrides.type === 'REFUND' ? null : (acc?.name ?? 'HDFC Bank'),
    sourceAccountType: overrides.type === 'INCOME' || overrides.type === 'REFUND' ? null : (acc?.type ?? 'BANK'),
    destinationAccountId: overrides.type === 'INCOME' || overrides.type === 'REFUND' ? (overrides.destinationAccountId ?? 'acc-bank') : null,
    destinationAccountName: overrides.type === 'INCOME' || overrides.type === 'REFUND' ? (acc?.name ?? 'HDFC Bank') : null,
    destinationAccountType: overrides.type === 'INCOME' || overrides.type === 'REFUND' ? (acc?.type ?? 'BANK') : null,
    paymentMethod: 'UPI',
    payee: 'Store',
    note: null,
    relatedTransactionId: null,
    ...overrides,
  };
}

/** Exact Prompt C worked December 2026 fixture (all amounts in exact paise). */
function buildPromptCFixture(includeIncome = false): RawInsightsTx[] {
  const ist = (date: string, time = '12:00:00') => new Date(`${date}T${time}+05:30`);
  const rows: RawInsightsTx[] = [
    // Prior comparable November (1–20 Nov): ₹6,500 purchases (3× ₹150 dining = ₹450, ₹6,050 other), ₹300 refund outside dining
    makeTx({ id: 'nov-d1', amountMinor: 15000n, occurredAt: ist('2026-11-04'), categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Cafe A' }),
    makeTx({ id: 'nov-d2', amountMinor: 15000n, occurredAt: ist('2026-11-10'), categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Cafe B' }),
    makeTx({ id: 'nov-d3', amountMinor: 15000n, occurredAt: ist('2026-11-18'), categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Cafe C' }),
    makeTx({ id: 'nov-o1', amountMinor: 605000n, occurredAt: ist('2026-11-12'), categoryId: 'cat-shop', categoryName: 'Shopping', payee: 'Mall' }),
    makeTx({ id: 'nov-r1', type: 'REFUND', amountMinor: 30000n, occurredAt: ist('2026-11-15'), destinationAccountId: 'acc-bank', categoryId: 'cat-shop', categoryName: 'Shopping', payee: 'Mall refund' }),

    // December 1–16 exact rows from Prompt C
    makeTx({ id: 'dec-01', amountMinor: 19900n, occurredAt: ist('2026-12-01'), sourceAccountId: 'acc-wallet', categoryId: 'cat-bills', categoryName: 'Bills & Utilities', payee: 'Mobile Recharge' }),
    makeTx({ id: 'dec-02', amountMinor: 12200n, occurredAt: ist('2026-12-02'), sourceAccountId: 'acc-wallet', categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Chai Spot' }),
    makeTx({ id: 'dec-03', amountMinor: 30000n, occurredAt: ist('2026-12-03'), sourceAccountId: 'acc-bank', categoryId: 'cat-fuel', categoryName: 'Fuel', payee: 'Fuel Station' }),
    makeTx({ id: 'dec-04', amountMinor: 2435n, occurredAt: ist('2026-12-04'), sourceAccountId: 'acc-cash', categoryId: 'cat-trans', categoryName: 'Transport', payee: 'Auto' }),
    makeTx({ id: 'dec-05', amountMinor: 21000n, occurredAt: ist('2026-12-05'), sourceAccountId: 'acc-bank', categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Bistro' }),
    makeTx({ id: 'dec-06', amountMinor: 12400n, occurredAt: ist('2026-12-06'), sourceAccountId: 'acc-cash', categoryId: 'cat-groc', categoryName: 'Groceries', payee: 'Local Market' }),
    makeTx({ id: 'dec-07', amountMinor: 13000n, occurredAt: ist('2026-12-07'), sourceAccountId: 'acc-wallet', categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Bakery' }),
    makeTx({ id: 'dec-08', amountMinor: 99900n, occurredAt: ist('2026-12-08'), sourceAccountId: 'acc-bank', categoryId: 'cat-shop', categoryName: 'Shopping', payee: 'Clothing Store' }),
    makeTx({ id: 'dec-10', amountMinor: 28000n, occurredAt: ist('2026-12-10'), sourceAccountId: 'acc-bank', categoryId: 'cat-fuel', categoryName: 'Fuel', payee: 'Fuel Station' }),
    makeTx({ id: 'dec-11', amountMinor: 18900n, occurredAt: ist('2026-12-11'), sourceAccountId: 'acc-bank', categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Diner' }),
    makeTx({ id: 'dec-13', amountMinor: 443430n, occurredAt: ist('2026-12-13'), sourceAccountId: 'acc-bank', categoryId: 'cat-shop', categoryName: 'Shopping', payee: 'Sports Store' }),
    makeTx({ id: 'dec-14', amountMinor: 24000n, occurredAt: ist('2026-12-14'), sourceAccountId: 'acc-bank', categoryId: 'cat-food', categoryName: 'Food & Dining', payee: 'Pizza Place' }),
    makeTx({ id: 'dec-15', amountMinor: 49635n, occurredAt: ist('2026-12-15'), sourceAccountId: 'acc-wallet', categoryId: 'cat-shop', categoryName: 'Shopping', payee: 'Online Order' }),
    makeTx({
      id: 'dec-16-refund',
      type: 'REFUND',
      amountMinor: 383065n,
      occurredAt: ist('2026-12-16'),
      destinationAccountId: 'acc-bank',
      categoryId: null,
      categoryName: null,
      relatedTransactionId: 'dec-13',
      relatedCategoryId: 'cat-shop',
      relatedCategoryName: 'Shopping',
      payee: 'Sports Store Refund',
    }),
  ];

  if (includeIncome) {
    rows.push(
      makeTx({
        id: 'dec-income',
        type: 'INCOME',
        amountMinor: 4789900n,
        occurredAt: ist('2026-12-01', '09:00:00'),
        destinationAccountId: 'acc-bank',
        categoryId: 'cat-salary',
        categoryName: 'Salary',
        paymentMethod: null,
        payee: 'Employer',
      }),
    );
  }
  return rows;
}

describe('Insights math engine — Prompt C exact verification', () => {
  it('reproduces every exact figure from the December 2026 worked fixture', () => {
    const res = buildInsightsResponse({
      userId: USER_ID,
      currency: 'INR',
      timezone: TZ,
      period: 'MONTH',
      anchorDate: '2026-12-20',
      asOf: AS_OF,
      revision: 'rev-1',
      rawTransactions: buildPromptCFixture(true),
      accountsMeta: ACCOUNTS,
      coverageStart: { year: 2026, month: 11, day: 1 },
      evidenceSecret: SECRET,
    });

    // Hero
    expect(res.summary.purchasesMinor).toBe('774800'); // ₹7,748.00
    expect(res.summary.refundsMinor).toBe('383065'); // ₹3,830.65
    expect(res.summary.netSpendMinor).toBe('391735'); // ₹3,917.35
    expect(res.summary.purchaseCount).toBe(13);
    expect(res.summary.refundCount).toBe(1);
    expect(res.meta.spendDays).toBe(13);
    expect(res.meta.elapsedDays).toBe(20);
    expect(res.meta.daysInPeriod).toBe(31);
    expect(res.summary.dailyAverageMinor).toBe('19587'); // ₹195.87

    // Recorded surplus with ₹47,899 income
    expect(res.summary.incomeMinor).toBe('4789900');
    expect(res.summary.recordedSurplusMinor).toBe('4398165'); // ₹43,981.65

    // Comparison vs 1–20 Nov
    expect(res.comparison).not.toBeNull();
    expect(res.comparison!.prior.netSpendMinor).toBe('620000'); // ₹6,200.00
    expect(res.comparison!.deltaMinor).toBe('-228265'); // −₹2,282.65
    expect(res.comparison!.deltaBps).toBe(-3682); // −36.8% at 1 decimal
    expect(res.comparison!.purchasesDeltaMinor).toBe('124800'); // +₹1,248.00
    expect(res.comparison!.purchasesDeltaBps).toBe(1920); // +19.2%
    expect(res.comparison!.refundsDeltaMinor).toBe('353065'); // +₹3,530.65

    // Leads with refund reversal explanation
    expect(res.stories[0].kind).toBe('REFUND_REVERSAL');
    expect(res.stories[0].title).toBe(
      'Purchases rose ₹1,248, but net spending fell ₹2,282.65.',
    );
    expect(res.stories[0].detail).toBe(
      'You received ₹3,530.65 more in refunds than in the same part of November.',
    );
    expect(res.stories[0].action).toBe('COMPARE');

    // Accounts reconcile exactly
    const bank = res.accounts.find((a) => a.key === 'acc-bank')!;
    const wallet = res.accounts.find((a) => a.key === 'acc-wallet')!;
    const cash = res.accounts.find((a) => a.key === 'acc-cash')!;
    expect(bank.netSpendMinor).toBe('282165'); // ₹2,821.65
    expect(bank.purchasesMinor).toBe('665230'); // ₹6,652.30
    expect(wallet.netSpendMinor).toBe('94735'); // ₹947.35
    expect(cash.netSpendMinor).toBe('14835'); // ₹148.35
    expect(cash.purchaseCount).toBe(2);
    expect(
      res.accounts.reduce((s, a) => s + BigInt(a.netSpendMinor), 0n).toString(),
    ).toBe('391735');

    // Trend has all 31 December days: 13 Dec peak, 16 Dec refund-only, 21–31 Dec FUTURE
    expect(res.trend).toHaveLength(31);
    const dec13 = res.trend.find((t) => t.date === '2026-12-13')!;
    const dec16 = res.trend.find((t) => t.date === '2026-12-16')!;
    const dec21 = res.trend.find((t) => t.date === '2026-12-21')!;
    const dec31 = res.trend.find((t) => t.date === '2026-12-31')!;
    expect(dec13.totals!.purchasesMinor).toBe('443430');
    expect(dec16.totals!.purchasesMinor).toBe('0');
    expect(dec16.totals!.refundsMinor).toBe('383065');
    expect(dec21.state).toBe('FUTURE');
    expect(dec21.totals).toBeNull();
    expect(dec31.state).toBe('FUTURE');

    // Categories: Shopping & Dining exact decomposition
    const shop = res.categories.find((c) => c.key === 'cat-shop')!;
    expect(shop.purchasesMinor).toBe('592965'); // ₹5,929.65 gross
    expect(shop.netSpendMinor).toBe('209900'); // ₹2,099.00 net

    const diningCmp = res.categoryComparison.find((c) => c.categoryKey === 'cat-food')!;
    expect(diningCmp.currentPurchasesMinor).toBe('89100'); // ₹891
    expect(diningCmp.priorPurchasesMinor).toBe('45000'); // ₹450
    expect(diningCmp.currentCount).toBe(5);
    expect(diningCmp.priorCount).toBe(3);
    expect(diningCmp.frequencyEffectMinor).toBe('30000'); // ₹300
    expect(diningCmp.basketEffectMinor).toBe('14100'); // ₹141

    // Forecast suppressed due to insufficient historical holdouts
    expect(res.forecast).toBeNull();
    expect(res.reasons.forecast).toBe('FORECAST_LOW_HISTORY');

    // Reconciliation invariants across accounts, categories, and trend
    const catSumPurchases = res.categories.reduce((s, c) => s + BigInt(c.purchasesMinor), 0n);
    const catSumRefunds = res.categories.reduce((s, c) => s + BigInt(c.refundsMinor), 0n);
    const trendSumPurchases = res.trend.reduce((s, t) => s + BigInt(t.totals?.purchasesMinor ?? '0'), 0n);
    const trendSumRefunds = res.trend.reduce((s, t) => s + BigInt(t.totals?.refundsMinor ?? '0'), 0n);
    expect(catSumPurchases).toBe(774800n);
    expect(catSumRefunds).toBe(383065n);
    expect(trendSumPurchases).toBe(774800n);
    expect(trendSumRefunds).toBe(383065n);
  });

  it('produces identical totals and story ordering regardless of event input order', () => {
    const fixture = buildPromptCFixture(true);
    const reversed = [...fixture].reverse();
    const r1 = buildInsightsResponse({
      userId: USER_ID, currency: 'INR', timezone: TZ, period: 'MONTH', anchorDate: '2026-12-20',
      asOf: AS_OF, revision: 'rev', rawTransactions: fixture, accountsMeta: ACCOUNTS,
      coverageStart: { year: 2026, month: 11, day: 1 }, evidenceSecret: SECRET,
    });
    const r2 = buildInsightsResponse({
      userId: USER_ID, currency: 'INR', timezone: TZ, period: 'MONTH', anchorDate: '2026-12-20',
      asOf: AS_OF, revision: 'rev', rawTransactions: reversed, accountsMeta: ACCOUNTS,
      coverageStart: { year: 2026, month: 11, day: 1 }, evidenceSecret: SECRET,
    });
    expect(r2.summary).toEqual(r1.summary);
    expect(r2.stories.map((s) => s.id)).toEqual(r1.stories.map((s) => s.id));
  });

  it('handles groups 3-way split, settlement exclusion, transfers, duplicates, and missing accounts', () => {
    const dt = new Date('2026-12-10T10:00:00+05:30');
    const rows: RawInsightsTx[] = [
      // ₹1,200 group expense split 3 ways (user's own share = ₹400), paid by user
      makeTx({
        id: 'grp-mirror-1',
        amountMinor: 120000n,
        occurredAt: dt,
        linkRole: 'OUTFLOW_PAID',
        sharedExpenseId: 'sh-1',
        sharedOwnShareMinor: 40000n,
        sharedOriginalTotalMinor: 120000n,
        sharedTitle: 'Dinner split',
        sourceAccountId: 'acc-bank',
      }),
      // Duplicate mirror for same shared expense -> must NOT double-count!
      makeTx({
        id: 'grp-mirror-2',
        amountMinor: 40000n,
        occurredAt: dt,
        linkRole: 'PERSONAL_SHARE',
        sharedExpenseId: 'sh-1',
        sharedOwnShareMinor: 40000n,
        sourceAccountId: null,
      }),
      // ₹800 repayment settlement received -> MUST NOT count as income or refund!
      makeTx({
        id: 'settle-recv',
        type: 'INCOME',
        amountMinor: 80000n,
        occurredAt: dt,
        linkRole: 'SETTLEMENT_RECEIVED',
      }),
      // ₹5,000 transfer between owned accounts -> excluded from spending & income!
      makeTx({
        id: 'xfer-1',
        type: 'TRANSFER',
        amountMinor: 500000n,
        occurredAt: dt,
        sourceAccountId: 'acc-bank',
        destinationAccountId: 'acc-wallet',
      }),
      // Two legitimate identical coffee purchases -> BOTH must survive!
      makeTx({ id: 'dup-1', amountMinor: 15000n, occurredAt: dt, payee: 'Coffee' }),
      makeTx({ id: 'dup-2', amountMinor: 15000n, occurredAt: dt, payee: 'Coffee' }),
      // Shared share paid by someone else with no funding account -> Shared · no account
      makeTx({
        id: 'grp-other-paid',
        amountMinor: 25000n,
        occurredAt: dt,
        linkRole: 'PERSONAL_SHARE',
        sharedExpenseId: 'sh-2',
        sharedOwnShareMinor: 25000n,
        sourceAccountId: null,
      }),
    ];

    const res = buildInsightsResponse({
      userId: USER_ID, currency: 'INR', timezone: TZ, period: 'MONTH', anchorDate: '2026-12-20',
      asOf: AS_OF, revision: 'rev-grp', rawTransactions: rows, accountsMeta: ACCOUNTS,
      coverageStart: { year: 2026, month: 12, day: 1 }, evidenceSecret: SECRET,
    });

    // 400 + 150 + 150 + 250 = ₹950.00
    expect(res.summary.purchasesMinor).toBe('95000');
    expect(res.summary.purchaseCount).toBe(4);
    expect(res.summary.incomeMinor).toBeNull();
    expect(res.summary.transferVolumeMinor).toBe('500000');
    expect(res.accounts.find((a) => a.key === 'shared:unattributed')?.purchasesMinor).toBe('25000');
  });

  it('handles negative net (refunds > purchases) without percentage change or net donut', () => {
    const rows: RawInsightsTx[] = [
      makeTx({ id: 'p1', amountMinor: 50000n, occurredAt: new Date('2026-12-05T10:00:00+05:30') }),
      makeTx({ id: 'r1', type: 'REFUND', amountMinor: 85000n, occurredAt: new Date('2026-12-06T10:00:00+05:30'), destinationAccountId: 'acc-bank', categoryId: 'cat-food', categoryName: 'Food & Dining' }),
      makeTx({ id: 'nov-p', amountMinor: 25000n, occurredAt: new Date('2026-11-05T10:00:00+05:30') }),
    ];
    const res = buildInsightsResponse({
      userId: USER_ID, currency: 'INR', timezone: TZ, period: 'MONTH', anchorDate: '2026-12-20',
      asOf: AS_OF, revision: 'rev-neg', rawTransactions: rows, accountsMeta: ACCOUNTS,
      coverageStart: { year: 2026, month: 11, day: 1 }, evidenceSecret: SECRET,
    });
    expect(res.summary.netSpendMinor).toBe('-35000');
    expect(res.comparison!.deltaBps).toBeNull();
    expect(res.canShowNetDonut).toBe(false);
    expect(res.summary.savingsRateBps).toBeNull();
  });

  it('resolves leap days, New Year week crossings, DST boundaries and Mar 31 clamping', () => {
    // Leap year Feb 2024 has 29 days
    const feb2024 = resolveInsightsWindow({
      period: 'MONTH', anchorDate: '2024-02-20', timezone: TZ, asOf: new Date('2024-02-20T12:00:00+05:30'),
    });
    expect(feb2024.daysInPeriod).toBe(29);

    // Mar 31 open vs Feb 28 (non-leap) aligns both to 28 days
    const mar2026 = resolveInsightsWindow({
      period: 'MONTH', anchorDate: '2026-03-31', timezone: TZ, asOf: new Date('2026-03-31T12:00:00+05:30'),
    });
    expect(mar2026.alignedToLastCommonDay).toBe(true);
    expect(mar2026.priorRange.fromInclusive).toBe('2026-02-01');
    expect(mar2026.priorRange.toExclusive).toBe('2026-03-01');
    expect(mar2026.comparableCurrentRange.toExclusive).toBe('2026-03-29');

    // Week crossing New Year (Wed 31 Dec 2025 -> Mon 29 Dec 2025 .. Sun 4 Jan 2026)
    const nyWeek = resolveInsightsWindow({
      period: 'WEEK', anchorDate: '2025-12-31', timezone: TZ, asOf: new Date('2025-12-31T23:55:00+05:30'),
    });
    expect(nyWeek.selectedRange.fromInclusive).toBe('2025-12-29');
    expect(nyWeek.selectedRange.toExclusive).toBe('2026-01-05');

    // DST zone (America/New_York spring forward)
    const dst = resolveInsightsWindow({
      period: 'WEEK', anchorDate: '2026-03-09', timezone: 'America/New_York', asOf: new Date('2026-03-09T15:00:00Z'),
    });
    expect(dst.daysInPeriod).toBe(7);
  });

  it('detects monthly repeat payments and validates forecast vs baseline only when MAE wins', () => {
    const events: RawInsightsTx[] = [];
    // 4 months of regular ₹1,000 rent on the 1st + varying weekend dining
    for (let m = 7; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      events.push(
        makeTx({
          id: `rent-${mm}`,
          amountMinor: 100000n,
          occurredAt: new Date(`2026-${mm}-01T10:00:00+05:30`),
          payee: 'Landlord Rent',
          categoryId: 'cat-rent',
          categoryName: 'Rent',
        }),
      );
      events.push(
        makeTx({
          id: `var-${mm}-15`,
          amountMinor: 20000n,
          occurredAt: new Date(`2026-${mm}-15T10:00:00+05:30`),
          payee: 'Grocer',
          categoryId: 'cat-groc',
          categoryName: 'Groceries',
        }),
      );
    }
    const projected = projectEvents(events, { userId: USER_ID, currency: 'INR', timezone: TZ, asOf: AS_OF });
    const repeats = detectRepeatPayments(projected, { year: 2026, month: 12, day: 20 });
    expect(repeats.some((r) => r.payee === 'Landlord Rent' && r.cadence === 'MONTHLY')).toBe(true);

    // Check forecast computes valid output without throwing
    const win = resolveInsightsWindow({ period: 'MONTH', anchorDate: '2026-12-20', timezone: TZ, asOf: AS_OF });
    const fc = computeValidatedForecast({
      allEvents: projected,
      window: win,
      coverageStart: { year: 2026, month: 7, day: 1 },
      repeats,
      makeRef: () => 'ref',
    });
    // Either qualifies with strictly lower MAE than baseline or is cleanly suppressed
    if (fc.forecast) {
      expect(BigInt(fc.forecast.modelMaeMinor) < BigInt(fc.forecast.baselineMaeMinor)).toBe(true);
    } else {
      expect(fc.reason).toBeDefined();
    }
  });

  it('allocates largest-remainder shares summing exactly to 10000 bps and secures evidenceRefs', () => {
    const shares = allocateLargestRemainderBps([1n, 1n, 1n]);
    expect(shares).toEqual([3334, 3333, 3333]);
    expect(shares.reduce((s: number, v) => s + (v ?? 0), 0)).toBe(10000);

    const token = encodeEvidenceRef(
      {
        v: 1, userId: USER_ID, revision: 'r1', currency: 'INR',
        fromInclusive: '2026-12-01', toExclusive: '2026-12-21', scope: 'ALL', metric: 'NET',
      },
      SECRET,
    );
    expect(decodeEvidenceRef(token, USER_ID, SECRET)).not.toBeNull();
    expect(decodeEvidenceRef(token, OTHER_USER_ID, SECRET)).toBeNull(); // cross-user isolation!
    expect(decodeEvidenceRef(`${token}x`, USER_ID, SECRET)).toBeNull(); // tamper rejection!
  });
});

describe('money back counts on the expense it undoes', () => {
  const ist = (d: string) => new Date(`${d}T12:00:00+05:30`);
  const asOf = ist('2027-01-02');
  const rows: RawInsightsTx[] = [
    makeTx({
      id: 'shoes',
      amountMinor: 134900n,
      occurredAt: ist('2026-12-27'),
      categoryId: 'cat-shop',
      categoryName: 'Shopping',
    }),
    makeTx({
      id: 'back',
      type: 'REIMBURSEMENT',
      amountMinor: 150000n,
      occurredAt: ist('2027-01-02'),
      sourceAccountId: null,
      destinationAccountId: 'acc-cash',
      destinationAccountName: 'Cash',
      destinationAccountType: 'CASH',
      categoryId: 'cat-food', // stale: the expense was re-filed later
      relatedTransactionId: 'shoes',
      relatedCategoryId: 'cat-shop',
      relatedCategoryName: 'Shopping',
      relatedOccurredAt: ist('2026-12-27'),
      appliedMinor: 134900n,
    }),
    makeTx({ id: 'extra', amountMinor: 15000n, occurredAt: ist('2027-01-02') }),
  ];
  const build = (period: 'MONTH' | 'YEAR', anchorDate: string) =>
    buildInsightsResponse({
      userId: USER_ID,
      currency: 'INR',
      timezone: TZ,
      period,
      anchorDate,
      asOf,
      revision: 'r',
      rawTransactions: rows,
      accountsMeta: ACCOUNTS,
      coverageStart: { year: 2026, month: 12, day: 1 },
      evidenceSecret: SECRET,
    });

  it('clears the December purchase and keeps only the extra in January', () => {
    const dec = build('MONTH', '2026-12-31');
    expect(dec.summary).toMatchObject({
      purchasesMinor: '134900',
      refundsMinor: '134900',
      netSpendMinor: '0',
      refundCount: 1,
    });
    expect(dec.categories).toHaveLength(1);
    expect(dec.categories[0]).toMatchObject({
      key: 'cat-shop',
      netSpendMinor: '0',
    });
    expect(
      dec.trend.find((p) => p.date === '2026-12-27')!.totals!.netSpendMinor,
    ).toBe('0');

    const jan = build('MONTH', '2027-01-02');
    expect(jan.summary).toMatchObject({
      purchasesMinor: '15000',
      refundsMinor: '15100',
      netSpendMinor: '-100',
    });
  });

  it('counts a split refund once and leaves friends\u2019 shares out', () => {
    const params = { userId: USER_ID, currency: 'INR', timezone: TZ, asOf };
    const events = projectEvents(rows, params);
    expect(events.filter((e) => e.id === 'back')).toHaveLength(2);

    // Own share 250 of 1000, and friends return exactly their 750: no change.
    const shared = projectEvents(
      [
        makeTx({
          id: 'bill',
          amountMinor: 100000n,
          occurredAt: ist('2026-12-10'),
          sharedExpenseId: 'sx',
          linkRole: 'OUTFLOW_PAID',
          sharedOwnShareMinor: 25000n,
        }),
        {
          ...rows[1],
          id: 'friends',
          amountMinor: 75000n,
          appliedMinor: 75000n,
          relatedTransactionId: 'bill',
          relatedOccurredAt: ist('2026-12-10'),
        },
      ],
      params,
    );
    expect(shared.reduce((t, e) => t + e.purchaseMinor - e.refundMinor, 0n)).toBe(
      25000n,
    );
  });
});
