import type { Transaction } from '@monopoly/shared';

// Extract the most recent transaction for each player from a chronological list.
export function getLatestTransactionByPlayer(
  transactions: Transaction[] | undefined,
): Record<string, Transaction> {
  const latest: Record<string, Transaction> = {};
  if (!transactions) return latest;
  transactions.forEach((tx) => {
    latest[tx.playerId] = tx;
  });
  return latest;
}

// Format a non-zero transaction delta with an explicit leading '+' or '-'.
export function formatSignedDelta(
  amount: number,
  format: (value: number) => string,
): string {
  const sign = amount > 0 ? '+' : '-';
  return `${sign}${format(Math.abs(amount))}`;
}
