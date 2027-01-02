import { applyMoneyBack } from './money-back';

const at = (day: string) => new Date(`${day}T10:00:00Z`);

describe('applyMoneyBack', () => {
  it('undoes an expense up to its cost and leaves the rest as excess', () => {
    const out = applyMoneyBack(134900n, [
      { id: 'a', amountMinor: 150000n, occurredAt: at('2027-01-02') },
    ]);
    expect(out.get('a')).toEqual({ appliedMinor: 134900n, excessMinor: 15100n });
  });

  it('uses up the cost in the order the money arrived, whatever the input order', () => {
    const rows = [
      { id: 'late', amountMinor: 700n, occurredAt: at('2026-12-20') },
      { id: 'early', amountMinor: 600n, occurredAt: at('2026-12-10') },
    ];
    for (const input of [rows, [...rows].reverse()]) {
      const out = applyMoneyBack(1000n, input);
      expect(out.get('early')).toEqual({ appliedMinor: 600n, excessMinor: 0n });
      expect(out.get('late')).toEqual({ appliedMinor: 400n, excessMinor: 300n });
    }
  });
});
