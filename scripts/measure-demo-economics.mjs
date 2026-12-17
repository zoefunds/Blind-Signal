import { readFileSync, writeFileSync } from 'node:fs';

const rotation = JSON.parse(readFileSync('docs/evidence/provider-auto-rotation-2026-12-17.json', 'utf8'));
const timeout = JSON.parse(readFileSync('docs/evidence/timeout-rotation-2026-12-17.json', 'utf8'));
const circuit = JSON.parse(readFileSync('docs/evidence/circuit-tests.json', 'utf8'));
const worker = JSON.parse(readFileSync('docs/evidence/worker-job-8.json', 'utf8'));
const horizon = 'https://horizon-testnet.stellar.org';

async function transaction(label, hash, expectedLedger) {
  const response = await fetch(`${horizon}/transactions/${hash}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`${label}: Horizon HTTP ${response.status}`);
  const tx = await response.json();
  if (tx.hash !== hash || !tx.successful || tx.ledger !== expectedLedger || !/^\d+$/.test(String(tx.fee_charged))) {
    throw new Error(`${label}: transaction confirmation mismatch`);
  }
  return { label, hash, ledger: tx.ledger, createdAt: tx.created_at, feeChargedStroops: String(tx.fee_charged), feeChargedXlm: (Number(tx.fee_charged) / 10_000_000).toFixed(7) };
}

const requests = rotation.jobs.flatMap((job) => [
  ['fund', job.fundHash, job.fundLedger],
  ['settle', job.settleHash, job.settleLedger],
].map(([action, hash, ledger]) => transaction(`job-${job.id}-${action}`, hash, ledger)));
requests.push(transaction(`job-${timeout.jobId}-fund`, timeout.fundHash, timeout.fundLedger));
requests.push(transaction(`job-${timeout.jobId}-refund`, timeout.refundHash, timeout.refundLedger));
const transactions = await Promise.all(requests);
const timings = circuit.results.filter((result) => result.name && result.name.match(/^(inventory|revenue|zero|max)/) && Number.isInteger(result.provingMs)).map((result) => result.provingMs).sort((a, b) => a - b);
if (timings.length !== 7 || worker.status !== 'CONFIRMED_SETTLEMENT') throw new Error('Missing expected proof timing evidence');

const evidence = {
  observedAtUtc: new Date().toISOString(),
  network: 'Stellar Testnet',
  asset: rotation.asset,
  sourceEvidence: ['docs/evidence/provider-auto-rotation-2026-12-17.json', 'docs/evidence/timeout-rotation-2026-12-17.json', 'docs/evidence/circuit-tests.json', 'docs/evidence/worker-job-8.json'],
  horizon,
  jobs: rotation.jobs.map((job) => ({ jobId: job.id, status: 'SETTLED', priceAtomic: job.priceAtomic, providerPayoutAtomic: job.payoutAtomic, protocolFeeAtomic: job.feeAtomic, transactions: transactions.filter((tx) => tx.label.startsWith(`job-${job.id}-`)) })).concat({ jobId: timeout.jobId, status: 'REFUNDED', priceAtomic: timeout.priceAtomic, refundAtomic: timeout.priceAtomic, transactions: transactions.filter((tx) => tx.label.startsWith(`job-${timeout.jobId}-`)) }),
  localCircuitProvingMs: { sampleCount: timings.length, min: timings[0], median: timings[3], max: timings.at(-1) },
  workerJob8ProvingMs: worker.provingMs,
  chargedNetworkFeeTotalStroops: String(transactions.reduce((sum, tx) => sum + BigInt(tx.feeChargedStroops), 0n)),
  limitations: ['Stroops are XLM network fees charged to the transaction source, not USDC costs or provider compute costs.', 'Only six selected confirmed transactions from three synthetic Testnet jobs are measured; no production unit cost or demand inference.', 'Testnet USDC has no cash value. No XLM/USD conversion or customer willingness-to-pay estimate is made.'],
};
writeFileSync('docs/evidence/market-unit-economics-2026-12-17.json', `${JSON.stringify(evidence, null, 2)}\n`);
console.log(`Verified ${transactions.length} Horizon transactions; charged ${evidence.chargedNetworkFeeTotalStroops} stroops total`);
