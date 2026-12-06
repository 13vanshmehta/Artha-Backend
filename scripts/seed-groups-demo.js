#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * Groups demo data for LOCAL development.
 *
 * Builds a realistic world around one real account (default: the oldest user,
 * or --email <you@example.com>) by calling the running backend's real API, so
 * balances, ledgers, activity and notifications are exactly what the app
 * produces. Every Groups feature has something to look at.
 *
 *   node --env-file=.env.local scripts/seed-groups-demo.js [--email you@x.com | --username you]
 *   node --env-file=.env.local scripts/seed-groups-demo.js --reset
 *
 * Needs: the backend running (default http://localhost:3000/api/v1, override
 * with DEMO_API_BASE_URL) against the same DATABASE_URL. Refuses to run with
 * NODE_ENV=production or a non-local database.
 *
 * Demo people use @demo.artha.local emails; demo groups' descriptions start
 * with "[demo]". --reset removes all of it (and only it).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

const API = process.env.DEMO_API_BASE_URL || 'http://localhost:3000/api/v1';
const DEMO_DOMAIN = 'demo.artha.local';
const STATE_FILE = path.join(__dirname, '.groups-demo-state.json');
const args = process.argv.slice(2);
const RESET = args.includes('--reset');
const EMAIL = args.includes('--email') ? args[args.indexOf('--email') + 1] : null;
const USERNAME = args.includes('--username') ? args[args.indexOf('--username') + 1] : null;

const dbUrl = process.env.DATABASE_URL || '';
if (process.env.NODE_ENV === 'production' || !/@(127\.0\.0\.1|localhost)[:/]/.test(dbUrl)) {
  console.error('Refusing to run: this script is for a local development database only.');
  process.exit(1);
}

const prisma = new PrismaClient();

// ---------------------------------------------------------------------------
// HTTP helpers (real API, authenticated with locally minted sessions)
// ---------------------------------------------------------------------------

