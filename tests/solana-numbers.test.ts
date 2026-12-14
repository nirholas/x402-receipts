import assert from "node:assert/strict";
import { test } from "node:test";
import { Connection } from "@solana/web3.js";
import { resolveTransaction } from "../src/chain.js";

const signature = "5".repeat(88);

for (const integer of [BigInt, Number]) {
  test(`Solana ${integer.name} slot, timestamp and lamports produce a JSON receipt`, async (t) => {
    t.mock.method(Connection.prototype, "getParsedTransaction", async () => ({
      slot: integer(12345),
      blockTime: integer(1700000000),
      transaction: { message: { accountKeys: [] } },
      meta: { fee: integer(5000), err: null },
    }));
    const receipt = await resolveTransaction(signature, { solanaRpcUrl: "http://127.0.0.1:1" });
    assert.equal(receipt.block, 12345);
    assert.equal(receipt.timestamp, "2023-11-14T22:13:20.000Z");
    assert.equal(receipt.feeNative, 0.000005);
    assert.doesNotThrow(() => JSON.stringify(receipt));
  });
}

test("an unsafe Solana slot must not be rounded into another slot", async (t) => {
  t.mock.method(Connection.prototype, "getParsedTransaction", async () => ({
    slot: 9007199254740993n, blockTime: null, meta: null, transaction: { message: { accountKeys: [] } },
  }));
  await assert.rejects(resolveTransaction(signature, { solanaRpcUrl: "http://127.0.0.1:1" }), RangeError);
});

test("an epoch timestamp and a zero fee are different from missing data", async (t) => {
  const reply = t.mock.method(Connection.prototype, "getParsedTransaction", async () => ({
    slot: 0n, blockTime: 0n, meta: { fee: 0n, err: null }, transaction: { message: { accountKeys: [] } },
  }));
  const options = { solanaRpcUrl: "http://127.0.0.1:1" };
  const zero = await resolveTransaction(signature, options);
  assert.deepEqual([zero.block, zero.timestamp, zero.feeNative], [0, "1970-01-01T00:00:00.000Z", 0]);

  reply.mock.mockImplementation(async () => ({
    slot: 1n, blockTime: null, meta: null, transaction: { message: { accountKeys: [] } },
  }));
  const missing = await resolveTransaction(signature, options);
  assert.equal(missing.timestamp, null);
  assert.equal(missing.feeNative, null);
});
