# Smart Settle algorithm (`artha-opt-v2`)

Code: `src/collaborative/smart-settle/settlement-solver.ts` (pure solver) and
`optimization-engine.ts` (explanations, metrics, persistence shape).
Tests: `settlement-solver.spec.ts`, `optimization-engine.spec.ts`, `test/smart-settle.e2e-spec.ts`.

## The problem, stated precisely

Input: per-context net positions `b[i][c]` (participant `i`, context `c` = one group or
one direct pair; positive = is owed). Contexts in one plan share one currency.

Output, in priority order:

1. **Correct books.** After all payments and netting, every `b[i][c]` is exactly 0.
   Each group's balances must be right on their own, not only the global total.
2. **Fewest payments** that actually move money.
3. **Socially acceptable payments.** Prefer paying people you already share expenses
   with. The most common complaint about "simplify debts" in other apps is being told
   to pay someone you never dealt with.
4. **Minimum money moved.** Any debtor→creditor plan moves exactly `Σ positive nets`,
   which is the lower bound. So this objective is met automatically and is not traded
   against the others.

## Stage 1: fewest payments (`solveMinTransfers`)

With `n` non-zero global balances, a group of `k` people whose balances sum to zero
can always be settled in `k − 1` payments, and no fewer. So

```
min #payments = n − (maximum number of disjoint zero-sum groups)
```

Finding that partition is NP-hard (it reduces from subset-sum / partition), so:

* **Peel exact pairs first.** If `+x` and `−x` both exist, some optimal partition
  contains `{+x, −x}`. Exchange argument: if they sit in different groups G1, G2,
  replace them with `{+x,−x}` and `(G1∪G2)∖{±x}`, which has the same count. If they
  sit in the same group G, splitting off `{±x}` adds a group. Peeling is therefore
  always safe and shrinks the DP.
* **Exact DP over subsets** for the remaining ≤ 20 balances:
  `dp[mask] = max_{i∈mask} dp[mask∖i] + [sum(mask) = 0]`, O(n·2ⁿ) time, about 9 MB at
  n = 20. The zero-sum masks on any argmax chain from the full mask down to ∅ delimit
  the groups. Subset sums use `float64`, guarded so every sum is exactly representable;
  if that guard fails we fall back to the heuristic.
* **Heuristic above 20** (rare in practice): peel zero-sum triples using a hash
  (O(n²)), then settle the rest greedily. The result is reported as
  `optimality: 'HEURISTIC'`, with a trivial lower bound of `max(#debtors, #creditors)`.

**Pairing inside a group costs nothing.** Within a zero-sum group, any order of
debtor→creditor payments uses ≤ k − 1 payments: each payment zeroes at least one side,
and the last one zeroes both. So we pick the order to favour, in this order: exact
amount match, direct expense history (2), shared group (1), stranger (0), larger
amount, then key order for determinism. Strangers appear only when every plan with the
minimum count needs them.

Measured against the v1 method (exact-match pass, then largest-first greedy) on random
instances: with round amounts (₹100–₹1,000, typical of trips), v1 needed one extra
payment in 9% of 6-person groups, 19% of 8-person groups, 30% of 10-person groups and
38% of 12-person groups. With irregular amounts the gap is under 2%. v2 is never worse.
The solver tests check v2 against an independent backtracking brute force on 400
random instances.

`DIRECT_ONLY` strategy: net every pair across contexts and settle directly. It uses
more payments, but nobody pays a stranger. The preview reports both counts so the user
can choose.

## Stage 2: booking payments into the right groups (`routeAcrossContexts`)

A global payment `d → k` must be booked into contexts. Model each context as a hub
node:

```
participant i --(owes in c)--> H_c --(is owed in c)--> participant j
```

The positions form a valid flow: each hub conserves flow, and each participant's net
equals its global balance. A payment is routed along a fewest-hop path, for example
`d → H_goa → j → H_flat → k`. That books *d settles j in Goa* and *j settles k in
Flatmates*. The bridge member `j` sends and receives no money (debt novation), and
`j` must approve the plan because their group balances change.

* **Pass 1** routes the solver's chosen pairs.
* **Pass 2 (fallback).** If a chosen pair cannot be fully routed (for example, people in
  disconnected groups), the remainder is re-paired by flow decomposition. From any node
  with outstanding debt, a path to a node with outstanding credit always exists.
  Proof sketch: let R be the set of nodes reachable from the debtor. If every node in
  R had net ≤ 0 with the debtor < 0, R's outflow would exceed its inflow. But every
  arc out of R goes to a hub reachable from R, and every hub's outflow returns into R,
  which is a contradiction. Fallbacks can only add payments, so the plan is then
  marked `HEURISTIC` unless it still meets the lower bound.
* **Pass 3 (netting).** Whatever remains is a pure circulation, made of debts that cancel
  across groups. Example: "I owe you ₹500 in Goa, you owe me ₹500 in Flatmates". These
  are decomposed into cycles and exposed as `nettingEntries`. They are booked as
  zero-cash settlements only after every affected participant approves.

Every route is stored with its instruction. Partial payments consume the routes in
order (`sliceRoutes`), so a partial payment books consistent amounts in every context
it touches.

**Property tested:** for 300 random multi-group instances, applying every routed
booking plus every netting cycle brings every `b[i][c]` to exactly 0.

## Execution rules (service layer)

| Rule | Why |
|---|---|
| Payments and netting require `READY` (everyone approved) | Bookings change the group balances of bridges and netting participants |
| Only the payer, recipient or plan creator can record a payment | Prevents third parties from logging other people's money |
| Only the recipient (or the creator, for a guest recipient) can confirm or reject | Confirmation means "I received it" |
| Reject reverses every per-group booking of the batch in one transaction | A cross-group payment must never be half-reversed |
| Staleness is checked for every active status, excluding the plan's own bookings; the scope is rebuilt as the creator | A plan must not execute against balances it was not computed from. v1 checked only while pending, and rebuilt the scope as the viewer, which broke direct plans viewed by the friend |
| `PLAN_STALE` → 409 | The client shows "Refresh plan" |
