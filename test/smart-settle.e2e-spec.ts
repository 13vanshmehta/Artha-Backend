import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { UserStatus } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureArthaApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

const EMAIL_DOMAIN = 'smart-settle.e2e.test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function data(res: { body: any }): any {
  return res.body?.success === true ? res.body.data : res.body;
}

interface TestUser {
  id: string;
  token: string;
}

describe('Smart Settle & Explainable Debt Optimization (E2E)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
  let config: ConfigService;
  let ipSeq = 1;
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  const call = (user: TestUser) => {
    const server = app.getHttpServer();
    const ip = `10.220.0.${(ipSeq++ % 240) + 1}`;
    const auth = (r: request.Test) =>
      r.set('Authorization', `Bearer ${user.token}`).set('X-Forwarded-For', ip);
    return {
      get: (url: string) => auth(request(server).get(`/api/v1${url}`)),
      post: (url: string, body?: object) =>
        auth(request(server).post(`/api/v1${url}`)).send(body ?? {}),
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
      data: {
        userId: user.id,
        deviceName: 'e2e',
        expiresAt: new Date(Date.now() + 3_600_000),
      },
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
    if (createdGroupIds.length > 0) {
      await prisma.collaborativeLedgerEntry.deleteMany({
        where: { groupId: { in: createdGroupIds } },
      });
      await prisma.balanceProjection.deleteMany({
        where: { groupId: { in: createdGroupIds } },
      });
      await prisma.settlement.deleteMany({
        where: { groupId: { in: createdGroupIds } },
      });
      await prisma.sharedExpense.deleteMany({
        where: { groupId: { in: createdGroupIds } },
      });
      await prisma.expenseGroup.deleteMany({
        where: { id: { in: createdGroupIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.debtOptimizationPlan.deleteMany({
        where: { createdById: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await app.close();
  });

  it('previews, simulates, authorizes, executes, confirms, and audits a chained Smart Settle plan', async () => {
    const A = await createUser('Alice');
    const B = await createUser('Bob');
    const C = await createUser('Charlie');
    const D = await createUser('Dave');
    const outsider = await createUser('Outsider');

    // Create group & add B, C, D
    const gRes = await call(A).post('/groups', {
      name: 'Smart Settle Group',
      currency: 'INR',
      simplifyDebts: true,
    });
    expect(gRes.status).toBe(201);
    const groupId = data(gRes).group.id;
    createdGroupIds.push(groupId);

    for (const member of [B, C, D]) {
      const mRes = await call(A).post(`/groups/${groupId}/members`, {
        userId: member.id,
      });
      expect(mRes.status).toBe(201);
    }

    // Create §6 chain: D owes A 7000, B owes C 3000, C owes D 5000
    await call(A).post('/shared-expenses', {
      context: 'GROUP',
      groupId,
      title: 'Hotel',
      totalAmountMinor: '700000',
      currency: 'INR',
      splitMethod: 'EXACT',
      payers: [{ userId: A.id, paidAmountMinor: '700000' }],
      participants: [{ userId: D.id, exactAmountMinor: '700000' }],
    });
    await call(C).post('/shared-expenses', {
      context: 'GROUP',
      groupId,
      title: 'Cab',
      totalAmountMinor: '300000',
      currency: 'INR',
      splitMethod: 'EXACT',
      payers: [{ userId: C.id, paidAmountMinor: '300000' }],
      participants: [{ userId: B.id, exactAmountMinor: '300000' }],
    });
    await call(D).post('/shared-expenses', {
      context: 'GROUP',
      groupId,
      title: 'Dinner',
      totalAmountMinor: '500000',
      currency: 'INR',
      splitMethod: 'EXACT',
      payers: [{ userId: D.id, paidAmountMinor: '500000' }],
      participants: [{ userId: C.id, exactAmountMinor: '500000' }],
    });

    // Outsider cannot preview unauthorized group
    const outsiderPreview = await call(outsider).post('/smart-settle/preview', {
      scopeType: 'GROUP',
      groupId,
      currency: 'INR',
    });
    expect(outsiderPreview.status).toBe(403);

    // 1. Preview (read-only)
    const previewRes = await call(A).post('/smart-settle/preview', {
      scopeType: 'GROUP',
      groupId,
      currency: 'INR',
    });
    expect(previewRes.status).toBe(201);
    const preview = data(previewRes).preview;
    expect(preview.status).toBe('PREVIEW');
    expect(preview.optimizedEdges).toHaveLength(3);
    expect(preview.metrics.originalMoneyMovementMinor).toBe('1500000');
    expect(preview.metrics.optimizedMoneyMovementMinor).toBe('700000');

    const bToAEdge = preview.optimizedEdges.find(
      (e: { fromUserId: string; toUserId: string }) =>
        e.fromUserId === B.id && e.toUserId === A.id,
    );
    expect(bToAEdge).toBeDefined();
    expect(bToAEdge.amountMinor).toBe('300000');

    // 2. Simulate partial payment (no DB mutation)
    const simRes = await call(A).post('/smart-settle/simulate', {
      scopeType: 'GROUP',
      groupId,
      currency: 'INR',
      hypotheticalPayments: [{ edgeId: bToAEdge.id, amountMinor: '100000' }],
    });
    expect(simRes.status).toBe(201);
    expect(data(simRes).simulation.simulatedRemainingMovementMinor).toBe(
      '600000',
    );

    // 3. Create persistent plan
    const planRes = await call(A).post('/smart-settle/plans', {
      scopeType: 'GROUP',
      groupId,
      currency: 'INR',
      clientRequestId: `plan-${randomUUID()}`,
    });
    expect(planRes.status).toBe(201);
    const planId = data(planRes).plan.id;
    expect(data(planRes).plan.status).toBe('PENDING_AUTHORIZATION');

    const scope = { planId, edgeId: bToAEdge.id, debtorId: B.id, currency: 'INR' };
    expect((await call(A).post('/payment-requests', scope)).status).toBe(400);
    expect(data(await call(B).get('/smart-settle/plans')).plans).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: planId })]),
    );

    // 4. Approve by B, C, D -> transitions to READY
    for (const member of [B, C, D]) {
      const authRes = await call(member).post(
        `/smart-settle/plans/${planId}/authorize`,
        { approve: true },
      );
      expect(authRes.status).toBe(201);
    }
    const readyPlan = await call(A).get(`/smart-settle/plans/${planId}`);
    expect(data(readyPlan).plan.status).toBe('READY');

    const ordinary = await call(A).post('/payment-requests', { groupId, debtorId: B.id });
    expect(ordinary.status).toBe(409);
    const link = await call(A).post('/payment-requests', scope);
    expect(link.status).toBe(201);
    expect(data(link).paymentRequest.amountMinor).toBe('300000');

    // 5. Graph & explanation endpoints
    const graphRes = await call(A).get(`/smart-settle/plans/${planId}/graph`);
    expect(graphRes.status).toBe(200);
    expect(data(graphRes).optimizedEdges).toHaveLength(3);

    const expRes = await call(A).get(
      `/smart-settle/plans/${planId}/payments/${bToAEdge.id}/explanation`,
    );
    expect(expRes.status).toBe(200);
    expect(data(expRes).explanation.chainSteps).toHaveLength(3);

    // 6. Record B -> A ₹3,000 payment (idempotent)
    const payReqId = `pay-${randomUUID()}`;
    const payRes = await call(B).post(`/smart-settle/plans/${planId}/payments`, {
      clientRequestId: payReqId,
      edgeId: bToAEdge.id,
      amountMinor: '300000',
      settledAt: new Date().toISOString(),
      paymentMethod: 'UPI',
    });
    expect(payRes.status).toBe(201);
    const settlementId = data(payRes).settlementId;

    // 7. Confirm payment by A
    const confirmRes = await call(A).post(
      `/smart-settle/plans/${planId}/payments/${settlementId}/confirm`,
      { confirmed: true },
    );
    expect(confirmRes.status).toBe(201);
    expect(data(confirmRes).plan.status).toBe('PARTIALLY_COMPLETED');

    const updated = await call(B).get('/payment-requests/link/' + data(link).token);
    expect(data(updated).paymentRequest.status).toBe('SETTLED');

    // 8. Audit trail
    const auditRes = await call(A).get(`/smart-settle/plans/${planId}/audit`);
    expect(auditRes.status).toBe(200);
    expect(data(auditRes).audit.events.length).toBeGreaterThanOrEqual(4);
  });

  async function makeGroup(owner: TestUser, name: string, members: TestUser[]) {
    const gRes = await call(owner).post('/groups', { name, currency: 'INR' });
    expect(gRes.status).toBe(201);
    const id = data(gRes).group.id as string;
    createdGroupIds.push(id);
    for (const m of members) {
      const r = await call(owner).post(`/groups/${id}/members`, { userId: m.id });
      expect(r.status).toBe(201);
    }
    return id;
  }

  async function owe(payer: TestUser, debtor: TestUser, groupId: string, amount: string, title: string) {
    const r = await call(payer).post('/shared-expenses', {
      context: 'GROUP',
      groupId,
      title,
      totalAmountMinor: amount,
      currency: 'INR',
      splitMethod: 'EXACT',
      payers: [{ userId: payer.id, paidAmountMinor: amount }],
      participants: [{ userId: debtor.id, exactAmountMinor: amount }],
    });
    expect(r.status).toBe(201);
  }

  async function groupNets(viewer: TestUser, groupId: string): Promise<Record<string, string>> {
    const r = await call(viewer).get(`/groups/${groupId}/balances`);
    expect(r.status).toBe(200);
    const out: Record<string, string> = {};
    for (const cur of data(r).currencies) {
      for (const m of cur.memberBalances) out[m.userId] = m.netBalanceMinor;
    }
    return out;
  }

  it('settles across groups through a bridge member and keeps every group balance correct', async () => {
    const Dev = await createUser('Dev');
    const Jay = await createUser('Jay');
    const Kim = await createUser('Kim');

    // Goa: Dev owes Jay ₹500. Flatmates: Jay owes Kim ₹500. Jay is even overall.
    const goa = await makeGroup(Jay, 'Goa Trip', [Dev]);
    const flat = await makeGroup(Kim, 'Flatmates', [Jay]);
    await owe(Jay, Dev, goa, '50000', 'Scooter rental');
    await owe(Kim, Jay, flat, '50000', 'Groceries');

    // Dev is not in Flatmates, so he cannot optimize across it.
    const denied = await call(Dev).post('/smart-settle/preview', {
      scopeType: 'SELECTED_GROUPS',
      groupIds: [goa, flat],
      currency: 'INR',
    });
    expect(denied.status).toBe(403);

    // Jay, the member both groups share, starts the plan.
    const preview = data(
      await call(Jay).post('/smart-settle/preview', {
        scopeType: 'SELECTED_GROUPS',
        groupIds: [goa, flat],
        currency: 'INR',
      }),
    ).preview;
    expect(preview.algorithmVersion).toBe('artha-opt-v2');
    expect(preview.optimizedEdges).toHaveLength(1);
    const edge = preview.optimizedEdges[0];
    expect([edge.fromUserId, edge.toUserId]).toEqual([Dev.id, Kim.id]);
    expect(edge.bookings.map((b: { contextLabel: string }) => b.contextLabel)).toEqual(['Goa Trip', 'Flatmates']);
    expect(preview.metrics.directOnlyTransferCount).toBe(2);
    expect(preview.metrics.optimality).toBe('OPTIMAL');

    const plan = data(
      await call(Jay).post('/smart-settle/plans', {
        scopeType: 'SELECTED_GROUPS',
        groupIds: [goa, flat],
        currency: 'INR',
        clientRequestId: `plan-${randomUUID()}`,
      }),
    ).plan;
    // Jay is not a payer or payee, but his group balances change: he must approve.
    expect(plan.approvals.map((a: { userId: string }) => a.userId).sort()).toEqual(
      [Dev.id, Jay.id, Kim.id].sort(),
    );

    // Cannot execute before everyone approves.
    const early = await call(Dev).post(`/smart-settle/plans/${plan.id}/payments`, {
      clientRequestId: `pay-${randomUUID()}`,
      edgeId: edge.id,
      amountMinor: '50000',
      settledAt: new Date().toISOString(),
      paymentMethod: 'UPI',
    });
    expect(early.status).toBe(400);
    expect(early.body.error?.errorCode ?? early.body.errorCode).toBe('PLAN_NOT_AUTHORIZED');

    for (const u of [Dev, Kim]) {
      expect((await call(u).post(`/smart-settle/plans/${plan.id}/authorize`, { approve: true })).status).toBe(201);
    }

    // Partial payment ₹200, then the rest.
    const pay1 = await call(Dev).post(`/smart-settle/plans/${plan.id}/payments`, {
      clientRequestId: `pay-${randomUUID()}`,
      edgeId: edge.id,
      amountMinor: '20000',
      settledAt: new Date().toISOString(),
      paymentMethod: 'UPI',
    });
    expect(pay1.status).toBe(201);
    expect(data(pay1).plan.isStale).toBe(false); // own bookings don't make it stale
    expect(await groupNets(Jay, goa)).toMatchObject({ [Dev.id]: '-30000', [Jay.id]: '30000' });
    expect(await groupNets(Jay, flat)).toMatchObject({ [Jay.id]: '-30000', [Kim.id]: '30000' });

    const kimView = data(await call(Kim).get(`/smart-settle/plans/${plan.id}`)).plan;
    expect(kimView.optimizedEdges[0].pendingConfirmations).toHaveLength(1);
    expect(kimView.optimizedEdges[0].pendingConfirmations[0].amountMinor).toBe('20000');

    // Only the recipient may confirm.
    const wrongConfirm = await call(Jay).post(
      `/smart-settle/plans/${plan.id}/payments/${data(pay1).settlementId}/confirm`,
      { confirmed: true },
    );
    expect(wrongConfirm.status).toBe(403);

    // Kim rejects the first payment: every per-group booking is reversed.
    const reject = await call(Kim).post(
      `/smart-settle/plans/${plan.id}/payments/${data(pay1).settlementId}/confirm`,
      { confirmed: false, reason: 'Not received' },
    );
    expect(reject.status).toBe(201);
    expect(data(reject).plan.optimizedEdges[0].remainingAmountMinor).toBe('50000');
    expect(await groupNets(Jay, goa)).toMatchObject({ [Dev.id]: '-50000', [Jay.id]: '50000' });
    expect(await groupNets(Jay, flat)).toMatchObject({ [Jay.id]: '-50000', [Kim.id]: '50000' });

    const pay2 = await call(Dev).post(`/smart-settle/plans/${plan.id}/payments`, {
      clientRequestId: `pay-${randomUUID()}`,
      edgeId: edge.id,
      amountMinor: '50000',
      settledAt: new Date().toISOString(),
      paymentMethod: 'UPI',
    });
    expect(pay2.status).toBe(201);
    const confirm = await call(Kim).post(
      `/smart-settle/plans/${plan.id}/payments/${data(pay2).settlementId}/confirm`,
      { confirmed: true },
    );
    expect(confirm.status).toBe(201);
    expect(data(confirm).plan.status).toBe('COMPLETED');

    expect(await groupNets(Jay, goa)).toMatchObject({ [Dev.id]: '0', [Jay.id]: '0' });
    expect(await groupNets(Jay, flat)).toMatchObject({ [Jay.id]: '0', [Kim.id]: '0' });
  });

  it('applies zero-cash netting for debts that cancel across groups', async () => {
    const A = await createUser('Asha');
    const B = await createUser('Bilal');
    const g1 = await makeGroup(A, 'Road Trip', [B]);
    const g2 = await makeGroup(B, 'Office Lunches', [A]);
    await owe(B, A, g1, '70000', 'Fuel'); // A owes B ₹700 in Road Trip
    await owe(A, B, g2, '50000', 'Thali'); // B owes A ₹500 in Office Lunches

    const plan = data(
      await call(A).post('/smart-settle/plans', {
        scopeType: 'SELECTED_GROUPS',
        groupIds: [g1, g2],
        currency: 'INR',
        clientRequestId: `plan-${randomUUID()}`,
      }),
    ).plan;
    expect(plan.optimizedEdges).toHaveLength(1);
    expect(plan.optimizedEdges[0].amountMinor).toBe('20000');
    expect(plan.nettingEntries).toHaveLength(1);
    expect(plan.nettingEntries[0].amountMinor).toBe('50000');

    await call(B).post(`/smart-settle/plans/${plan.id}/authorize`, { approve: true });

    const applied = await call(B).post(`/smart-settle/plans/${plan.id}/netting/apply`);
    expect(applied.status).toBe(201);
    expect(data(applied).plan.nettingAppliedAt).not.toBeNull();
    expect(data(applied).plan.isStale).toBe(false);
    expect((await call(A).post(`/smart-settle/plans/${plan.id}/netting/apply`)).status).toBe(400);

    // Netting cleared ₹500 in each group; only the ₹200 cash payment is left.
    expect(await groupNets(A, g1)).toMatchObject({ [A.id]: '-20000', [B.id]: '20000' });
    expect(await groupNets(A, g2)).toMatchObject({ [A.id]: '0', [B.id]: '0' });

    const pay = await call(A).post(`/smart-settle/plans/${plan.id}/payments`, {
      clientRequestId: `pay-${randomUUID()}`,
      edgeId: plan.optimizedEdges[0].id,
      amountMinor: '20000',
      settledAt: new Date().toISOString(),
      paymentMethod: 'UPI',
    });
    expect(pay.status).toBe(201);
    const done = await call(B).post(
      `/smart-settle/plans/${plan.id}/payments/${data(pay).settlementId}/confirm`,
      { confirmed: true },
    );
    expect(data(done).plan.status).toBe('COMPLETED');
    expect(await groupNets(A, g1)).toMatchObject({ [A.id]: '0', [B.id]: '0' });
  });

  it('marks a READY plan stale when someone adds an expense, and blocks execution', async () => {
    const A = await createUser('Ana');
    const B = await createUser('Ben');
    const g = await makeGroup(A, 'Stale Check', [B]);
    await owe(A, B, g, '10000', 'Snacks');
    const plan = data(
      await call(B).post('/smart-settle/plans', {
        scopeType: 'GROUP',
        groupId: g,
        currency: 'INR',
        clientRequestId: `plan-${randomUUID()}`,
      }),
    ).plan;
    await call(A).post(`/smart-settle/plans/${plan.id}/authorize`, { approve: true });
    await owe(A, B, g, '5000', 'Coffee');

    const fresh = data(await call(A).get(`/smart-settle/plans/${plan.id}`)).plan;
    expect(fresh.status).toBe('READY');
    expect(fresh.isStale).toBe(true);
    const pay = await call(B).post(`/smart-settle/plans/${plan.id}/payments`, {
      clientRequestId: `pay-${randomUUID()}`,
      edgeId: plan.optimizedEdges[0].id,
      amountMinor: '10000',
      settledAt: new Date().toISOString(),
      paymentMethod: 'UPI',
    });
    expect(pay.status).toBe(409);
  });
});
