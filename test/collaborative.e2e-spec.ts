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

const EMAIL_DOMAIN = 'collab.e2e.test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function data(res: { body: any }): any {
  return res.body?.success === true ? res.body.data : res.body;
}

interface TestUser {
  id: string;
  email: string;
  token: string;
}

describe('Release 2: Social, Groups, Collaborative Expenses, Balances & Settlements (E2E)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;
  let config: ConfigService;
  let ipSeq = 1;
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  const call = (user: TestUser) => {
    const server = app.getHttpServer();
    const ip = `10.210.0.${(ipSeq++ % 240) + 1}`;
    const auth = (r: request.Test) =>
      r.set('Authorization', `Bearer ${user.token}`).set('X-Forwarded-For', ip);
    return {
      get: (url: string) => auth(request(server).get(`/api/v1${url}`)),
      post: (url: string, body?: object) =>
        auth(request(server).post(`/api/v1${url}`)).send(body ?? {}),
      patch: (url: string, body: object) =>
        auth(request(server).patch(`/api/v1${url}`)).send(body),
      delete: (url: string) => auth(request(server).delete(`/api/v1${url}`)),
    };
  };

  async function createUser(label: string): Promise<TestUser> {
    const email = `${label}-${randomUUID().slice(0, 8)}@${EMAIL_DOMAIN}`.toLowerCase();
    const user = await prisma.user.create({
      data: {
        displayName: label,
        email,
        normalizedEmail: email.toLowerCase(),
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
    return { id: user.id, email, token };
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
      await prisma.collaborativeLedgerEntry.deleteMany({
        where: { actorId: { in: createdUserIds } },
      });
      await prisma.balanceProjection.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.settlement.deleteMany({
        where: { createdById: { in: createdUserIds } },
      });
      await prisma.sharedExpense.deleteMany({
        where: { createdById: { in: createdUserIds } },
      });
      await prisma.guestIdentity.deleteMany({
        where: { createdById: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await app.close();
  });

  it('enforces username uniqueness, reserved names, privacy-controlled discovery, and public profile redaction', async () => {
    const alice = await createUser('Alice');
    const bob = await createUser('Bob');
    const uname = `alice_${randomUUID().slice(0, 6)}`;

    // Reserved username rejected
    const reservedRes = await call(alice)
      .patch('/users/me/username', { username: 'admin' });
    expect(reservedRes.status).toBe(400);

    // Assign username
    const assignRes = await call(alice)
      .patch('/users/me/username', { username: uname });
    expect(assignRes.status).toBe(200);
    expect(data(assignRes).normalizedUsername).toBe(uname.toLowerCase());

    // Case-insensitive duplicate rejected
    const dupRes = await call(bob)
      .patch('/users/me/username', { username: uname.toUpperCase() });
    expect(dupRes.status).toBe(409);

    // Public profile lookup does NOT expose email or phone
    const profRes = await call(bob).get(`/users/@${uname}/profile`);
    expect(profRes.status).toBe(200);
    const profile = data(profRes).profile;
    expect(profile.id).toBe(alice.id);
    expect(profile.email).toBeUndefined();
    expect(profile.phoneNumber).toBeUndefined();

    // Email discovery blocked by default (opt-in required)
    const hiddenEmailRes = await call(bob).get(
      `/users/discover?exactEmail=${encodeURIComponent(alice.email)}`,
    );
    expect(hiddenEmailRes.status).toBe(200);
    expect(data(hiddenEmailRes).items).toHaveLength(0);
  });

  it('handles mutual connections, simultaneous cross-requests, and blocking', async () => {
    const u1 = await createUser('Conn1');
    const u2 = await createUser('Conn2');

    // u1 sends request to u2
    const r1 = await call(u1).post('/connections/requests', { recipientId: u2.id });
    expect(r1.status).toBe(201);
    expect(data(r1).autoAccepted).toBe(false);

    // Simultaneous cross-request from u2 to u1 auto-accepts deterministically
    const r2 = await call(u2).post('/connections/requests', { recipientId: u1.id });
    expect(r2.status).toBe(201);
    expect(data(r2).autoAccepted).toBe(true);
    expect(data(r2).connection.status).toBe('ACCEPTED');

    // Blocking removes connection and prevents new requests
    const blk = await call(u1).post('/blocks', { userId: u2.id });
    expect(blk.status).toBe(201);

    const blockedReq = await call(u2).post('/connections/requests', {
      recipientId: u1.id,
    });
    expect(blockedReq.status).toBe(403);

    await call(u1).delete(`/blocks/${u2.id}`);
  });

  it('supports groups, invitations, guest claiming, shared expenses, balances, settlements, PET link, and reports', async () => {
    const alice = await createUser('TripAlice');
    const bob = await createUser('TripBob');
    const charlie = await createUser('TripCharlie');

    // 1. Create group
    const gRes = await call(alice).post('/groups', {
      name: 'Goa Trip',
      currency: 'INR',
      category: 'TRIP',
      simplifyDebts: true,
    });
    expect(gRes.status).toBe(201);
    const groupId = data(gRes).group.id;
    createdGroupIds.push(groupId);

    // Non-member cannot access group
    const outsiderRes = await call(bob).get(`/groups/${groupId}`);
    expect(outsiderRes.status).toBe(403);

    // 2. Invite Bob via cryptographic link & prevent replay
    const invRes = await call(alice).post(`/groups/${groupId}/invitations`, {
      channel: 'LINK',
      maxUses: 1,
    });
    expect(invRes.status).toBe(201);
    const inviteToken = data(invRes).inviteToken;

    const redeemRes = await call(bob).post('/invitations/redeem', {
      token: inviteToken,
    });
    expect(redeemRes.status).toBe(201);

    const replayRes = await call(charlie).post('/invitations/redeem', {
      token: inviteToken,
    });
    expect(replayRes.status).toBe(400);

    // 3. Add Charlie as a Guest with an email nobody on Artha has verified yet.
    //    (An email already on Artha adds that person directly instead.)
    const charlieNewEmail = `charlie-new-${randomUUID().slice(0, 8)}@${EMAIL_DOMAIN}`;
    const guestRes = await call(alice).post(`/groups/${groupId}/guests`, {
      displayName: 'Charlie Guest',
      email: charlieNewEmail,
      phoneNumber: '+91 90000 00002',
    });
    expect(guestRes.status).toBe(201);
    expect(data(guestRes).autoLinked).toBeFalsy();
    const guestId = data(guestRes).guest.id;

    // 4. Create Shared Expense: Alice pays ₹1,200 (120000 paise) split equally among Alice, Bob, Charlie(Guest)
    const expRes = await call(alice)
      .post('/shared-expenses', {
        context: 'GROUP',
        groupId,
        title: 'Dinner',
        totalAmountMinor: '120000',
        currency: 'INR',
        splitMethod: 'EQUAL',
        payers: [{ userId: alice.id, paidAmountMinor: '120000' }],
        participants: [
          { userId: alice.id },
          { userId: bob.id },
          { guestIdentityId: guestId },
        ],
        idempotencyKey: 'e2e-dinner-1',
      });
    expect(expRes.status).toBe(201);
    const expenseId = data(expRes).expense.id;
    expect(data(expRes).replayed).toBe(false);

    // Idempotency replay returns same expense
    const replayExp = await call(alice).post('/shared-expenses', {
      context: 'GROUP',
      groupId,
      title: 'Dinner',
      totalAmountMinor: '120000',
      currency: 'INR',
      splitMethod: 'EQUAL',
      payers: [{ userId: alice.id, paidAmountMinor: '120000' }],
      participants: [
        { userId: alice.id },
        { userId: bob.id },
        { guestIdentityId: guestId },
      ],
      idempotencyKey: 'e2e-dinner-1',
    });
    expect(replayExp.status).toBe(201);
    expect(data(replayExp).replayed).toBe(true);
    expect(data(replayExp).expense.id).toBe(expenseId);

    // Conflicting idempotency payload -> 409
    const conflictExp = await call(alice).post('/shared-expenses', {
      context: 'GROUP',
      groupId,
      title: 'Changed Title',
      totalAmountMinor: '120000',
      currency: 'INR',
      splitMethod: 'EQUAL',
      payers: [{ userId: alice.id, paidAmountMinor: '120000' }],
      participants: [
        { userId: alice.id },
        { userId: bob.id },
        { guestIdentityId: guestId },
      ],
      idempotencyKey: 'e2e-dinner-1',
    });
    expect(conflictExp.status).toBe(409);

    // 5. Claim Guest by Charlie (email verified match!) -> merges balances cleanly
    const badClaim = await call(bob).post(`/guests/${guestId}/claim`, {});
    expect(badClaim.status).toBe(403);

    // Charlie verifies the email the guest was added with, then claims.
    await prisma.user.update({
      where: { id: charlie.id },
      data: { email: charlieNewEmail, normalizedEmail: charlieNewEmail },
    });
    const claimRes = await call(charlie).post(`/guests/${guestId}/claim`, {});
    expect(claimRes.status).toBe(201);
    expect(data(claimRes).claimed).toBe(true);

    // 6. Check balances: Alice +80000, Bob -40000, Charlie -40000
    const balRes = await call(alice).get(`/groups/${groupId}/balances`);
    expect(balRes.status).toBe(200);
    const inr = data(balRes).currencies.find((c: { currency: string }) => c.currency === 'INR');
    expect(inr.simplifiedRepayments).toHaveLength(2);

    // 7. Bob cannot leave group while owing ₹400
    const leaveFail = await call(bob).post(`/groups/${groupId}/leave`);
    expect(leaveFail.status).toBe(409);

    // 8. Bob over-settlement rejected
    const overSettle = await call(bob).post('/settlements', {
      context: 'GROUP',
      groupId,
      payerUserId: bob.id,
      recipientUserId: alice.id,
      amountMinor: '50000',
      currency: 'INR',
    });
    expect(overSettle.status).toBe(400);

    // 9. Bob settles ₹400 with Alice
    const settleRes = await call(bob).post('/settlements', {
      context: 'GROUP',
      groupId,
      payerUserId: bob.id,
      recipientUserId: alice.id,
      amountMinor: '40000',
      currency: 'INR',
    });
    expect(settleRes.status).toBe(201);

    // Now Bob's balance is 0 and Bob can leave!
    const leaveOk = await call(bob).post(`/groups/${groupId}/leave`);
    expect(leaveOk.status).toBe(201);

    // 10. Ledger reconciliation reports 0 drifted projections
    const recRes = await call(alice).post(
      `/groups/${groupId}/balances/reconcile`,
    );
    expect(recRes.status).toBe(201);
    expect(data(recRes).driftedCount).toBe(0);

    // 11. Personal Expense Tracker impact check (₹1,200 outflow, ₹400 personal consumption, ₹800 receivable)
    const impactRes = await call(alice).get(
      `/shared-expenses/${expenseId}/personal-impact`,
    );
    expect(impactRes.status).toBe(200);
    expect(data(impactRes).actualCashOutflowMinor).toBe('120000');
    expect(data(impactRes).personalConsumptionMinor).toBe('40000');
    expect(data(impactRes).receivableMinor).toBe('80000');

    // 12. Group summary report & CSV export
    const reportRes = await call(alice).get(`/groups/${groupId}/reports/summary`);
    expect(reportRes.status).toBe(200);
    expect(data(reportRes).totalGroupSpendingMinor).toBe('120000');
    expect(data(reportRes).totalSettlementVolumeMinor).toBe('40000');

    const csvRes = await call(alice).get(`/groups/${groupId}/reports/export.csv`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Dinner');
  });
});
