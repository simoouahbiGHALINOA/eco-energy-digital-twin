import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/server.mjs";
import { simulateScenario } from "../src/energy-model.mjs";

const testDirectory = path.dirname(fileURLToPath(import.meta.url));

function scenario(overrides = {}) {
  return {
    id: "microgrid-day-1",
    demandKwh: [2, 6, 1],
    generationKwh: [5, 1, 1],
    batteryCapacityKwh: 2,
    initialSocKwh: 0,
    maxChargeKwh: 2,
    maxDischargeKwh: 1,
    roundTripEfficiency: 1,
    ...overrides,
  };
}

async function startServer(t) {
  const dataDirectory = await mkdtemp(path.join(testDirectory, ".simulation-test-"));
  const server = createApp({ dataDirectory });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dataDirectory, { recursive: true, force: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test("simulation produces deterministic balances and bounded battery state", () => {
  const result = simulateScenario(scenario());
  assert.deepEqual(result, simulateScenario(scenario()));
  assert.deepEqual(result.summary, {
    totalDemandKwh: 9,
    totalGenerationKwh: 7,
    totalImportKwh: 4,
    totalExportKwh: 1,
    finalStateOfChargeKwh: 1,
  });
  assert.deepEqual(result.steps.map((step) => [step.chargeKwh, step.dischargeKwh, step.stateOfChargeKwh]), [
    [2, 0, 2],
    [0, 1, 1],
    [0, 0, 1],
  ]);
});

test("simulation validates profiles, energy bounds, efficiency, and unknown fields", () => {
  assert.throws(() => simulateScenario(scenario({ demandKwh: [] })), /1 to 96 steps/);
  assert.throws(() => simulateScenario(scenario({ generationKwh: [1] })), /equal lengths/);
  assert.throws(() => simulateScenario(scenario({ demandKwh: Array(97).fill(1), generationKwh: Array(97).fill(1) })), /1 to 96 steps/);
  assert.throws(() => simulateScenario(scenario({ initialSocKwh: 3 })), /cannot exceed/);
  assert.throws(() => simulateScenario(scenario({ demandKwh: [Number.POSITIVE_INFINITY], generationKwh: [0] })), /finite number/);
  assert.throws(() => simulateScenario(scenario({ roundTripEfficiency: 0 })), /roundTripEfficiency/);
  assert.throws(() => simulateScenario(scenario({ untrusted: true })), /unexpected scenario field/);
});

test("HTTP API persists results and serializes concurrent duplicate IDs", async (t) => {
  const baseUrl = await startServer(t);
  const [first, second] = await Promise.all([
    fetch(`${baseUrl}/simulations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(scenario()) }),
    fetch(`${baseUrl}/simulations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(scenario()) }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [201, 409]);
  const listing = await fetch(`${baseUrl}/simulations`);
  assert.equal(listing.status, 200);
  assert.equal((await listing.json()).simulations.length, 1);
  assert.equal((await fetch(`${baseUrl}/health`)).status, 200);
});

test("HTTP API rejects malformed and oversized requests without saving a record", async (t) => {
  const baseUrl = await startServer(t);
  const malformed = await fetch(`${baseUrl}/simulations`, { method: "POST", body: "{" });
  const oversized = await fetch(`${baseUrl}/simulations`, {
    method: "POST",
    body: JSON.stringify({ ...scenario(), extra: "x".repeat(70_000) }),
  });
  assert.equal(malformed.status, 400);
  assert.equal(oversized.status, 413);
  assert.deepEqual((await (await fetch(`${baseUrl}/simulations`)).json()).simulations, []);
});
