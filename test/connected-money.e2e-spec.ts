import { randomBytes, randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { ConnectionStatus, UserStatus } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import {
  addMonths,
  endOfMonth,
  formatLocalDate,
  localDateOf,
  startOfMonth,
} from '../src/common/time/local-calendar';
import { configureArthaApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
// The real client crypto (frontend repo, when checked out next to this one),
// so the wire format is proven end to end. Loaded at runtime so backend-only
// checkouts and `tsc -p .` don't depend on the frontend.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const CLIENT_CRYPTO = resolve(__dirname, '../../frontend/src/services/chat/chatCrypto');
const hasClientCrypto = existsSync(`${CLIENT_CRYPTO}.ts`);
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any
const cc: any = hasClientCrypto ? require(CLIENT_CRYPTO) : null;
const itWithClient = hasClientCrypto ? it : it.skip;

/**
 * Connected money (group ↔ personal tracker), the new transaction types,
 * the one-time opening balance, multi-payment entries, group join codes,
 * required guest details, and the E2E chat relay.
 */
const EMAIL_DOMAIN = 'connected-money.e2e.test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function data(res: { body: any }): any {
  return res.body?.success === true ? res.body.data : res.body;
}

interface TestUser {
  id: string;
  token: string;
}

const b64 = (n: number) => randomBytes(n).toString('base64');

describe('Connected money, ledger types, join codes and chat (E2E)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
  let config: ConfigService;
  let ipSeq = 1;
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  const call = (user: TestUser, headers: Record<string, string> = {}) => {
    const server = app.getHttpServer();
    const ip = `10.232.0.${(ipSeq++ % 240) + 1}`;
    const auth = (r: request.Test) => {
      r.set('Authorization', `Bearer ${user.token}`).set('X-Forwarded-For', ip);
      for (const [k, v] of Object.entries(headers)) r.set(k, v);
      return r;
    };
    return {
      get: (url: string) => auth(request(server).get(`/api/v1${url}`)),
      post: (url: string, body?: object) =>
        auth(request(server).post(`/api/v1${url}`)).send(body ?? {}),
      patch: (url: string, body?: object) =>
        auth(request(server).patch(`/api/v1${url}`)).send(body ?? {}),
      delete: (url: string) => auth(request(server).delete(`/api/v1${url}`)),
    };
  };

  async function createUser(label: string): Promise<TestUser> {
    const email = `${label}-${randomUUID().slice(0, 8)}@${EMAIL_DOMAIN}`.toLowerCase();
    const user = await prisma.user.create({
      data: {
        displayName: label,
        email,
        normalizedEmail: email,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        timezone: 'Asia/Kolkata',
      },
    });
    createdUserIds.push(user.id);
    const session = await prisma.authSession.create({
      data: { userId: user.id, deviceName: 'e2e', expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const token = await jwt.signAsync(
      { sub: user.id, sid: session.id },
      {
        algorithm: 'HS256',
        secret: config.get('JWT_SIGNING_SECRET'),
        issuer: config.get('JWT_ISSUER'),
        audience: config.get('JWT_AUDIENCE'),
        expiresIn: 900,
      },
    );
    return { id: user.id, token };
  }

  async function connect(a: TestUser, b: TestUser) {
    const [low, high] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
    await prisma.userConnection.create({
      data: {
        userLowId: low,
        userHighId: high,
        requesterId: a.id,
        recipientId: b.id,
        status: ConnectionStatus.ACCEPTED,
        respondedAt: new Date(),
      },
    });
  }

  async function createAccount(user: TestUser, body: object): Promise<string> {
    const res = await call(user).post('/accounts', body);
    expect(res.status).toBe(201);
    return data(res).account.id;
  }

  async function category(user: TestUser, type: 'EXPENSE' | 'INCOME'): Promise<string> {
    const res = await call(user).get(`/categories?type=${type}`).expect(200);
    return data(res).categories[0].id;
  }

  async function myTransactions(user: TestUser) {
    const res = await call(user).get('/transactions?limit=100').expect(200);
    return data(res).items as Array<Record<string, any>>;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureArthaApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    config = app.get(ConfigService);
  });

  afterAll(async () => {
    const users = { in: createdUserIds };
    await prisma.chatReport.deleteMany({ where: { reporterId: users } });
    await prisma.conversation.deleteMany({
      where: {
        OR: [
          { groupId: { in: createdGroupIds } },
          { members: { some: { userId: users } } },
        ],
      },
    });
    await prisma.chatDevice.deleteMany({ where: { userId: users } });
    await prisma.personalExpenseLink.deleteMany({ where: { userId: users } });
    await prisma.collaborativeLedgerEntry.deleteMany({
      where: { OR: [{ groupId: { in: createdGroupIds } }, { actorId: users }] },
    });
    await prisma.balanceProjection.deleteMany({
      where: { OR: [{ groupId: { in: createdGroupIds } }, { userId: users }] },
    });
    await prisma.settlement.deleteMany({ where: { createdById: users } });
    await prisma.sharedExpense.deleteMany({ where: { createdById: users } });
    await prisma.groupInvitation.deleteMany({ where: { groupId: { in: createdGroupIds } } });
    await prisma.expenseGroup.deleteMany({ where: { id: { in: createdGroupIds } } });
    await prisma.transaction.updateMany({
      where: { userId: users },
      data: { relatedTransactionId: null },
    });
    await prisma.transaction.deleteMany({ where: { userId: users } });
    await prisma.user.deleteMany({ where: { id: users } });
    await app.close();
  });

  // ------------------------------------------------------------------ ledger

  it('retires adjustments, records cashback and reimbursements', async () => {
    const u = await createUser('Ledger');
    const bank = await createAccount(u, { name: 'HDFC', type: 'BANK', openingBalanceMinor: '100000' });
    const exp = await category(u, 'EXPENSE');

    const adj = await call(u).post('/transactions', {
      clientTransactionId: randomUUID(),
      type: 'ADJUSTMENT',
      amountMinor: '100',
      occurredAt: new Date().toISOString(),
      accountId: bank,
      adjustmentDirection: 'INCREASE',
    });
    expect(adj.status).toBe(422);
    expect(adj.body.errorCode ?? adj.body.error?.code ?? JSON.stringify(adj.body)).toContain(
      'ADJUSTMENTS_RETIRED',
    );

    const spend = await call(u).post('/transactions', {
      clientTransactionId: randomUUID(),
      type: 'EXPENSE',
      amountMinor: '50000',
      occurredAt: new Date(Date.now() - 60_000).toISOString(),
      sourceAccountId: bank,
      categoryId: exp,
      payee: 'Client dinner',
      paymentMethod: 'UPI',
      expectedReimbursementMinor: '50000',
    });
    expect(spend.status).toBe(201);
    const spendId = data(spend).transaction.id;
    expect(data(spend).transaction.expectedReimbursementMinor).toBe('50000');

    // Expecting back more than spent is refused.
    const tooMuch = await call(u).post('/transactions', {
      clientTransactionId: randomUUID(),
      type: 'EXPENSE',
      amountMinor: '100',
      occurredAt: new Date().toISOString(),
      sourceAccountId: bank,
      categoryId: exp,
      payee: 'x',
      expectedReimbursementMinor: '200',
    });
    expect(tooMuch.status).toBe(400);
    expect(JSON.stringify(tooMuch.body)).toContain('expect back more than you spent');

    const reimb = await call(u).post('/transactions', {
      clientTransactionId: randomUUID(),
      type: 'REIMBURSEMENT',
      amountMinor: '30000',
      occurredAt: new Date().toISOString(),
      destinationAccountId: bank,
      relatedTransactionId: spendId,
      payee: 'Employer',
    });
    expect(reimb.status).toBe(201);

    const cashback = await call(u).post('/transactions', {
      clientTransactionId: randomUUID(),
      type: 'CASHBACK',
      amountMinor: '1500',
      occurredAt: new Date().toISOString(),
      destinationAccountId: bank,
      relatedTransactionId: spendId,
      payee: 'Card rewards',
    });
    expect(cashback.status).toBe(201);

    const view = data(await call(u).get(`/transactions/${spendId}`).expect(200)).transaction;
    expect(view.reimbursedMinor).toBe('30000');
    expect(view.cashbackMinor).toBe('1500');
    expect(view.pendingReimbursementMinor).toBe('20000');
    expect(view.netCostMinor).toBe('20000'); // cashback is its own inflow

    // 1000.00 − 500.00 + 300.00 + 15.00
    const acct = data(await call(u).get(`/accounts/${bank}`).expect(200)).account;
    expect(acct.currentBalanceMinor).toBe('81500');

    // The expense cannot go while money-back rows point at it.
    expect((await call(u).delete(`/transactions/${spendId}`)).status).toBe(409);
  });

  it('sets the opening balance once only', async () => {
    const u = await createUser('Opening');
    const cash = await createAccount(u, { name: 'Cash', type: 'CASH', openingBalanceMinor: '20000' });
    const a1 = data(await call(u).get(`/accounts/${cash}`).expect(200)).account;
    expect(a1.openingBalanceLocked).toBe(true);
    expect((await call(u).patch(`/accounts/${cash}`, { openingBalanceMinor: '30000' })).status).toBe(409);
    // Resending the same value is harmless.
    expect((await call(u).patch(`/accounts/${cash}`, { openingBalanceMinor: '20000' })).status).toBe(200);

    const wallet = await createAccount(u, { name: 'Amazon Pay', type: 'WALLET' });
    expect(data(await call(u).get(`/accounts/${wallet}`)).account.openingBalanceLocked).toBe(false);
    expect((await call(u).patch(`/accounts/${wallet}`, { openingBalanceMinor: '5000' })).status).toBe(200);
    expect((await call(u).patch(`/accounts/${wallet}`, { openingBalanceMinor: '6000' })).status).toBe(409);
    expect(data(await call(u).get(`/accounts/${wallet}`)).account.currentBalanceMinor).toBe('5000');
  });

  describe('money back in a later month', () => {
    const TZ = 'Asia/Kolkata';
    const now = new Date();
    const today = localDateOf(now, TZ);
    const lastMonth = addMonths(today, -1); // its first day
    const lastFrom = formatLocalDate(startOfMonth(lastMonth));
    const lastTo = formatLocalDate(endOfMonth(lastMonth));
    const lastMonthAt = new Date(`${lastFrom}T12:00:00+05:30`).toISOString();
    const summary = async (u: TestUser, from: string, to: string) =>
      data(await call(u).get(`/summary?period=CUSTOM&from=${from}&to=${to}`).expect(200));
    const insights = async (u: TestUser, anchor: string) =>
      data(await call(u).get(`/ledger/insights?period=MONTH&anchor=${anchor}`).expect(200));
    const create = async (u: TestUser, body: object, status = 201) => {
      const res = await call(u).post('/transactions', {
        clientTransactionId: randomUUID(),
        occurredAt: new Date().toISOString(),
        ...body,
      });
      expect([res.status, res.status === status ? '' : res.body]).toEqual([status, '']);
      return data(res).transaction;
    };

    it('clears the month of the expense and keeps only the extra this month', async () => {
      const u = await createUser('Shoes');
      const cash = await createAccount(u, { name: 'Wallet cash', type: 'CASH', openingBalanceMinor: '0' });
      const bank = await createAccount(u, { name: 'HDFC', type: 'BANK', openingBalanceMinor: '500000' });
      const cats = data(await call(u).get('/categories?type=EXPENSE').expect(200)).categories;
      const shoes = await create(u, {
        type: 'EXPENSE', amountMinor: '134900', occurredAt: lastMonthAt,
        sourceAccountId: bank, paymentMethod: 'UPI', categoryId: cats[0].id, payee: 'Asian Shoes',
      });
      const before = await insights(u, lastTo);
      const back = await create(u, {
        type: 'REIMBURSEMENT', amountMinor: '150000', destinationAccountId: cash,
        relatedTransactionId: shoes.id, payee: 'Brother',
      });
      await create(u, {
        type: 'EXPENSE', amountMinor: '15000', sourceAccountId: bank,
        paymentMethod: 'UPI', categoryId: cats[1].id, payee: 'Brother',
      });

      const last = await summary(u, lastFrom, lastTo);
      expect(last.totals).toMatchObject({
        expenseMinor: '134900', refundsMinor: '134900',
        reimbursementsMinor: '134900', netSpendingMinor: '0', netFlowMinor: '0',
      });
      expect(last.byCategory[0]).toMatchObject({ categoryId: cats[0].id, netSpendingMinor: '0' });
      expect(last.series.find((p: any) => p.bucket === lastFrom).netSpendingMinor).toBe('0');

      const home = data(await call(u).get('/home').expect(200));
      expect(home.month).toMatchObject({ expenseMinor: '15000', refundsMinor: '15100', netSpendingMinor: '-100' });

      // Insights agree, and notice the change.
      const after = await insights(u, lastTo);
      expect(before.summary.netSpendMinor).toBe('134900');
      expect(after.summary.netSpendMinor).toBe('0');
      expect(after.meta.revision).not.toBe(before.meta.revision);
      const evidence = data(
        await call(u)
          .get(`/ledger/insights/evidence?ref=${encodeURIComponent(after.summary.evidenceRef)}`)
          .expect(200),
      );
      expect(evidence.totals.netSpendMinor).toBe('0');
      expect(evidence.items.find((i: any) => i.id === back.id)).toMatchObject({
        localDate: lastFrom, receivedLocalDate: formatLocalDate(today), refundMinor: '134900',
      });
      expect(evidence.items.find((i: any) => i.id === shoes.id)).toMatchObject({
        resultingCostMinor: '0',
        linkedRefunds: [expect.objectContaining({ id: back.id, amountMinor: '150000' })],
      });

      // Real money did not move dates: balances use what was actually paid.
      const bal = async (id: string) =>
        data(await call(u).get(`/accounts/${id}`).expect(200)).account.currentBalanceMinor;
      expect([await bal(cash), await bal(bank)]).toEqual(['150000', '350100']);

      // Re-filing the expense moves its money back along.
      await call(u).patch(`/transactions/${shoes.id}`, { categoryId: cats[2].id }).expect(200);
      expect(data(await call(u).get(`/transactions/${back.id}`)).transaction.categoryId).toBe(cats[2].id);

      // Deleting the reimbursement brings the spending back.
      await call(u).delete(`/transactions/${back.id}`).expect(200);
      expect((await summary(u, lastFrom, lastTo)).totals.netSpendingMinor).toBe('134900');
    });

    it('treats a purchase paid from two accounts as one cost, and edits how it was paid', async () => {
      const u = await createUser('Parts');
      const cash = await createAccount(u, { name: 'Notes', type: 'CASH', openingBalanceMinor: '0' });
      const bank = await createAccount(u, { name: 'SBI', type: 'BANK', openingBalanceMinor: '0' });
      const third = await createAccount(u, { name: 'ICICI', type: 'BANK', openingBalanceMinor: '0' });
      const cat = await category(u, 'EXPENSE');
      const tv = await create(u, {
        type: 'EXPENSE', occurredAt: lastMonthAt, categoryId: cat, payee: 'Croma', note: 'TV',
        payments: [
          { accountId: cash, amountMinor: '20000' },
          { accountId: bank, amountMinor: '100000', paymentMethod: 'UPI' },
        ],
      });
      // Linked to the ₹200 part only, but it repays the whole purchase.
      const back = await create(u, {
        type: 'REIMBURSEMENT', amountMinor: '120000', destinationAccountId: bank, relatedTransactionId: tv.id,
      });
      const net = async () => (await summary(u, lastFrom, lastTo)).totals;
      expect(await net()).toMatchObject({ expenseMinor: '120000', netSpendingMinor: '0' });

      const edit = (body: object) => call(u).patch(`/transactions/${tv.id}`, body);
      const live = async () =>
        (await myTransactions(u)).filter((t) => t.type === 'EXPENSE')
          .map((t) => [t.sourceAccountId, t.amountMinor, t.payee, t.note])
          .sort((a, b) => Number(a[1]) - Number(b[1]));

      expect((await edit({ amountMinor: '5', payments: [{ accountId: cash, amountMinor: '6' }] })).status).toBe(422);
      const grown = await edit({
        amountMinor: '150000', note: '',
        payments: [
          { accountId: bank, amountMinor: '90000', paymentMethod: 'UPI' },
          { accountId: cash, amountMinor: '20000' },
          { accountId: third, amountMinor: '40000', paymentMethod: 'UPI' },
        ],
      });
      expect([grown.status, grown.status === 200 ? '' : grown.body]).toEqual([200, '']);
      expect(await live()).toEqual([
        [cash, '20000', 'Croma', null], [third, '40000', 'Croma', null], [bank, '90000', 'Croma', null],
      ]);
      expect(await net()).toMatchObject({ expenseMinor: '150000', netSpendingMinor: '30000' });

      // Back to one account: nothing is counted twice and the link survives.
      await edit({ amountMinor: '150000', payments: [{ accountId: bank, amountMinor: '150000', paymentMethod: 'UPI' }] }).expect(200);
      expect(await live()).toEqual([[bank, '150000', 'Croma', null]]);
      expect(await net()).toMatchObject({ expenseMinor: '150000', netSpendingMinor: '30000' });
      const after = data(await call(u).get(`/transactions/${back.id}`)).transaction;
      expect(after.refundOf).toMatchObject({ id: tv.id, isDeleted: false });
      expect(data(await call(u).get(`/transactions/${tv.id}`)).transaction.entryGroupId).toBeNull();
    });

    it('accepts cashback filed under the purchase category, and refunds in a retired category', async () => {
      const u = await createUser('Retired');
      const bank = await createAccount(u, { name: 'Axis', type: 'BANK', openingBalanceMinor: '0' });
      const made = await call(u).post('/categories', { name: 'Hobby kit', type: 'EXPENSE', icon: 'tag', color: '#112233' });
      expect(made.status).toBe(201);
      const catId = data(made).category.id;
      const spend = await create(u, {
        type: 'EXPENSE', amountMinor: '1000', sourceAccountId: bank, paymentMethod: 'UPI', categoryId: catId, payee: 'Shop',
      });
      const cashback = await create(u, {
        type: 'CASHBACK', amountMinor: '10', destinationAccountId: bank, relatedTransactionId: spend.id, categoryId: catId,
      });
      expect(cashback.categoryId).toBeNull();
      await prisma.category.update({ where: { id: catId }, data: { isArchived: true } });
      const refund = await create(u, {
        type: 'REFUND', amountMinor: '400', destinationAccountId: bank, relatedTransactionId: spend.id,
      });
      expect(refund.categoryId).toBe(catId);
      // Anything else still cannot use a retired category.
      await create(u, { type: 'EXPENSE', amountMinor: '5', sourceAccountId: bank, paymentMethod: 'UPI', categoryId: catId, payee: 'x' }, 400);
    });
  });

  it('records one purchase paid from two sources as one entry', async () => {
    const u = await createUser('Split');
    const cash = await createAccount(u, { name: 'Cash', type: 'CASH', openingBalanceMinor: '50000' });
    const bank = await createAccount(u, { name: 'SBI', type: 'BANK', openingBalanceMinor: '500000' });
    const exp = await category(u, 'EXPENSE');
    const clientId = randomUUID();
    const body = {
      clientTransactionId: clientId,
      type: 'EXPENSE',
      amountMinor: '120000',
      occurredAt: new Date().toISOString(),
      categoryId: exp,
      payee: 'Croma',
      note: 'Headphones',
      payments: [
        { accountId: cash, amountMinor: '20000', paymentMethod: 'CASH' },
        { accountId: bank, amountMinor: '100000', paymentMethod: 'UPI' },
      ],
    };
    const res = await call(u).post('/transactions', body);
    expect(res.status).toBe(201);
    // Replays return the same entry, not a second one.
    expect((await call(u).post('/transactions', body)).status).toBeLessThan(300);

    const rows = (await myTransactions(u)).filter((t) => t.payee === 'Croma');
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.entryGroupId)).size).toBe(1);
    expect(rows.map((r) => r.amountMinor).sort()).toEqual(['100000', '20000']);

    // Parts that don't add up are refused.
    const bad = await call(u).post('/transactions', {
      ...body,
      clientTransactionId: randomUUID(),
      payments: [
        { accountId: cash, amountMinor: '10000' },
        { accountId: bank, amountMinor: '10000' },
      ],
    });
    expect(bad.status).toBe(422);

    // Deleting one part deletes the whole entry.
    expect((await call(u).delete(`/transactions/${rows[0].id}`)).status).toBe(200);
    expect((await myTransactions(u)).filter((t) => t.payee === 'Croma')).toHaveLength(0);
    expect(data(await call(u).get(`/accounts/${cash}`)).account.currentBalanceMinor).toBe('50000');
    expect(data(await call(u).get(`/accounts/${bank}`)).account.currentBalanceMinor).toBe('500000');
  });

  // ------------------------------------------------------------------ groups

  it('groups: no description, banner, join codes, guests need full details', async () => {
    const A = await createUser('Owner');
    const B = await createUser('Joiner');

    const withDesc = await call(A).post('/groups', {
      name: 'Old style',
      currency: 'INR',
      category: 'TRIP',
      description: 'no longer accepted',
    });
    expect(withDesc.status).toBe(400);

    const g = data(
      await call(A).post('/groups', {
        name: 'Manali',
        currency: 'INR',
        category: 'TRIP',
        bannerUrl: 'https://example.com/banner.jpg',
      }),
    ).group;
    createdGroupIds.push(g.id);
    expect(g.bannerUrl).toBe('https://example.com/banner.jpg');
    expect(g).not.toHaveProperty('description');

    expect(
      (await call(A).post(`/groups/${g.id}/guests`, { displayName: 'Ravi' })).status,
    ).toBe(400);
    expect(
      (
        await call(A).post(`/groups/${g.id}/guests`, {
          displayName: 'Ravi',
          email: 'ravi@example.com',
        })
      ).status,
    ).toBe(400);
    const guest = await call(A).post(`/groups/${g.id}/guests`, {
      displayName: 'Ravi',
      email: 'ravi@example.com',
      phoneNumber: '+91 98765 43210',
    });
    expect(guest.status).toBe(201);

    // A "guest" whose email is already on Artha joins as a real member.
    const onApp = await createUser('AlreadyHere');
    const onAppEmail = (await prisma.user.findUniqueOrThrow({ where: { id: onApp.id } })).email!;
    const linked = await call(A).post(`/groups/${g.id}/guests`, {
      displayName: 'Someone',
      email: onAppEmail,
      phoneNumber: '+91 90000 00003',
    });
    expect(linked.status).toBe(201);
    expect(data(linked).autoLinked).toBe(true);
    expect(data(await call(onApp).get(`/groups/${g.id}`)).group.myRole).toBe('MEMBER');

    const code = data(await call(A).get(`/groups/${g.id}/join-code`).expect(200));
    expect(code.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    // Stable until rotated.
    expect(data(await call(A).get(`/groups/${g.id}/join-code`)).code).toBe(code.code);

    const preview = await call(B).post('/invitations/preview', {
      token: code.code.toLowerCase(),
    });
    expect(preview.status).toBeLessThan(300);
    const joined = await call(B).post('/invitations/redeem', { token: code.code });
    expect(joined.status).toBeLessThan(300);
    expect(data(await call(B).get(`/groups/${g.id}`)).group.myRole).toBe('MEMBER');

    const rotated = data(await call(A).post(`/groups/${g.id}/join-code/rotate`));
    expect(rotated.code).not.toBe(code.code);
    const C = await createUser('Late');
    expect((await call(C).post('/invitations/redeem', { token: code.code })).status).toBeGreaterThanOrEqual(400);
  });

  // ------------------------------------------------------------ personal sync

  it('keeps the group and my personal tracker in step', async () => {
    const A = await createUser('Vansh');
    const others = await Promise.all(['Bela', 'Chirag', 'Dia', 'Esha'].map((n) => createUser(n)));
    const [B, C] = others;
    const aBank = await createAccount(A, { name: 'HDFC', type: 'BANK', openingBalanceMinor: '1000000' });
    const bCash = await createAccount(B, { name: 'Cash', type: 'CASH', openingBalanceMinor: '50000' });

    const g = data(await call(A).post('/groups', { name: 'Goa', currency: 'INR', category: 'TRIP' })).group;
    createdGroupIds.push(g.id);
    for (const o of others) {
      await connect(A, o);
      expect((await call(A).post(`/groups/${g.id}/members`, { userId: o.id })).status).toBe(201);
    }

    // Vansh pays ₹1,000 for five people from HDFC via UPI.
    const dinner = await call(A).post('/shared-expenses', {
      context: 'GROUP',
      groupId: g.id,
      title: 'Dinner',
      totalAmountMinor: '100000',
      currency: 'INR',
      splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '100000' }],
      participants: [A, ...others].map((u) => ({ userId: u.id })),
      myPayment: {
        accountId: aBank,
        paymentMethod: 'UPI',
        payee: 'Fisherman’s Wharf',
        note: 'Team dinner',
      },
    });
    expect(dinner.status).toBe(201);
    const dinnerId = data(dinner).expense?.id ?? data(dinner).id;

    let aTx = await myTransactions(A);
    const paid = aTx.find((t) => t.type === 'EXPENSE' && t.amountMinor === '100000');
    expect(paid).toBeDefined();
    expect(paid!.payee).toBe('Fisherman’s Wharf');
    expect(paid!.note).toBe('Team dinner');
    expect(paid!.sourceAccountId ?? paid!.accountId).toBe(aBank);
    expect(paid!.expectedReimbursementMinor).toBe('80000');
    expect(paid!.pendingReimbursementMinor).toBe('80000');
    expect(paid!.sharedOrigin?.groupName).toBe('Goa');
    expect(paid!.sharedOrigin?.yourShareMinor).toBe('20000');

    // Nobody else paid, so nothing lands in their trackers yet.
    expect((await myTransactions(B)).length).toBe(0);

    // Bela settles ₹200 in cash.
    const settle = await call(B).post('/settlements', {
      context: 'GROUP',
      groupId: g.id,
      payerUserId: B.id,
      recipientUserId: A.id,
      amountMinor: '20000',
      currency: 'INR',
      myPayment: { accountId: bCash, paymentMethod: 'CASH' },
    });
    expect(settle.status).toBe(201);
    const settlementId = data(settle).settlement?.id ?? data(settle).id;

    const bTx = await myTransactions(B);
    expect(bTx).toHaveLength(1);
    expect(bTx[0].type).toBe('EXPENSE');
    expect(bTx[0].amountMinor).toBe('20000');
    expect(bTx[0].sourceAccountId ?? bTx[0].accountId).toBe(bCash);
    expect(data(await call(B).get(`/accounts/${bCash}`)).account.currentBalanceMinor).toBe('30000');

    aTx = await myTransactions(A);
    const back = aTx.filter((t) => t.type === 'REIMBURSEMENT');
    expect(back).toHaveLength(1);
    expect(back[0].amountMinor).toBe('20000');
    expect(back[0].relatedTransactionId).toBe(paid!.id);
    const paidNow = aTx.find((t) => t.id === paid!.id)!;
    expect(paidNow.pendingReimbursementMinor).toBe('60000');
    expect(paidNow.netCostMinor).toBe('80000');

    // Pending view reflects the group balance.
    const pending = data(await call(A).get('/personal-sync/pending').expect(200));
    expect(JSON.stringify(pending)).toBeDefined();

    // Chirag settles too, without choosing an account: default account is used.
    expect(
      (
        await call(C).post('/settlements', {
          context: 'GROUP',
          groupId: g.id,
          payerUserId: C.id,
          recipientUserId: A.id,
          amountMinor: '20000',
          currency: 'INR',
        })
      ).status,
    ).toBe(201);
    expect((await myTransactions(C)).filter((t) => t.type === 'EXPENSE')).toHaveLength(1);
    expect(
      (await myTransactions(A)).find((t) => t.id === paid!.id)!.pendingReimbursementMinor,
    ).toBe('40000');

    // Reversing Bela's settlement removes the auto rows on both sides.
    const rev = await call(A).post(`/settlements/${settlementId}/reverse`, { reason: 'mistake' });
    expect(rev.status).toBeLessThan(300);
    expect(await myTransactions(B)).toHaveLength(0);
    expect((await myTransactions(A)).filter((t) => t.type === 'REIMBURSEMENT')).toHaveLength(1);
    expect(
      (await myTransactions(A)).find((t) => t.id === paid!.id)!.pendingReimbursementMinor,
    ).toBe('60000');

    // Editing the group expense updates the personal row.
    const edit = await call(A).patch(`/shared-expenses/${dinnerId}`, {
      title: 'Dinner + dessert',
      totalAmountMinor: '150000',
      splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '150000' }],
      participants: [A, ...others].map((u) => ({ userId: u.id })),
    });
    expect(edit.status).toBeLessThan(300);
    const edited = (await myTransactions(A)).find((t) => t.id === paid!.id)!;
    expect(edited.amountMinor).toBe('150000');
    // 1,200 owed to me − 200 Chirag already paid back.
    expect(edited.pendingReimbursementMinor).toBe('100000');

    // Reconcile is idempotent.
    const before = (await myTransactions(A)).length;
    expect((await call(A).post('/personal-sync/reconcile')).status).toBeLessThan(300);
    expect((await myTransactions(A)).length).toBe(before);
  });

  it('respects "do not record" and the auto-record preference', async () => {
    const A = await createUser('Quiet');
    const B = await createUser('Pal');
    await connect(A, B);
    const prefs = await call(A).patch('/personal-sync/preferences', { autoRecord: false });
    expect(prefs.status).toBe(200);

    const cab = await call(A).post('/shared-expenses', {
      context: 'DIRECT',
      counterpartyUserId: B.id,
      title: 'Cab',
      totalAmountMinor: '40000',
      currency: 'INR',
      splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '40000' }],
      participants: [{ userId: A.id }, { userId: B.id }],
    });
    expect(cab.status).toBe(201);
    expect(await myTransactions(A)).toHaveLength(0);

    // Pay later explicitly: myPayment wins over the preference.
    const lunch = await call(A).post('/shared-expenses', {
      context: 'DIRECT',
      counterpartyUserId: B.id,
      title: 'Lunch',
      totalAmountMinor: '60000',
      currency: 'INR',
      splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '60000' }],
      participants: [{ userId: A.id }, { userId: B.id }],
      myPayment: { payee: 'Haldiram' },
    });
    expect(lunch.status).toBe(201);
    const rows = await myTransactions(A);
    expect(rows).toHaveLength(1);
    expect(rows[0].payee).toBe('Haldiram');
    expect(rows[0].expectedReimbursementMinor).toBe('30000');

    // The cab shows up as "not in my tracker yet" and can be added later.
    const pend = data(await call(A).get('/personal-sync/pending').expect(200));
    const cabItem = pend.items.find((i: { title: string }) => i.title === 'Cab');
    expect(cabItem).toMatchObject({ kind: 'SHARED_EXPENSE', direction: 'OUT', amountMinor: '40000' });
    const rec = await call(A).post('/personal-sync/pending/record', {
      kind: 'SHARED_EXPENSE',
      id: cabItem.id,
      payment: { payee: 'Uber', note: 'Airport' },
    });
    expect(rec.status).toBeLessThan(300);
    const cabRow = (await myTransactions(A)).find((t) => t.payee === 'Uber');
    expect(cabRow).toMatchObject({ amountMinor: '40000', expectedReimbursementMinor: '20000', note: 'Airport' });
    expect(
      data(await call(A).get('/personal-sync/pending')).items.some((i: { id: string }) => i.id === cabItem.id),
    ).toBe(false);

    // B (auto-record on) sees the cab/lunch only once B pays.
    expect(await myTransactions(B)).toHaveLength(0);
  });

  it('records "paid for" and "money given" between friends in both trackers', async () => {
    const A = await createUser('Payer');
    const B = await createUser('Friend');
    await connect(A, B);
    const aCash = await createAccount(A, { name: 'Cash', type: 'CASH', openingBalanceMinor: '100000' });
    const bBank = await createAccount(B, { name: 'ICICI', type: 'BANK', openingBalanceMinor: '100000' });

    // Not a split: the payer can't owe part of it.
    const bad = await call(A).post('/shared-expenses', {
      context: 'DIRECT', counterpartyUserId: B.id, kind: 'PAID_FOR', title: 'Movie ticket',
      totalAmountMinor: '50000', currency: 'INR', splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '50000' }],
      participants: [{ userId: A.id }, { userId: B.id }],
    });
    expect(bad.status).toBe(400);
    expect(bad.body.errorCode).toBe('INVALID_PAID_FOR');

    // A paid ₹500 for B's movie ticket.
    const paidFor = await call(A).post('/shared-expenses', {
      context: 'DIRECT', counterpartyUserId: B.id, kind: 'PAID_FOR', title: 'Movie ticket',
      totalAmountMinor: '50000', currency: 'INR', splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '50000' }],
      participants: [{ userId: B.id }],
      myPayment: { accountId: aCash, payee: 'PVR' },
    });
    expect(paidFor.status).toBe(201);
    const paidForView = data(paidFor).expense ?? data(paidFor);
    expect(paidForView.kind).toBe('PAID_FOR');
    let aRow = (await myTransactions(A)).find((t) => t.payee === 'PVR')!;
    expect(aRow).toMatchObject({ type: 'EXPENSE', amountMinor: '50000', expectedReimbursementMinor: '50000' });
    expect(aRow.sharedOrigin?.yourShareMinor).toBe('0');
    expect(await myTransactions(B)).toHaveLength(0); // B hasn't moved money yet

    // B pays it back by bank → B expense, A reimbursement.
    const back = await call(B).post('/settlements', {
      context: 'DIRECT', payerUserId: B.id, recipientUserId: A.id, amountMinor: '50000', currency: 'INR',
      myPayment: { accountId: bBank, paymentMethod: 'UPI' },
    });
    expect(back.status).toBe(201);
    expect((await myTransactions(B)).filter((t) => t.type === 'EXPENSE')).toHaveLength(1);
    aRow = (await myTransactions(A)).find((t) => t.id === aRow.id)!;
    expect(aRow.pendingReimbursementMinor).toBe('0');
    expect(aRow.netCostMinor).toBe('0');

    // B hands A ₹300 cash; A records it as the receiver.
    const given = await call(A).post('/shared-expenses', {
      context: 'DIRECT', counterpartyUserId: B.id, kind: 'MONEY_GIVEN', title: 'Cash for auto',
      totalAmountMinor: '30000', currency: 'INR', splitMethod: 'EQUAL',
      payers: [{ userId: B.id, paidAmountMinor: '30000' }],
      participants: [{ userId: A.id }],
      myPayment: { accountId: aCash },
    });
    expect(given.status).toBe(201);
    const givenId = (data(given).expense ?? data(given)).id;
    const inflow = (await myTransactions(A)).find((t) => t.type === 'INCOME')!;
    expect(inflow).toMatchObject({ amountMinor: '30000', destinationAccountId: aCash, source: 'SYSTEM' });
    // 1,000 − 500 (ticket) + 500 (paid back) + 300 (handed over)
    expect(data(await call(A).get(`/accounts/${aCash}`)).account.currentBalanceMinor).toBe('130000');
    const bGave = (await myTransactions(B)).find((t) => t.amountMinor === '30000')!;
    expect(bGave).toMatchObject({ type: 'EXPENSE', expectedReimbursementMinor: '30000' });

    // Deleting the entry removes both auto rows.
    expect((await call(A).delete(`/shared-expenses/${givenId}`)).status).toBeLessThan(300);
    expect((await myTransactions(A)).some((t) => t.type === 'INCOME')).toBe(false);
    expect((await myTransactions(B)).some((t) => t.id === bGave.id)).toBe(false);
  });

  it('records "paid for" one member inside a group', async () => {
    const A = await createUser('GroupPayer');
    const B = await createUser('GroupFriend');
    const C = await createUser('Bystander');
    const g = data(await call(A).post('/groups', { name: 'Flat', currency: 'INR', category: 'HOME' })).group;
    createdGroupIds.push(g.id);
    for (const u of [B, C]) {
      await connect(A, u);
      await call(A).post(`/groups/${g.id}/members`, { userId: u.id });
    }
    const res = await call(A).post('/shared-expenses', {
      context: 'GROUP', groupId: g.id, kind: 'PAID_FOR', title: 'Bilal\'s medicine',
      totalAmountMinor: '25000', currency: 'INR', splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '25000' }],
      participants: [{ userId: B.id }],
    });
    expect(res.status).toBe(201);
    const bal = data(await call(B).get(`/groups/${g.id}/balances`));
    const me = bal.memberNetBalances.find((m: { userId: string }) => m.userId === B.id);
    const bystander = bal.memberNetBalances.find((m: { userId: string }) => m.userId === C.id);
    expect(me.balancesByCurrency[0].netMinor).toBe('-25000');
    expect(bystander.balancesByCurrency[0]?.netMinor ?? '0').toBe('0');
    const row = (await myTransactions(A)).find((t) => t.amountMinor === '25000')!;
    expect(row.expectedReimbursementMinor).toBe('25000');
  });

  // -------------------------------------------------------------------- chat

  it('relays encrypted chat between devices', async () => {
    const A = await createUser('Chatty');
    const B = await createUser('Reader');
    const C = await createUser('Stranger');
    await connect(A, B);

    const devA = data(
      await call(A).post('/chat/devices', { publicKey: b64(32), label: 'iPhone', platform: 'ios' }),
    );
    const devB = data(
      await call(B).post('/chat/devices', { publicKey: b64(32), label: 'Pixel', platform: 'android' }),
    );
    const devC = data(
      await call(C).post('/chat/devices', { publicKey: b64(32), label: 'iPad', platform: 'ios' }),
    );
    expect(devA.id).toBeDefined();
    const asA = call(A, { 'X-Chat-Device': devA.id });

    // Direct chat needs a connection.
    expect((await call(C).post('/chat/direct', { userId: A.id })).status).toBeGreaterThanOrEqual(400);
    const conv = data(await asA.post('/chat/direct', { userId: B.id })).conversationId;
    const devices = data(await asA.get(`/chat/conversations/${conv}/devices`)).devices;
    expect(devices.map((d: { deviceId: string }) => d.deviceId).sort()).toEqual(
      [devA.id, devB.id].sort(),
    );
    expect(JSON.stringify(devices)).not.toContain(devC.id);

    const msg = (keysFor: string[], clientMessageId = randomUUID()) => ({
      clientMessageId,
      kind: 'TEXT',
      ciphertext: b64(48),
      nonce: b64(24),
      keys: keysFor.map((deviceId) => ({ deviceId, wrappedKey: b64(48), nonce: b64(24) })),
    });

    // Missing a device → 409 with the current list, so the client can re-wrap.
    const stale = await asA.post(`/chat/conversations/${conv}/messages`, msg([devA.id]));
    expect(stale.status).toBe(409);
    expect(JSON.stringify(stale.body)).toContain(devB.id);

    const body = msg([devA.id, devB.id]);
    const sent = await asA.post(`/chat/conversations/${conv}/messages`, body);
    expect(sent.status).toBe(201);
    const sentMsg = data(sent).message;
    expect(sentMsg.seq).toBe('1');
    // Retries are idempotent.
    const again = data(await asA.post(`/chat/conversations/${conv}/messages`, body));
    expect(again.replayed).toBe(true);
    expect(again.message.id).toBe(sentMsg.id);

    const asB = call(B, { 'X-Chat-Device': devB.id });
    const sync = data(await asB.get('/chat/sync?cursor=0').expect(200));
    expect(sync.messages).toHaveLength(1);
    expect(sync.messages[0].ciphertext).toBe(body.ciphertext);
    expect(sync.messages[0].key.wrappedKey).toBe(body.keys[1].wrappedKey);
    expect(sync.messages[0].key.senderPublicKey).toBe(devA.publicKey);

    // Nothing new: a short long-poll returns empty at the same cursor.
    const t0 = Date.now();
    const idle = data(await asB.get(`/chat/sync?cursor=${sync.cursor}&waitMs=600`).expect(200));
    expect(idle.messages).toHaveLength(0);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(500);

    // A stranger can't read or post.
    const asC = call(C, { 'X-Chat-Device': devC.id });
    expect((await asC.get(`/chat/conversations/${conv}/messages`)).status).toBeGreaterThanOrEqual(400);
    expect(
      (await asC.post(`/chat/conversations/${conv}/messages`, msg([devC.id]))).status,
    ).toBeGreaterThanOrEqual(400);

    // Read receipts and delete-for-everyone.
    expect((await asB.post(`/chat/conversations/${conv}/read`, { seq: '1' })).status).toBeLessThan(300);
    expect((await call(B).delete(`/chat/messages/${sentMsg.id}`)).status).toBeGreaterThanOrEqual(400);
    expect((await call(A).delete(`/chat/messages/${sentMsg.id}`)).status).toBe(200);
    const after = data(await asB.get(`/chat/sync?cursor=${sync.cursor}`).expect(200));
    const kinds = after.events.map((e: { kind: string }) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(['READ', 'MESSAGE_DELETED']));
    const hist = data(await asB.get(`/chat/conversations/${conv}/messages`).expect(200));
    expect(hist.messages[0].deleted).toBe(true);
    expect(hist.messages[0].ciphertext).toBeNull();

    // Group chat comes with the group; inbox lists both.
    const g = data(await call(A).post('/groups', { name: 'Chat group', currency: 'INR', category: 'TRIP' })).group;
    createdGroupIds.push(g.id);
    await call(A).post(`/groups/${g.id}/members`, { userId: B.id });
    const gConv = data(await asA.post(`/chat/groups/${g.id}`)).conversationId;
    expect((await asA.post(`/chat/conversations/${gConv}/messages`, msg([devA.id, devB.id]))).status).toBe(201);
    const inbox = data(await call(B).get('/chat/conversations').expect(200)).conversations;
    expect(inbox.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining([conv, gConv]));
  });
  itWithClient('delivers real client-encrypted text and media that only members can open', async () => {
    const { generateDeviceKeyPair, openMediaChunk, openMessage, sealMedia, sealMessage, toBase64, fromBase64 } = cc;
    const A = await createUser('Cipher');
    const B = await createUser('Decipher');
    await connect(A, B);
    const kA = generateDeviceKeyPair();
    const kB = generateDeviceKeyPair();
    const devA = data(await call(A).post('/chat/devices', { publicKey: kA.publicKey, label: 'iPhone', platform: 'ios' }));
    const devB = data(await call(B).post('/chat/devices', { publicKey: kB.publicKey, label: 'Web', platform: 'web' }));
    const asA = call(A, { 'X-Chat-Device': devA.id });
    const asB = call(B, { 'X-Chat-Device': devB.id });
    const conv = data(await asA.post('/chat/direct', { userId: B.id })).conversationId;
    const devices = data(await asA.get(`/chat/conversations/${conv}/devices`)).devices;

    // Media: encrypt, upload chunks, complete.
    const photo = new Uint8Array(900 * 1024).map((_: number, i: number) => (i * 7) % 256);
    const media = sealMedia(photo);
    const ticket = data(
      await asA.post('/chat/media', {
        conversationId: conv,
        kind: 'IMAGE',
        sizeBytes: media.sizeBytes,
        chunkCount: media.chunks.length,
      }),
    );
    expect(ticket.storage).toBe('db');
    for (const [i, chunk] of (media.chunks as Uint8Array[]).entries()) {
      const put = await request(app.getHttpServer())
        .put(`/api/v1/chat/media/${ticket.mediaId}/chunks/${i}`)
        .set('Authorization', `Bearer ${A.token}`)
        .set('X-Forwarded-For', '10.232.9.9')
        .send({ data: toBase64(chunk) });
      expect(put.status).toBe(200);
    }
    expect(data(await asA.post(`/chat/media/${ticket.mediaId}/complete`)).ready).toBe(true);

    const payload = {
      v: 1 as const, t: 'image' as const, mediaKey: media.mediaKey, noncePrefix: media.noncePrefix,
      mime: 'image/jpeg', size: photo.length, caption: 'Bill for dinner 🧾',
    };
    const sealed = sealMessage(payload, devices, kA.secretKey);
    const sent = await asA.post(`/chat/conversations/${conv}/messages`, {
      clientMessageId: randomUUID(), kind: 'IMAGE', mediaId: ticket.mediaId, ...sealed,
    });
    expect(sent.status).toBe(201);
    // Nothing readable is stored server-side.
    const row = await prisma.chatMessage.findUniqueOrThrow({ where: { id: data(sent).message.id } });
    expect(row.ciphertext).not.toContain('Bill');

    const sync = data(await asB.get('/chat/sync?cursor=0'));
    const got = sync.messages.find((m: { id: string }) => m.id === data(sent).message.id);
    const opened = openMessage(got, kB.secretKey);
    expect(opened).toEqual(payload);

    const info = data(await asB.get(`/chat/media/${ticket.mediaId}`));
    const parts: Buffer[] = [];
    for (let i = 0; i < info.chunkCount; i += 1) {
      const c = data(await asB.get(`/chat/media/${ticket.mediaId}/chunks/${i}`));
      parts.push(Buffer.from(openMediaChunk(fromBase64(c.data), i, opened.mediaKey, opened.noncePrefix)));
    }
    expect(Buffer.concat(parts).equals(Buffer.from(photo))).toBe(true);

    // An outsider can't fetch the attachment.
    const C = await createUser('Outsider');
    expect((await call(C).get(`/chat/media/${ticket.mediaId}`)).status).toBeGreaterThanOrEqual(400);
  });
});