const b64url = (buf) =>
  Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function signJwt(payload) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const body = {
    ...payload,
    iat: now,
    exp: now + 3600,
    iss: process.env.JWT_ISSUER,
    aud: process.env.JWT_AUDIENCE,
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(body))}`;
  const sig = crypto.createHmac('sha256', process.env.JWT_SIGNING_SECRET).update(unsigned).digest();
  return `${unsigned}.${b64url(sig)}`;
}

const sessionIds = [];
async function tokenFor(userId) {
  const session = await prisma.authSession.create({
    data: {
      userId,
      deviceName: 'groups-demo-seed',
      platform: 'script',
      expiresAt: new Date(Date.now() + 3_600_000),
    },
  });
  sessionIds.push(session.id);
  return signJwt({ sub: userId, sid: session.id });
}

let ipSeq = 0;
async function api(who, method, url, body) {
  // Each call gets its own forwarded IP so the per-IP throttle never trips.
  ipSeq += 1;
  const ip = `10.77.${Math.floor(ipSeq / 250) % 250}.${(ipSeq % 250) + 1}`;
  const res = await fetch(`${API}${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${who.token}`,
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`${who.name}: ${method} ${url} -> ${res.status} ${JSON.stringify(json.error ?? json).slice(0, 400)}`);
  }
  return json?.success === true ? json.data : json;
}

const rupees = (r) => String(Math.round(r * 100));
const daysAgo = (d, hour = 20) => {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(hour, 0, 0, 0);
  return t.toISOString();
};
const u = (p) => ({ userId: p.id });
const g = (guestId) => ({ guestIdentityId: guestId });

// ---------------------------------------------------------------------------
// Reset
// ---------------------------------------------------------------------------

async function reset() {
  const demoUsers = await prisma.user.findMany({
    where: { email: { endsWith: `@${DEMO_DOMAIN}` } },
    select: { id: true },
  });
  const demoUserIds = demoUsers.map((x) => x.id);
  const groups = await prisma.expenseGroup.findMany({
    where: { description: { startsWith: '[demo]' } },
    select: { id: true },
  });
  const groupIds = groups.map((x) => x.id);
  const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : null;

  // Direct contexts between any demo user and anyone.
  const pairs = await prisma.sharedExpense.findMany({
    where: { context: 'DIRECT', createdById: { in: demoUserIds.concat(state?.meId ? [state.meId] : []) } },
    select: { directPairKey: true },
  });
  const directKeys = [...new Set(pairs.map((p) => p.directPairKey).filter(Boolean))].filter((k) =>
    demoUserIds.some((id) => k.includes(id)),
  );

  const plans = await prisma.debtOptimizationPlan.findMany({
    where: {
      OR: [
        { createdById: { in: demoUserIds } },
        ...(groupIds.length ? [{ groupIds: { hasSome: groupIds } }] : []),
        ...(demoUserIds.length ? [{ friendUserId: { in: demoUserIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const planIds = plans.map((p) => p.id);

  const ctx = { OR: [{ groupId: { in: groupIds } }, { directPairKey: { in: directKeys } }] };
  await prisma.smartSettlePaymentLink.deleteMany({ where: { planId: { in: planIds } } });
  await prisma.debtOptimizationPlan.deleteMany({ where: { id: { in: planIds } } });
  await prisma.collaborativeLedgerEntry.deleteMany({ where: ctx });
  await prisma.balanceProjection.deleteMany({ where: ctx });
  await prisma.settlement.deleteMany({ where: ctx });
  await prisma.sharedExpense.deleteMany({ where: ctx });
  await prisma.activityEvent.deleteMany({
    where: {
      OR: [
        { groupId: { in: groupIds } },
        { actorId: { in: demoUserIds } },
        { targetUserId: { in: demoUserIds } },
      ],
    },
  });
  await prisma.guestIdentity.deleteMany({ where: { groupId: { in: groupIds } } });
  await prisma.expenseGroup.deleteMany({ where: { id: { in: groupIds } } });
  if (state?.meId && state.seededAt) {
    // Notifications the seed caused for the real account.
    await prisma.notification.deleteMany({
      where: {
        userId: state.meId,
        createdAt: { gte: new Date(state.seededAt), lte: new Date(state.finishedAt ?? Date.now()) },
      },
    });
  }
  await prisma.user.deleteMany({ where: { id: { in: demoUserIds } } });
  if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  console.log(
    `Removed demo data: ${demoUserIds.length} people, ${groupIds.length} groups, ${directKeys.length} direct balances, ${planIds.length} Smart Settle plans.`,
  );
}

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

const PEOPLE = [
  { key: 'aarav', name: 'Aarav Sharma', username: 'aarav_demo', upi: 'aarav.sharma@okaxis' },
  { key: 'diya', name: 'Diya Patel', username: 'diya_demo', upi: 'diyapatel@ybl' },
  { key: 'rohan', name: 'Rohan Iyer', username: 'rohan_demo', upi: 'rohan.iyer@paytm' },
  { key: 'priya', name: 'Priya Nair', username: 'priya_demo', upi: 'priya.nair@okicici' },
  { key: 'kabir', name: 'Kabir Singh', username: 'kabir_demo', upi: null },
  { key: 'meera', name: 'Meera Joshi', username: 'meera_demo', upi: 'meera.j@oksbi' },
];

async function seed() {
  const existing = await prisma.user.count({ where: { email: { endsWith: `@${DEMO_DOMAIN}` } } });
  if (existing > 0) {
    console.error('Demo data already exists. Run with --reset first.');
    process.exit(1);
  }
  const meRow = EMAIL || USERNAME
    ? await prisma.user.findFirst({ where: { deletedAt: null, ...(EMAIL ? { normalizedEmail: EMAIL.toLowerCase() } : { username: USERNAME }) } })
    : await prisma.user.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } });
  if (!meRow) throw new Error('No user to attach the demo to. Sign up in the app first, or pass --email.');

  const seededAt = new Date().toISOString();
  fs.writeFileSync(STATE_FILE, JSON.stringify({ meId: meRow.id, seededAt }, null, 2));

  const me = { id: meRow.id, name: meRow.displayName, token: await tokenFor(meRow.id) };
  console.log(`Seeding the Groups demo for ${me.name} against ${API}`);

  const P = {};
  for (const spec of PEOPLE) {
    const email = `${spec.key}@${DEMO_DOMAIN}`;
    const row = await prisma.user.create({
      data: {
        displayName: spec.name,
        username: spec.username,
        email,
        normalizedEmail: email,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        timezone: 'Asia/Kolkata',
        upiId: spec.upi,
      },
    });
    P[spec.key] = { id: row.id, name: spec.name, token: await tokenFor(row.id) };
  }
  const { aarav, diya, rohan, priya, kabir, meera } = P;

  // Friends: accepted connections (needed for direct expenses), plus one
  // incoming request so the Friends badge and Requests screen have content.
  for (const f of [aarav, diya, rohan, priya]) {
    const [low, high] = me.id < f.id ? [me.id, f.id] : [f.id, me.id];
    await prisma.userConnection.create({
      data: { userLowId: low, userHighId: high, requesterId: f.id, recipientId: me.id, status: 'ACCEPTED', respondedAt: new Date() },
    });
  }
  for (const [a, b] of [[aarav, diya], [aarav, rohan], [diya, priya], [diya, meera]]) {
    const [low, high] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
    await prisma.userConnection.create({
      data: { userLowId: low, userHighId: high, requesterId: a.id, recipientId: b.id, status: 'ACCEPTED', respondedAt: new Date() },
    });
  }
  await api(kabir, 'POST', '/connections/requests', { recipientId: me.id });

  const createGroup = async (owner, body) =>
    (await api(owner, 'POST', '/groups', body)).group;
  const addMembers = async (owner, gid, people) => {
    for (const p of people) await api(owner, 'POST', `/groups/${gid}/members`, { userId: p.id });
  };
  const expense = (who, body) => api(who, 'POST', '/shared-expenses', body);
  const settle = (who, body) =>
    api(who, 'POST', '/settlements', { paymentMethod: 'UPI', allowOverpayment: true, ...body });

  // ------------------------------------------------------------------ 1. Goa
  // Simplify debts ON, 4 people + a guest, every split method, comments,
  // a part payment, a reversed payment, and a duplicate-check bait.
  const goa = await createGroup(me, {
    name: 'Goa Getaway',
    description: '[demo] Long weekend in North Goa',
    category: 'TRIP',
    currency: 'INR',
    simplifyDebts: true,
  });
  await addMembers(me, goa.id, [aarav, diya, rohan]);
  const sam = (await api(me, 'POST', `/groups/${goa.id}/guests`, { displayName: 'Sam (no app)' })).guest;

  const villa = await expense(me, {
    context: 'GROUP', groupId: goa.id, title: 'Villa in Assagao (3 nights)', categoryKey: 'Travel',
    totalAmountMinor: rupees(36000), expenseDate: daysAgo(16, 12), splitMethod: 'PERCENTAGE',
    notes: 'Split by room size',
    payers: [{ ...u(me), paidAmountMinor: rupees(10000) }, { ...u(aarav), paidAmountMinor: rupees(26000) }],
    participants: [
      { ...u(me), percentage: 25 }, { ...u(aarav), percentage: 25 }, { ...u(diya), percentage: 20 },
      { ...u(rohan), percentage: 20 }, { ...g(sam.id), percentage: 10 },
    ],
  });
  await expense(aarav, {
    context: 'GROUP', groupId: goa.id, title: 'Scuba diving at Grande Island', categoryKey: 'Entertainment',
    totalAmountMinor: rupees(14000), expenseDate: daysAgo(15, 10), splitMethod: 'ADJUSTMENT',
    notes: 'Rohan rented the underwater camera (+₹1,000)',
    payers: [{ ...u(aarav), paidAmountMinor: rupees(14000) }],
    participants: [
      { ...u(me), adjustmentMinor: '0' }, { ...u(aarav), adjustmentMinor: '0' },
      { ...u(diya), adjustmentMinor: '0' }, { ...u(rohan), adjustmentMinor: rupees(1000) },
    ],
  });
  await expense(diya, {
    context: 'GROUP', groupId: goa.id, title: "Dinner at Fisherman's Wharf", categoryKey: 'Food & Dining',
    totalAmountMinor: rupees(5340), expenseDate: daysAgo(15, 21), splitMethod: 'ITEMIZED',
    taxMinor: rupees(240), tipMinor: rupees(300), additionalChargeAllocation: 'PROPORTIONAL',
    payers: [{ ...u(diya), paidAmountMinor: rupees(5340) }],
    items: [
      { name: 'Goan prawn curry', unitPriceMinor: rupees(1200), quantity: 1, allocations: [{ ...u(me), shares: 1 }, { ...u(aarav), shares: 1 }] },
      { name: 'Kingfish thali', unitPriceMinor: rupees(900), quantity: 2, allocations: [{ ...u(diya), shares: 1 }, { ...u(rohan), shares: 1 }] },
      { name: 'Feni cocktails', unitPriceMinor: rupees(450), quantity: 4, allocations: [u(me), u(aarav), u(diya), u(rohan)].map((p) => ({ ...p, shares: 1 })) },
    ],
  });
  await expense(rohan, {
    context: 'GROUP', groupId: goa.id, title: 'Scooter rentals', categoryKey: 'Transport',
    totalAmountMinor: rupees(3000), expenseDate: daysAgo(14, 9), splitMethod: 'SHARES',
    notes: 'Shares = days each person used a scooter',
    payers: [{ ...u(rohan), paidAmountMinor: rupees(3000) }],
    participants: [{ ...u(me), shares: 2 }, { ...u(aarav), shares: 1 }, { ...u(diya), shares: 1 }, { ...u(rohan), shares: 2 }],
  });
  await expense(me, {
    context: 'GROUP', groupId: goa.id, title: 'Anjuna flea market', categoryKey: 'Shopping',
    totalAmountMinor: rupees(5500), expenseDate: daysAgo(14, 17), splitMethod: 'EXACT',
    payers: [{ ...u(me), paidAmountMinor: rupees(5500) }],
    participants: [
      { ...u(me), exactAmountMinor: rupees(1500) }, { ...u(diya), exactAmountMinor: rupees(2500) },
      { ...g(sam.id), exactAmountMinor: rupees(1500) },
    ],
  });
  await expense(aarav, {
    context: 'GROUP', groupId: goa.id, title: "Drinks at Tito's", categoryKey: 'Entertainment',
    totalAmountMinor: rupees(6000), expenseDate: daysAgo(14, 23), splitMethod: 'EQUAL',
    payers: [{ ...u(aarav), paidAmountMinor: rupees(6000) }],
    participants: [u(me), u(aarav), u(diya), u(rohan), g(sam.id)],
  });
  await expense(rohan, {
    context: 'GROUP', groupId: goa.id, title: 'Cab to the airport', categoryKey: 'Transport',
    totalAmountMinor: rupees(2400), expenseDate: daysAgo(13, 7), splitMethod: 'EQUAL',
    payers: [{ ...u(rohan), paidAmountMinor: rupees(2400) }],
    participants: [u(me), u(aarav), u(diya), u(rohan)],
  });
  // Duplicate-check bait: add another ₹4,800 expense to Goa today to see the warning.
  await expense(aarav, {
    context: 'GROUP', groupId: goa.id, title: 'Reunion dinner at Thalassa', categoryKey: 'Food & Dining',
    totalAmountMinor: rupees(4800), expenseDate: daysAgo(0, 13), splitMethod: 'EQUAL',
    payers: [{ ...u(aarav), paidAmountMinor: rupees(4800) }],
    participants: [u(me), u(aarav), u(diya), u(rohan)],
  });
  await api(aarav, 'POST', `/shared-expenses/${villa.expense.id}/comments`, { body: 'Booked on Airbnb, invoice is in my email if anyone needs it.' });
  await api(me, 'POST', `/shared-expenses/${villa.expense.id}/comments`, { body: 'Thanks! Sam said he will pay his share in cash.' });
  await api(diya, 'POST', `/shared-expenses/${villa.expense.id}/comments`, { body: 'Can we split by room size next time too? 😄' });
  await settle(rohan, {
    context: 'GROUP', groupId: goa.id, payerUserId: rohan.id, recipientUserId: me.id,
    amountMinor: rupees(2000), settledAt: daysAgo(10, 18), notes: 'Part payment, rest after salary',
  });
  const wrong = await settle(diya, {
    context: 'GROUP', groupId: goa.id, payerUserId: diya.id, recipientUserId: aarav.id,
    amountMinor: rupees(1500), settledAt: daysAgo(9, 11),
  });
  await api(aarav, 'POST', `/settlements/${wrong.settlement.id}/reverse`, { reason: 'Diya sent it to the wrong UPI ID' });
  await api(aarav, 'POST', '/reminders', { targetUserId: me.id, groupId: goa.id, currency: 'INR' }).catch((e) =>
    console.warn(`  (reminder skipped: ${e.message.slice(0, 120)})`),
  );

  // ------------------------------------------------------------ 2. Flatmates
  // Simplify debts OFF; here Aarav owes you, while in Goa you owe Aarav, so
  // the People list shows a cross-group offset.
  const flat = await createGroup(aarav, {
    name: 'Flat 302, Koramangala',
    description: '[demo] Rent, bills and groceries',
    category: 'HOME',
    currency: 'INR',
    simplifyDebts: false,
  });
  await addMembers(aarav, flat.id, [me, priya]);
  await api(aarav, 'PATCH', `/groups/${flat.id}/members/${me.id}/role`, { role: 'ADMIN' }).catch(() => {});
  await expense(me, {
    context: 'GROUP', groupId: flat.id, title: 'Rent (this month)', categoryKey: 'Rent & Home',
    totalAmountMinor: rupees(45000), expenseDate: daysAgo(5, 10), splitMethod: 'EXACT',
    notes: 'Room sizes: master, medium, small',
    payers: [{ ...u(me), paidAmountMinor: rupees(45000) }],
    participants: [
      { ...u(me), exactAmountMinor: rupees(18000) }, { ...u(aarav), exactAmountMinor: rupees(15000) },
      { ...u(priya), exactAmountMinor: rupees(12000) },
    ],
  });
  await expense(aarav, {
    context: 'GROUP', groupId: flat.id, title: 'BESCOM electricity bill', categoryKey: 'Bills & Utilities',
    totalAmountMinor: rupees(3600), expenseDate: daysAgo(4, 19), splitMethod: 'EQUAL',
    payers: [{ ...u(aarav), paidAmountMinor: rupees(3600) }], participants: [u(me), u(aarav), u(priya)],
  });
  await expense(priya, {
    context: 'GROUP', groupId: flat.id, title: 'BigBasket groceries', categoryKey: 'Food & Dining',
    totalAmountMinor: rupees(2850), expenseDate: daysAgo(2, 20), splitMethod: 'EQUAL',
    payers: [{ ...u(priya), paidAmountMinor: rupees(2850) }], participants: [u(me), u(aarav), u(priya)],
  });
  await expense(aarav, {
    context: 'GROUP', groupId: flat.id, title: 'Cook & cleaning help', categoryKey: 'Rent & Home',
    totalAmountMinor: rupees(6000), expenseDate: daysAgo(3, 9), splitMethod: 'SHARES',
    payers: [{ ...u(aarav), paidAmountMinor: rupees(6000) }],
    participants: [{ ...u(me), shares: 1 }, { ...u(aarav), shares: 1 }, { ...u(priya), shares: 1 }],
  });
  await api(me, 'POST', '/recurring-expenses', {
    context: 'GROUP', groupId: flat.id, title: 'ACT Fibernet WiFi', categoryKey: 'Bills & Utilities',
    totalAmountMinor: rupees(1200), currency: 'INR', splitMethod: 'EQUAL', frequency: 'MONTHLY',
    startDate: daysAgo(-25, 9),
    payers: [{ ...u(me), paidAmountMinor: rupees(1200) }], participants: [u(me), u(aarav), u(priya)],
  }).catch((e) => console.warn(`  (recurring expense skipped: ${e.message.slice(0, 160)})`));

  // ---------------------------------------------------------- 3. Lunch club
  // Everyone has paid up: shows a "Settled up" group with history.
  const lunch = await createGroup(diya, {
    name: 'Office Lunch Club',
    description: '[demo] Friday lunches near the office',
    category: 'FRIENDS',
    currency: 'INR',
    simplifyDebts: true,
  });
  await addMembers(diya, lunch.id, [me, rohan, priya]);
  await expense(diya, {
    context: 'GROUP', groupId: lunch.id, title: 'Truffles burgers', categoryKey: 'Food & Dining',
    totalAmountMinor: rupees(2400), expenseDate: daysAgo(20, 13), splitMethod: 'EQUAL',
    payers: [{ ...u(diya), paidAmountMinor: rupees(2400) }], participants: [u(me), u(diya), u(rohan), u(priya)],
  });
  await expense(me, {
    context: 'GROUP', groupId: lunch.id, title: 'Meghana biryani', categoryKey: 'Food & Dining',
    totalAmountMinor: rupees(1600), expenseDate: daysAgo(13, 13), splitMethod: 'EQUAL',
    payers: [{ ...u(me), paidAmountMinor: rupees(1600) }], participants: [u(me), u(diya), u(rohan), u(priya)],
  });
  const tokens = { [me.id]: me, [diya.id]: diya, [rohan.id]: rohan, [priya.id]: priya };
  const lunchBal = await api(diya, 'GET', `/groups/${lunch.id}/balances`);
  for (const d of lunchBal.suggestedRepayments) {
    await settle(tokens[d.fromUserId], {
      context: 'GROUP', groupId: lunch.id, payerUserId: d.fromUserId, recipientUserId: d.toUserId,
      amountMinor: d.amountMinor, settledAt: daysAgo(8, 15),
    });
  }

  // -------------------------------------------------------------- 4. NYC (USD)
  // A USD group with one INR expense: other-currency balances on the card.
  const nyc = await createGroup(me, {
    name: 'New York Trip',
    description: '[demo] Thanksgiving week in NYC',
    category: 'TRIP',
    currency: 'USD',
    simplifyDebts: false,
  });
  await addMembers(me, nyc.id, [aarav, diya]);
  await expense(me, {
    context: 'GROUP', groupId: nyc.id, title: 'Hotel in Midtown', categoryKey: 'Travel',
    totalAmountMinor: '90000', expenseDate: daysAgo(30, 15), splitMethod: 'EQUAL',
    payers: [{ ...u(me), paidAmountMinor: '90000' }], participants: [u(me), u(aarav), u(diya)],
  });
  await expense(aarav, {
    context: 'GROUP', groupId: nyc.id, title: 'Broadway: Hamilton', categoryKey: 'Entertainment',
    totalAmountMinor: '36000', expenseDate: daysAgo(29, 19), splitMethod: 'EQUAL',
    payers: [{ ...u(aarav), paidAmountMinor: '36000' }], participants: [u(me), u(aarav), u(diya)],
  });
  await expense(diya, {
    context: 'GROUP', groupId: nyc.id, title: 'Uber to JFK', categoryKey: 'Transport',
    totalAmountMinor: '8400', expenseDate: daysAgo(26, 6), splitMethod: 'EQUAL',
    payers: [{ ...u(diya), paidAmountMinor: '8400' }], participants: [u(me), u(aarav), u(diya)],
  });
  await expense(diya, {
    context: 'GROUP', groupId: nyc.id, title: 'US visa appointment fees', categoryKey: 'Travel', currency: 'INR',
    totalAmountMinor: rupees(1800), expenseDate: daysAgo(60, 11), splitMethod: 'EQUAL',
    payers: [{ ...u(diya), paidAmountMinor: rupees(1800) }], participants: [u(me), u(aarav), u(diya)],
  });

  // ------------------------------------------------------- 5. Archived reunion
  const reunion = await createGroup(rohan, {
    name: 'College Reunion 2025',
    description: '[demo] Batch of 2021 meetup',
    category: 'EVENT',
    currency: 'INR',
  });
  await addMembers(rohan, reunion.id, [me, priya]);
  await expense(rohan, {
    context: 'GROUP', groupId: reunion.id, title: 'Venue booking at Toit', categoryKey: 'Entertainment',
    totalAmountMinor: rupees(9000), expenseDate: daysAgo(70, 19), splitMethod: 'EQUAL',
    payers: [{ ...u(rohan), paidAmountMinor: rupees(9000) }], participants: [u(me), u(rohan), u(priya)],
  });
  for (const p of [me, priya]) {
    await settle(p, {
      context: 'GROUP', groupId: reunion.id, payerUserId: p.id, recipientUserId: rohan.id,
      amountMinor: rupees(3000), settledAt: daysAgo(65, 12),
    });
  }
  await api(rohan, 'POST', `/groups/${reunion.id}/archive`, {});

  // ------------------------------------------------- 6. Invitation to a group
  const wedding = await createGroup(meera, {
    name: "Meera & Arjun's Wedding",
    description: '[demo] Sangeet, outfits and gifts',
    category: 'EVENT',
    currency: 'INR',
  });
  await addMembers(meera, wedding.id, [diya]);
  await expense(meera, {
    context: 'GROUP', groupId: wedding.id, title: 'Sangeet choreographer', categoryKey: 'Entertainment',
    totalAmountMinor: rupees(12000), expenseDate: daysAgo(6, 18), splitMethod: 'EQUAL',
    payers: [{ ...u(meera), paidAmountMinor: rupees(12000) }], participants: [u(meera), u(diya)],
  });
  await api(meera, 'POST', `/groups/${wedding.id}/invitations`, { inviteeUserId: me.id, channel: 'IN_APP' });

  // ------------------------------------------------------ 7. Direct expenses
  await expense(aarav, {
    context: 'DIRECT', counterpartyUserId: me.id, title: 'Airport cab (just us two)', categoryKey: 'Transport',
    totalAmountMinor: rupees(1800), expenseDate: daysAgo(1, 22), splitMethod: 'EQUAL',
    payers: [{ ...u(aarav), paidAmountMinor: rupees(1800) }], participants: [u(me), u(aarav)],
  });
  await expense(me, {
    context: 'DIRECT', counterpartyUserId: diya.id, title: 'Concert tickets', categoryKey: 'Entertainment',
    totalAmountMinor: rupees(3000), expenseDate: daysAgo(7, 20), splitMethod: 'EQUAL',
    payers: [{ ...u(me), paidAmountMinor: rupees(3000) }], participants: [u(me), u(diya)],
  });

  await expense(rohan, {
    context: 'DIRECT', counterpartyUserId: me.id, title: 'IPL tickets: RCB vs CSK', categoryKey: 'Entertainment',
    totalAmountMinor: rupees(7000), expenseDate: daysAgo(3, 19), splitMethod: 'EQUAL',
    payers: [{ ...u(rohan), paidAmountMinor: rupees(7000) }], participants: [u(me), u(rohan)],
  });

  // --------------------------------------------------------- 8. Invite links
  const goaLink = await api(me, 'POST', `/groups/${goa.id}/invitations`, { channel: 'LINK', maxUses: 25 });
  const samLink = await api(me, 'POST', `/groups/${goa.id}/invitations`, {
    channel: 'LINK', guestIdentityId: sam.id,
  }).catch(() => null);

  // ------------------------------------------------------------ Summary
  const people = await api(me, 'GET', '/balances/people');
  const goaBal = await api(me, 'GET', `/groups/${goa.id}/balances`);
  const finishedAt = new Date().toISOString();
  fs.writeFileSync(
    STATE_FILE,
    JSON.stringify({ meId: me.id, seededAt, finishedAt, groups: { goa: goa.id, flat: flat.id, lunch: lunch.id, nyc: nyc.id, reunion: reunion.id, wedding: wedding.id } }, null, 2),
  );

  const fmt = (minor, cur = 'INR') => `${cur === 'INR' ? '₹' : `${cur} `}${(Number(minor) / 100).toLocaleString('en-IN')}`;
  console.log('\nDone. What you will see as', me.name);
  console.log('  People (net across groups + direct):');
  for (const p of people.people) {
    for (const b of p.balancesByCurrency) {
      const n = BigInt(b.netMinor);
      console.log(
        `    ${p.displayName.padEnd(16)} ${n < 0n ? 'you owe' : 'owes you'} ${fmt((n < 0n ? -n : n).toString(), b.currency)}` +
          `  [${p.breakdown.filter((x) => x.currency === b.currency).map((x) => x.groupName ?? 'Direct').join(', ')}]` +
          (p.offsetsAvailable ? '  ← balances cancel across groups' : ''),
      );
    }
  }
  const st = goaBal.stats.find((x) => x.currency === 'INR');
  console.log(`  Goa Getaway: ${st.rawPaymentCount} person-to-person debts → ${st.simplifiedPaymentCount} payments with Simplify debts`);
  console.log('\n  Invite link (preview → Join):  artha://invite/' + goaLink.inviteToken);
  if (samLink) console.log('  Claim guest "Sam" link (open from another account): artha://invite/' + samLink.inviteToken);
  console.log('\nRemove everything later with:  node --env-file=.env.local scripts/seed-groups-demo.js --reset');
}

(async () => {
  try {
    if (RESET) await reset();
    else await seed();
  } catch (err) {
    console.error('\nSeed failed:', err.message);
    console.error('Partial data may exist; run with --reset to clean up.');
    process.exitCode = 1;
  } finally {
    // The seed's own sessions are revoked so they can't be reused.
    if (sessionIds.length) {
      await prisma.authSession
        .updateMany({ where: { id: { in: sessionIds } }, data: { revokedAt: new Date(), revokeReason: 'demo seed finished' } })
        .catch(() => {});
    }
    await prisma.$disconnect();
  }
})();
