import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ChainReceipt } from "../src/chain.js";
import { ReceiptLedger } from "../src/ledger.js";

const lower = `0x${"ab".repeat(32)}`;
const mixed = `0x${"Ab".repeat(32)}`;

function receipt(transaction: string, rail: ChainReceipt["rail"] = "evm"): ChainReceipt {
  return {
    transaction,
    rail,
    network: rail === "evm" ? "base" : "solana",
    status: "success",
    block: 123,
    timestamp: "2026-09-01T00:00:00Z",
    submitter: null,
    transfers: [
      { from: "buyer", to: "seller", amount: 2, amountRaw: "2000000", asset: "token", symbol: "USDC", decimals: 6 },
    ],
    feeNative: null,
    explorerUrl: `https://example.com/tx/${transaction}`,
  };
}

test("refreshing a Base receipt with different hex casing counts the payment once", () => {
  const ledger = new ReceiptLedger({ ephemeral: true });
  const first = ledger.record(receipt(mixed), { label: "first lookup" });
  const retry = ledger.record(receipt(lower), { category: "data" });

  assert.equal(ledger.summary().count, 1);
  assert.equal(ledger.summary().totalUsd, 2);
  assert.equal(retry.resolvedAt, first.resolvedAt);
  assert.deepEqual(retry.metadata, { label: "first lookup", category: "data" });
  assert.deepEqual(ledger.get(mixed), retry);
});

test("a persisted mixed-case hash can be looked up and annotated in lowercase", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "receipt-ledger-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "book.json");
  new ReceiptLedger({ file }).record(receipt(mixed));
  const reopened = new ReceiptLedger({ file });
  assert.equal(reopened.get(lower)?.transaction, mixed);
  assert.equal(reopened.annotate(lower, { label: "report" })?.transaction, mixed);
  assert.equal(new ReceiptLedger({ file }).get(mixed)?.metadata.label, "report");
});

test("legacy duplicates retain the first resolution and the latest annotations regardless of file order", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "receipt-ledger-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "book.json");
  const record = new ReceiptLedger({ ephemeral: true }).record(receipt(lower));
  const firstAt = "2026-09-01T00:00:00Z";
  const lastAt = "2026-09-02T00:00:00Z";
  const first = { ...record, resolvedAt: firstAt, updatedAt: firstAt, metadata: { label: "old", category: "data" } };
  const last = { ...record, transaction: mixed, resolvedAt: lastAt, updatedAt: lastAt, metadata: { label: "new" } };

  for (const rows of [[first, last], [last, first]]) {
    writeFileSync(file, JSON.stringify(rows));
    const ledger = new ReceiptLedger({ file });
    assert.equal(ledger.summary().totalUsd, 2);
    assert.equal(ledger.get(lower)?.resolvedAt, firstAt);
    assert.deepEqual(ledger.get(mixed)?.metadata, { label: "new", category: "data" });
  }
});

test("Solana signatures differing only in case remain separate", () => {
  const ledger = new ReceiptLedger({ ephemeral: true });
  const sig = "a".repeat(88);
  ledger.record(receipt(sig, "solana"));
  ledger.record(receipt(sig.toUpperCase(), "solana"));
  assert.equal(ledger.summary().count, 2);
  assert.equal(ledger.summary().totalUsd, 4);
});
