import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { ConnectionStatus, UserStatus } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureArthaApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Groups screen contract: the payloads here are the ones the mobile client
 * sends (frontend/src/api/*.ts), so a drift between the two fails this suite.
 */
const EMAIL_DOMAIN = 'groups-people.e2e.test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function data(res: { body: any }): any {
  return res.body?.success === true ? res.body.data : res.body;
}

/**
 * CAPTURE_FIXTURES_DIR=<dir> writes the real responses the client parses, for
 * the frontend's contract tests (frontend/__tests__/fixtures/groupsContract.json).
 */
const captured: Record<string, unknown> = {};
function capture<T>(name: string, payload: T): T {
  captured[name] = payload;
  return payload;
}

interface TestUser {
  id: string;
  token: string;
}

describe('Groups screen: balances, people hub, settle-with-person (E2E)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
  let config: ConfigService;
  let ipSeq = 1;
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  const call = (user: TestUser) => {
    const server = app.getHttpServer();
    const ip = `10.231.0.${(ipSeq++ % 240) + 1}`;
    const auth = (r: request.Test) =>
      r.set('Authorization', `Bearer ${user.token}`).set('X-Forwarded-For', ip);
    return {
      get: (url: string) => auth(request(server).get(`/api/v1${url}`)),
      post: (url: string, body?: object) =>
        auth(request(server).post(`/api/v1${url}`)).send(body ?? {}),
      patch: (url: string, body?: object) =>
        auth(request(server).patch(`/api/v1${url}`)).send(body ?? {}),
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
    const dir = process.env.CAPTURE_FIXTURES_DIR;
    if (dir) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require('node:fs') as typeof import('node:fs');
      fs.writeFileSync(`${dir}/groupsContract.json`, `${JSON.stringify(captured, null, 2)}\n`);
    }
    const pairFilter = { OR: [{ groupId: { in: createdGroupIds } }, { actorId: { in: createdUserIds } }] };
    await prisma.collaborativeLedgerEntry.deleteMany({ where: pairFilter });
    await prisma.balanceProjection.deleteMany({
      where: {
        OR: [
          { groupId: { in: createdGroupIds } },
          { userId: { in: createdUserIds } },
        ],
      },
    });
    await prisma.settlement.deleteMany({ where: { createdById: { in: createdUserIds } } });
    await prisma.sharedExpense.deleteMany({ where: { createdById: { in: createdUserIds } } });
    await prisma.expenseGroup.deleteMany({ where: { id: { in: createdGroupIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await app.close();
  });

  it('serves the group screen contract, the people hub and settle-with-person with offsets', async () => {
    const A = await createUser('Asha');
    const B = await createUser('Bilal');
    const C = await createUser('Chitra');
    await connect(A, B);

    // UPI IDs: set through the real profile endpoint (lower-cased on save).
    const upi = await call(B).patch('/auth/me', { upiId: 'Bilal@OkAxis' });
    expect(upi.status).toBe(200);
    expect(JSON.stringify(upi.body)).toContain('bilal@okaxis');
    expect((await call(C).patch('/auth/me', { upiId: 'not a vpa' })).status).toBe(400);
    await call(C).patch('/auth/me', { upiId: 'chitra@ybl' });

    capture('viewers', { asha: A.id, bilal: B.id, chitra: C.id });
    const g = data(await call(A).post('/groups', { name: 'Goa', currency: 'INR', category: 'TRIP' }));
    const gid = g.group.id as string;
    createdGroupIds.push(gid);
    await call(A).post(`/groups/${gid}/members`, { userId: B.id });
    await call(A).post(`/groups/${gid}/members`, { userId: C.id });
    const guest = data(await call(A).post(`/groups/${gid}/guests`, {
      displayName: 'Guest Gita',
      email: `gita-${randomUUID().slice(0, 8)}@${EMAIL_DOMAIN}`,
      phoneNumber: '+91 90000 00001',
    })).guest;

    // A pays ₹900 for A, B, C → B and C each owe A ₹300.
    const dinner = await call(A).post('/shared-expenses', {
      context: 'GROUP',
      groupId: gid,
      title: 'Dinner',
      totalAmountMinor: '90000',
      currency: 'INR',
      splitMethod: 'EQUAL',
      payers: [{ userId: A.id, paidAmountMinor: '90000' }],
      participants: [{ userId: A.id }, { userId: B.id }, { userId: C.id }],
    });
    expect(dinner.status).toBe(201);

    // Direct: B pays ₹1,000 for A and B → A owes B ₹500 directly.
    const cab = await call(B).post('/shared-expenses', {
      context: 'DIRECT',
      counterpartyUserId: A.id,
      title: 'Cab',
      totalAmountMinor: '100000',
      currency: 'INR',
      splitMethod: 'EQUAL',
      payers: [{ userId: B.id, paidAmountMinor: '100000' }],
      participants: [{ userId: A.id }, { userId: B.id }],
    });
    expect(cab.status).toBe(201);

    // --- getGroup: role and spending ---------------------------------------
    const detailA = capture('getGroup', data(await call(A).get(`/groups/${gid}`))).group;
    expect(detailA.myRole).toBe('OWNER');
    expect(detailA.memberCount).toBe(4);
    expect(detailA.guests).toHaveLength(1);
    expect(detailA.totalSpendingMinor).toBe('90000');
    expect(data(await call(B).get(`/groups/${gid}`)).group.myRole).toBe('MEMBER');

    // --- group balances in the contract shape -------------------------------
    const bal = capture('groupBalancesAsBilal', data(await call(B).get(`/groups/${gid}/balances`)));
    expect(bal.simplifyDebts).toBe(false);
    expect(bal.memberNetBalances).toHaveLength(4); // includes the guest at zero
    expect(bal.memberNetBalances[0].userId).toBe(B.id); // viewer first
    const gita = bal.memberNetBalances.find((m: any) => m.guestIdentityId === guest.id);
    expect(gita.isGuest).toBe(true);
    expect(gita.memberId).toBe(guest.id);
    expect(gita.balancesByCurrency[0]).toMatchObject({ currency: 'INR', netMinor: '0', direction: 'SETTLED' });
    expect(bal.rawBalances).toHaveLength(2);
    const bToA = bal.rawBalances.find((d: any) => d.fromUserId === B.id);
    expect(bToA).toMatchObject({
      toUserId: A.id,
      fromDisplayName: 'Bilal',
      toDisplayName: 'Asha',
      amountMinor: '30000',
      currency: 'INR',
      fromMemberId: B.id,
    });
    // The payee's UPI is shown to the payer only.
    expect(bToA.toUpiId).toBeNull(); // A has no UPI ID
    expect(bal.suggestedRepayments).toEqual(bal.rawBalances);
    expect(bal.stats[0]).toMatchObject({ currency: 'INR', optimality: 'OPTIMAL' });
    expect(bal.currencies[0].memberBalances.length).toBeGreaterThan(0); // legacy shape kept

    // --- people hub ---------------------------------------------------------
    const hub = capture('peopleAsAsha', data(await call(A).get('/balances/people')));
    const pB = hub.people.find((p: any) => p.userId === B.id);
    const pC = hub.people.find((p: any) => p.userId === C.id);
    expect(hub.people[0].userId).toBe(B.id); // people I owe come first
    expect(pB.balancesByCurrency).toEqual([{ currency: 'INR', netMinor: '-20000', direction: 'YOU_OWE' }]);
    expect(pB.offsetsAvailable).toBe(true);
    expect(pB.upiId).toBe('bilal@okaxis');
    expect(pB.breakdown).toHaveLength(2);
    expect(pB.breakdown.map((b: any) => b.netMinor).sort()).toEqual(['-50000', '30000']);
    expect(pC.balancesByCurrency[0].netMinor).toBe('30000');
    expect(pC.upiId).toBeNull(); // C owes me: never expose their payee address
    expect(hub.totalsByCurrency).toEqual([
      { currency: 'INR', youOweMinor: '20000', youAreOwedMinor: '30000', netMinor: '10000' },
    ]);
    const one = data(await call(A).get(`/balances/people/u:${B.id}`));
    expect(one.person.balancesByCurrency[0].netMinor).toBe('-20000');
    expect((await call(A).get('/balances/people/bogus')).status).toBe(400);

    // --- settle with person -------------------------------------------------
    const stale = await call(A).post('/balances/people/settle', {
      counterpartyKey: `u:${B.id}`,
      currency: 'INR',
      expectedNetMinor: '-99999',
    });
    expect(stale.status).toBe(409);
    expect(JSON.stringify(stale.body)).toContain('BALANCE_CHANGED');

    const tooMuch = await call(A).post('/balances/people/settle', {
      counterpartyKey: `u:${B.id}`,
      currency: 'INR',
      expectedNetMinor: '-20000',
      amountMinor: '20001',
    });
    expect(tooMuch.status).toBe(400);

    // Partial ₹100: books only in the direction of the payment (direct context).
    const partial = data(
      await call(A).post('/balances/people/settle', {
        clientRequestId: `partial-${randomUUID()}`,
        counterpartyKey: `u:${B.id}`,
        currency: 'INR',
        expectedNetMinor: '-20000',
        amountMinor: '10000',
        paymentMethod: 'UPI',
      }),
    );
    expect(partial.isFullSettle).toBe(false);
    expect(partial.settlements).toHaveLength(1);
    expect(partial.settlements[0].contextKey.startsWith('direct:')).toBe(true);
    expect(partial.settlements[0].settlement.amountMinor).toBe('10000');

    // Full: ₹100 cash in direct, ₹300 of direct cleared by offset, Goa cleared by offset.
    const fullKey = `full-${randomUUID()}`;
    const fullBody = {
      clientRequestId: fullKey,
      counterpartyKey: `u:${B.id}`,
      currency: 'INR',
      expectedNetMinor: '-10000',
      paymentMethod: 'CASH',
    };
    const full = capture('settleFull', data(await call(A).post('/balances/people/settle', fullBody)));
    expect(full.isFullSettle).toBe(true);
    expect(full.cashAmountMinor).toBe('10000');
    expect(full.offsetAmountMinor).toBe('30000');
    const legs = full.settlements.map((s: any) => ({
      ctx: s.contextKey.split(':')[0],
      amt: s.settlement.amountMinor,
      method: s.settlement.paymentMethod,
      offset: s.isOffset,
      payer: s.settlement.payerUserId,
    }));
    expect(legs).toEqual([
      { ctx: 'direct', amt: '10000', method: 'CASH', offset: false, payer: A.id },
      { ctx: 'direct', amt: '30000', method: 'OTHER', offset: true, payer: A.id },
      { ctx: 'group', amt: '30000', method: 'OTHER', offset: true, payer: B.id },
    ]);
    // Idempotent replay returns the same result without booking again.
    const replay = data(await call(A).post('/balances/people/settle', fullBody));
    expect(replay.replayed).toBe(true);

    const after = data(await call(A).get('/balances/people'));
    expect(after.people.find((p: any) => p.userId === B.id)).toBeUndefined();
    expect(after.people.find((p: any) => p.userId === C.id).balancesByCurrency[0].netMinor).toBe('30000');
    const goaAfter = data(await call(A).get(`/groups/${gid}/balances`));
    const net = (uid: string) =>
      goaAfter.memberNetBalances.find((m: any) => m.userId === uid).balancesByCurrency[0].netMinor;
    expect(net(B.id)).toBe('0');
    expect(net(A.id)).toBe('30000');
    expect(net(C.id)).toBe('-30000');
    const friend = data(await call(A).get(`/friends/${B.id}/balances`));
    expect(friend.directBalances.every((d: any) => d.netBalanceMinor === '0')).toBe(true);

    // --- settlement and activity rows carry names --------------------------
    const sets = capture('groupSettlements', data(await call(A).get(`/groups/${gid}/settlements`)));
    expect(sets.items[0]).toMatchObject({
      payerDisplayName: 'Bilal',
      recipientDisplayName: 'Asha',
      groupName: 'Goa',
    });
    const activity = capture('groupActivity', data(await call(A).get(`/groups/${gid}/activity`)));
    capture('groupExpenses', data(await call(A).get(`/groups/${gid}/expenses?limit=25`)));
    capture('reportSummary', data(await call(A).get(`/groups/${gid}/reports/summary`)));
    expect(activity.items[0].actorDisplayName).toBe('Asha');
    expect(activity.items[0].groupName).toBe('Goa');

    // --- group "Pay" with the payload the client sends ----------------------
    const pay = await call(C).post('/settlements', {
      context: 'GROUP',
      groupId: gid,
      payerUserId: C.id,
      recipientUserId: A.id,
      amountMinor: '30000',
      currency: 'INR',
      paymentMethod: 'UPI',
      idempotencyKey: `pay-${randomUUID()}`,
      allowOverpayment: true,
    });
    expect(pay.status).toBe(201);
    expect(data(pay).settlement.payerDisplayName).toBe('Chitra');

    // --- duplicate check ----------------------------------------------------
    const dup = capture('duplicateCheck', data(
      await call(B).post('/shared-expenses/duplicate-check', {
        groupId: gid,
        totalAmountMinor: '90000',
        currency: 'INR',
        expenseDate: new Date().toISOString(),
      }),
    ));
    expect(dup.duplicates).toHaveLength(1);
    expect(dup.duplicates[0]).toMatchObject({ title: 'Dinner', createdByName: 'Asha' });
    const noDup = data(
      await call(B).post('/shared-expenses/duplicate-check', {
        groupId: gid,
        totalAmountMinor: '90001',
      }),
    );
    expect(noDup.duplicates).toHaveLength(0);
    const outsider = await createUser('Outsider');
    expect(
      (await call(outsider).post('/shared-expenses/duplicate-check', { groupId: gid, totalAmountMinor: '1' })).status,
    ).toBe(403);

    // --- invitations: the incoming list is safe to render ------------------
    const D = await createUser('Dev');
    const inv = await call(A).post(`/groups/${gid}/invitations`, { inviteeUserId: D.id });
    expect(inv.status).toBe(201);
    const incoming = capture('invitationsAsDev', data(await call(D).get('/invitations'))).items;
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({ groupName: 'Goa', inviterName: 'Asha', status: 'PENDING' });
    expect(incoming[0].tokenHash).toBeUndefined();

    // Link invite: preview first (no use consumed), then redeem.
    const link = capture('inviteLink', data(await call(A).post(`/groups/${gid}/invitations`, { channel: 'LINK' })));
    const E = await createUser('Esha');
    const preview = capture('invitePreview', data(await call(E).post('/invitations/preview', { token: link.inviteToken })));
    expect(preview.preview).toMatchObject({ state: 'VALID', inviterName: 'Asha', alreadyMember: false });
    expect(preview.preview.group.name).toBe('Goa');
    const redeemed = await call(E).post('/invitations/redeem', { token: link.inviteToken });
    expect(redeemed.status).toBe(201);
    expect(data(redeemed).groupId).toBe(gid);

    // Transfer ownership with the field name the client now sends.
    const transfer = await call(A).post(`/groups/${gid}/transfer-ownership`, { newOwnerUserId: B.id });
    expect(transfer.status).toBe(201);
  });
});
