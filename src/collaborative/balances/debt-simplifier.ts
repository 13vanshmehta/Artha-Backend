export interface BalanceNode {
  participantKey: string;
  userId: string | null;
  guestIdentityId: string | null;
  netBalanceMinor: bigint;
}

export interface SimplifiedTransfer {
  fromKey: string;
  fromUserId: string | null;
  fromGuestId: string | null;
  toKey: string;
  toUserId: string | null;
  toGuestId: string | null;
  amountMinor: bigint;
}

/**
 * Deterministic debt simplification per currency.
 * Preserves every participant's exact net position while reducing the number
 * of settlement transfers. Does NOT claim global minimum (NP-hard subset-sum),
 * but performs exact-match pairing followed by largest-creditor/debtor greedy matching.
 */
export function simplifyDebts(nodes: BalanceNode[]): SimplifiedTransfer[] {
  const totalNet = nodes.reduce((acc, n) => acc + n.netBalanceMinor, 0n);
  if (totalNet !== 0n) {
    throw new Error(`Cannot simplify non-zero-sum balances: sum=${totalNet}`);
  }

  const debtors = nodes
    .filter((n) => n.netBalanceMinor < 0n)
    .map((n) => ({
      ...n,
      remaining: -n.netBalanceMinor,
    }));

  const creditors = nodes
    .filter((n) => n.netBalanceMinor > 0n)
    .map((n) => ({
      ...n,
      remaining: n.netBalanceMinor,
    }));

  const transfers: SimplifiedTransfer[] = [];

  // Sort deterministically by (remaining DESC, participantKey ASC)
  const sortDesc = <T extends { remaining: bigint; participantKey: string }>(
    arr: T[],
  ) =>
    arr.sort((a, b) => {
      if (b.remaining !== a.remaining) {
        return b.remaining > a.remaining ? 1 : -1;
      }
      return a.participantKey.localeCompare(b.participantKey);
    });

  sortDesc(debtors);
  sortDesc(creditors);

  // Pass 1: exact 1-to-1 matches
  for (const d of debtors) {
    if (d.remaining === 0n) continue;
    const exactCreditor = creditors.find(
      (c) => c.remaining === d.remaining && c.remaining > 0n,
    );
    if (exactCreditor) {
      transfers.push({
        fromKey: d.participantKey,
        fromUserId: d.userId,
        fromGuestId: d.guestIdentityId,
        toKey: exactCreditor.participantKey,
        toUserId: exactCreditor.userId,
        toGuestId: exactCreditor.guestIdentityId,
        amountMinor: d.remaining,
      });
      d.remaining = 0n;
      exactCreditor.remaining = 0n;
    }
  }

  // Pass 2: greedy largest-debtor to largest-creditor matching
  let di = 0;
  let ci = 0;
  sortDesc(debtors);
  sortDesc(creditors);

  while (di < debtors.length && ci < creditors.length) {
    const d = debtors[di];
    const c = creditors[ci];

    if (d.remaining === 0n) {
      di++;
      continue;
    }
    if (c.remaining === 0n) {
      ci++;
      continue;
    }

    const transferAmt = d.remaining < c.remaining ? d.remaining : c.remaining;
    transfers.push({
      fromKey: d.participantKey,
      fromUserId: d.userId,
      fromGuestId: d.guestIdentityId,
      toKey: c.participantKey,
      toUserId: c.userId,
      toGuestId: c.guestIdentityId,
      amountMinor: transferAmt,
    });

    d.remaining -= transferAmt;
    c.remaining -= transferAmt;

    if (d.remaining === 0n) di++;
    if (c.remaining === 0n) ci++;
  }

  return transfers;
}
