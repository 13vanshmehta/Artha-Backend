/* eslint-disable no-console */
const { PrismaClient } = require('@prisma/client');
const crypto = require('crypto');

const prisma = new PrismaClient();

function uuidFromSeed(seed) {
  const hash = crypto.createHash('sha256').update(seed).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '4' + hash.slice(13, 16),
    '8' + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join('-');
}

function orderedPair(a, b) {
  return a < b ? [a, b] : [b, a];
}

async function main() {
  const vansh = await prisma.user.findFirst({
    where: { email: 'mehtavansh13042005@gmail.com', deletedAt: null },
  });
  const vimal = await prisma.user.findFirst({
    where: { email: 'vanshmehta1345@gmail.com', deletedAt: null },
  });

  if (!vansh || !vimal) {
    throw new Error('Expected Vansh and Vimal users to exist in DB.');
  }

  // Ensure usernames on primary users
  if (!vansh.username) {
    await prisma.user.update({
      where: { id: vansh.id },
      data: { username: 'vansh_mehta' },
    });
  }
  if (!vimal.username) {
    await prisma.user.update({
      where: { id: vimal.id },
      data: { username: 'vimal_mehta' },
    });
  }

  // Create 3 demo friends idempotently
  const demoUsersSpec = [
    {
      id: uuidFromSeed('demo-aarav'),
      displayName: 'Aarav Sharma',
      email: 'aarav.demo@artha.app',
      username: 'aarav_s',
    },
    {
      id: uuidFromSeed('demo-diya'),
      displayName: 'Diya Patel',
      email: 'diya.demo@artha.app',
      username: 'diya_p',
    },
    {
      id: uuidFromSeed('demo-kabir'),
      displayName: 'Kabir Verma',
      email: 'kabir.demo@artha.app',
      username: 'kabir_v',
    },
  ];

  const demoUsers = {};
  for (const spec of demoUsersSpec) {
    const u = await prisma.user.upsert({
      where: { normalizedEmail: spec.email },
      update: { displayName: spec.displayName, username: spec.username, status: 'ACTIVE' },
      create: {
        id: spec.id,
        displayName: spec.displayName,
        email: spec.email,
        normalizedEmail: spec.email,
        username: spec.username,
        status: 'ACTIVE',
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });
    demoUsers[spec.username] = u;
  }

  const aarav = demoUsers.aarav_s;
  const diya = demoUsers.diya_p;
  const kabir = demoUsers.kabir_v;

  // Mutual connections (ACCEPTED) + 1 incoming PENDING request from Kabir
  const acceptedPairs = [
    [vansh.id, vimal.id],
    [vansh.id, aarav.id],
    [vansh.id, diya.id],
  ];
  for (const [u1, u2] of acceptedPairs) {
    const [userLowId, userHighId] = orderedPair(u1, u2);
    await prisma.userConnection.upsert({
      where: { userLowId_userHighId: { userLowId, userHighId } },
      update: { status: 'ACCEPTED', respondedAt: new Date() },
      create: {
        userLowId,
        userHighId,
        requesterId: u1,
        recipientId: u2,
        status: 'ACCEPTED',
        respondedAt: new Date(),
      },
    });
  }

  const [kLow, kHigh] = orderedPair(kabir.id, vansh.id);
  await prisma.userConnection.upsert({
    where: { userLowId_userHighId: { userLowId: kLow, userHighId: kHigh } },
    update: { status: 'PENDING', requesterId: kabir.id, recipientId: vansh.id },
    create: {
      userLowId: kLow,
      userHighId: kHigh,
      requesterId: kabir.id,
      recipientId: vansh.id,
      status: 'PENDING',
    },
  });

  // 3 Groups
  const goaId = uuidFromSeed('demo-group-goa');
  const flatId = uuidFromSeed('demo-group-flat');
  const cafeId = uuidFromSeed('demo-group-cafe');

  const groupsSpec = [
    {
      id: goaId,
      name: 'Goa Trip 2026',
      description: 'Beach villa, scooters & seafood',
      category: 'TRIP',
      currency: 'INR',
      simplifyDebts: true,
      createdById: vansh.id,
      members: [
        { userId: vansh.id, role: 'OWNER' },
        { userId: vimal.id, role: 'ADMIN' },
        { userId: aarav.id, role: 'MEMBER' },
        { userId: diya.id, role: 'MEMBER' },
      ],
    },
    {
      id: flatId,
      name: 'Flat 402 Expenses',
      description: 'Rent, Wi-Fi, electricity & groceries',
      category: 'HOME',
      currency: 'INR',
      simplifyDebts: true,
      createdById: vimal.id,
      members: [
        { userId: vimal.id, role: 'OWNER' },
        { userId: vansh.id, role: 'MEMBER' },
        { userId: kabir.id, role: 'MEMBER' },
      ],
    },
    {
      id: cafeId,
      name: 'Weekend Cafe Hopping',
      description: 'Coffee & brunch outings',
      category: 'FRIENDS',
      currency: 'INR',
      simplifyDebts: false,
      createdById: vansh.id,
      members: [
        { userId: vansh.id, role: 'OWNER' },
        { userId: diya.id, role: 'MEMBER' },
      ],
    },
  ];

  for (const g of groupsSpec) {
    await prisma.expenseGroup.upsert({
      where: { id: g.id },
      update: { name: g.name, description: g.description, category: g.category, simplifyDebts: g.simplifyDebts },
      create: {
        id: g.id,
        name: g.name,
        description: g.description,
        category: g.category,
        currency: g.currency,
        simplifyDebts: g.simplifyDebts,
        createdById: g.createdById,
      },
    });
    for (const m of g.members) {
      await prisma.expenseGroupMember.upsert({
        where: { groupId_userId: { groupId: g.id, userId: m.userId } },
        update: { role: m.role, status: 'ACTIVE' },
        create: {
          groupId: g.id,
          userId: m.userId,
          role: m.role,
          status: 'ACTIVE',
        },
      });
    }
  }

  // Shared Expenses
  const now = new Date();
  const daysAgo = (d) => new Date(now.getTime() - d * 86400_000);

  const expensesSpec = [
    {
      id: uuidFromSeed('demo-exp-goa-villa'),
      groupId: goaId,
      createdById: vansh.id,
      title: 'Anjuna Beachfront Villa',
      totalAmountMinor: 1200000n, // ₹12,000
      categoryKey: 'Travel',
      expenseDate: daysAgo(3),
      payerUserId: vansh.id,
      splitUsers: [vansh.id, vimal.id, aarav.id, diya.id],
      eachMinor: 300000n,
    },
    {
      id: uuidFromSeed('demo-exp-goa-scooters'),
      groupId: goaId,
      createdById: aarav.id,
      title: 'Scooter Rentals & Fuel',
      totalAmountMinor: 320000n, // ₹3,200
      categoryKey: 'Transport',
      expenseDate: daysAgo(2),
      payerUserId: aarav.id,
      splitUsers: [vansh.id, vimal.id, aarav.id, diya.id],
      eachMinor: 80000n,
    },
    {
      id: uuidFromSeed('demo-exp-goa-dinner'),
      groupId: goaId,
      createdById: diya.id,
      title: "Seafood Dinner at Britto's",
      totalAmountMinor: 480000n, // ₹4,800
      categoryKey: 'Food & Dining',
      expenseDate: daysAgo(1),
      payerUserId: diya.id,
      splitUsers: [vansh.id, vimal.id, aarav.id, diya.id],
      eachMinor: 120000n,
    },
    {
      id: uuidFromSeed('demo-exp-flat-wifi'),
      groupId: flatId,
      createdById: vimal.id,
      title: 'Monthly Wi-Fi & Electricity',
      totalAmountMinor: 360000n, // ₹3,600
      categoryKey: 'Bills & Utilities',
      expenseDate: daysAgo(4),
      payerUserId: vimal.id,
      splitUsers: [vimal.id, vansh.id, kabir.id],
      eachMinor: 120000n,
    },
    {
      id: uuidFromSeed('demo-exp-flat-groceries'),
      groupId: flatId,
      createdById: vansh.id,
      title: 'Groceries & Water Cans',
      totalAmountMinor: 150000n, // ₹1,500
      categoryKey: 'Shopping',
      expenseDate: daysAgo(1),
      payerUserId: vansh.id,
      splitUsers: [vimal.id, vansh.id, kabir.id],
      eachMinor: 50000n,
    },
    {
      id: uuidFromSeed('demo-exp-cafe-coffee'),
      groupId: cafeId,
      createdById: vansh.id,
      title: 'Blue Tokai Coffee & Croissants',
      totalAmountMinor: 90000n, // ₹900
      categoryKey: 'Food & Dining',
      expenseDate: daysAgo(2),
      payerUserId: vansh.id,
      splitUsers: [vansh.id, diya.id],
      eachMinor: 45000n,
    },
  ];

  for (const exp of expensesSpec) {
    await prisma.sharedExpense.upsert({
      where: { id: exp.id },
      update: { title: exp.title, totalAmountMinor: exp.totalAmountMinor },
      create: {
        id: exp.id,
        context: 'GROUP',
        groupId: exp.groupId,
        createdById: exp.createdById,
        title: exp.title,
        totalAmountMinor: exp.totalAmountMinor,
        currency: 'INR',
        expenseDate: exp.expenseDate,
        categoryKey: exp.categoryKey,
        splitMethod: 'EQUAL',
      },
    });

    await prisma.expensePayer.upsert({
      where: {
        expenseId_participantKey: {
          expenseId: exp.id,
          participantKey: `u:${exp.payerUserId}`,
        },
      },
      update: { paidAmountMinor: exp.totalAmountMinor },
      create: {
        expenseId: exp.id,
        userId: exp.payerUserId,
        participantKey: `u:${exp.payerUserId}`,
        paidAmountMinor: exp.totalAmountMinor,
      },
    });

    for (const uid of exp.splitUsers) {
      await prisma.expenseSplit.upsert({
        where: {
          expenseId_participantKey: {
            expenseId: exp.id,
            participantKey: `u:${uid}`,
          },
        },
        update: { owedAmountMinor: exp.eachMinor },
        create: {
          expenseId: exp.id,
          userId: uid,
          participantKey: `u:${uid}`,
          owedAmountMinor: exp.eachMinor,
        },
      });
    }
  }

  // Settlement in Cafe group (Diya paid Vansh ₹450)
  const settleId = uuidFromSeed('demo-settle-cafe');
  await prisma.settlement.upsert({
    where: { id: settleId },
    update: { amountMinor: 45000n, status: 'COMPLETED' },
    create: {
      id: settleId,
      context: 'GROUP',
      groupId: cafeId,
      payerUserId: diya.id,
      payerKey: `u:${diya.id}`,
      recipientUserId: vansh.id,
      recipientKey: `u:${vansh.id}`,
      createdById: diya.id,
      amountMinor: 45000n,
      currency: 'INR',
      settledAt: daysAgo(1),
      paymentMethod: 'UPI',
      notes: 'Settled via GPay',
      status: 'COMPLETED',
    },
  });

  // Balance Projections (net per participant per group)
  const projections = [
    // Goa Trip: Total ₹20,000 -> ₹5,000 each
    // Vansh paid 12,000 -> +7,000
    // Vimal paid 0 -> -5,000
    // Aarav paid 3,200 -> -1,800
    // Diya paid 4,800 -> -200
    { groupId: goaId, userId: vansh.id, net: 700000n },
    { groupId: goaId, userId: vimal.id, net: -500000n },
    { groupId: goaId, userId: aarav.id, net: -180000n },
    { groupId: goaId, userId: diya.id, net: -20000n },
    // Flat 402: Total ₹5,100 -> ₹1,700 each
    // Vimal paid 3,600 -> +1,900
    // Vansh paid 1,500 -> -200
    // Kabir paid 0 -> -1,700
    { groupId: flatId, userId: vimal.id, net: 190000n },
    { groupId: flatId, userId: vansh.id, net: -20000n },
    { groupId: flatId, userId: kabir.id, net: -170000n },
    // Cafe: Settled (0, 0)
    { groupId: cafeId, userId: vansh.id, net: 0n },
    { groupId: cafeId, userId: diya.id, net: 0n },
  ];

  for (const pr of projections) {
    const contextKey = `group:${pr.groupId}`;
    const participantKey = `u:${pr.userId}`;
    await prisma.balanceProjection.upsert({
      where: {
        contextKey_currency_participantKey: {
          contextKey,
          currency: 'INR',
          participantKey,
        },
      },
      update: { netBalanceMinor: pr.net },
      create: {
        context: 'GROUP',
        contextKey,
        groupId: pr.groupId,
        userId: pr.userId,
        participantKey,
        currency: 'INR',
        netBalanceMinor: pr.net,
      },
    });
  }

  // Activity Events
  const activities = [
    {
      id: uuidFromSeed('demo-act-1'),
      eventType: 'EXPENSE_CREATED',
      actorId: vansh.id,
      groupId: goaId,
      expenseId: uuidFromSeed('demo-exp-goa-villa'),
      summary: 'Vansh Mehta added "Anjuna Beachfront Villa" (₹12,000)',
    },
    {
      id: uuidFromSeed('demo-act-2'),
      eventType: 'EXPENSE_CREATED',
      actorId: diya.id,
      groupId: goaId,
      expenseId: uuidFromSeed('demo-exp-goa-dinner'),
      summary: 'Diya Patel added "Seafood Dinner at Britto\'s" (₹4,800)',
    },
    {
      id: uuidFromSeed('demo-act-3'),
      eventType: 'SETTLEMENT_CREATED',
      actorId: diya.id,
      groupId: cafeId,
      settlementId: settleId,
      summary: 'Diya Patel paid Vansh Mehta ₹450 via UPI',
    },
  ];

  for (const act of activities) {
    await prisma.activityEvent.upsert({
      where: { id: act.id },
      update: { summary: act.summary },
      create: act,
    });
  }

  console.log('Seeded Release 2 demo data successfully for Vansh & Vimal + 3 demo friends.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
