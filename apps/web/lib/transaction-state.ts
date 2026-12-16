export function classifyTransactionError(error: unknown, persistedHash: string | null) {
  const message = error instanceof Error ? error.message : String(error);
  const terminal = /^TX_(?:REJECTED|FAILED):([0-9a-f]{64})$/.exec(message);
  if (terminal && terminal[1] === persistedHash) return 'FAILED' as const;
  return persistedHash ? 'PENDING' as const : 'REVIEW' as const;
}
