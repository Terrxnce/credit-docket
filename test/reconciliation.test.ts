import { strict as assert } from "node:assert";
import { test } from "node:test";
import { demoFiles } from "../lib/fixtures";
import { ingest, blankState } from "../lib/imports";
import { buildCases, approveCorrection, currentCorrectionCase } from "../lib/reconciliation";

function seeded() {
  return ingest(blankState(), demoFiles).state;
}

test("demo distinguishes applied, short and next-cycle credits", () => {
  const cases = buildCases(seeded(), "2026-12");
  assert.deepEqual(cases.map(({ status, expected, applied, actionable }) => [status, expected, applied, actionable]), [
    ["short", 60000, 40000, 20000], ["credited", 60000, 60000, 0], ["not_due", 60000, 0, 0],
  ]);
});

test("an approved correction stays open until an applied ledger event arrives and replay is harmless", () => {
  const state = seeded();
  const [short] = buildCases(state, "2026-12");
  const draft = approveCorrection(state, short.id, "2026-12");
  assert.equal(draft.amount, 20000);
  assert.equal(approveCorrection(state, short.id, "2026-12").id, draft.id);
  assert.equal(buildCases(state, "2026-12")[0].actionable, 20000);
  const drop = { kind: "ledger" as const, name: "corrections.csv", text: "application_id,customer_id,claim_id,amount_cents,applied_at,status,correction_id\nA-002,ACME,CLAIM-101,20000,2026-12-05,applied," + draft.id };
  const after = ingest(state, [drop]).state;
  assert.equal(buildCases(after, "2026-12")[0].status, "credited");
  assert.equal(buildCases(after, "2026-12")[0].correction?.status, "verified");
  assert.equal(ingest(after, [drop]).skipped.length, 1);
  assert.equal(buildCases(after, "2026-12")[0].applied, 60000);
});

test("credits assigned to the wrong customer or without a claim are never assumed to be valid", () => {
  const state = ingest(seeded(), [{
    kind: "ledger", name: "unmapped.csv",
    text: "application_id,customer_id,claim_id,amount_cents,applied_at,status\nwrong,BRIDGE,CLAIM-101,20000,2026-12-05,applied\nunlinked,ACME,,20000,2026-12-05,applied",
  }]).state;
  const c = buildCases(state, "2026-12")[0];
  assert.equal(c.status, "needs_evidence");
  assert.equal(c.applied, 40000);
  assert.equal(c.actionable, 0);
});

test("reversed and unapplied amounts do not count, and import conflicts are atomic", () => {
  const initial = seeded();
  const update = ingest(initial, [{kind:"ledger",name:"changes.csv",text:"application_id,customer_id,claim_id,amount_cents,applied_at,status,reverses_entry_id\nA-001,ACME,CLAIM-101,40000,2026-12-02,applied,\nA-003,ACME,CLAIM-101,40000,2026-12-06,reversed,A-001\nA-004,ACME,CLAIM-101,5000,2026-12-06,unapplied,"}]);
  assert.equal(buildCases(update.state, "2026-12")[0].applied, 0);
  assert.equal(buildCases(initial, "2026-12")[0].applied, 40000);
  assert.throws(() => ingest(initial,[{kind:"ledger",name:"conflict.csv",text:"application_id,customer_id,claim_id,amount_cents,applied_at,status\nA-001,ACME,CLAIM-101,40001,2026-12-02,applied"}]),/conflicts/);
});

test("a missing customer mapping is retained as an unresolved case", () => {
  const state = ingest(blankState(), demoFiles.filter(file => file.kind !== "customers")).state;
  assert.equal(buildCases(state, "2026-12").length, 3);
  assert.ok(buildCases(state,"2026-12").every(c => c.status === "needs_evidence"));
});

test("later applied evidence blocks approval or export from an older billing view", () => {
  const state = seeded();
  const draft = approveCorrection(state,"PC-101","2026-12");
  const updated = ingest(state,[{
    kind:"ledger",name:"january.csv",
    text:"application_id,customer_id,claim_id,amount_cents,applied_at,status,correction_id\nJAN-1,ACME,CLAIM-101,20000,2027-01-02,applied," + draft.id,
  }]).state;
  assert.equal(buildCases(updated,"2026-12")[0].actionable,20000);
  assert.equal(buildCases(updated,"2027-01")[0].correction?.status,"verified");
  assert.throws(() => currentCorrectionCase(updated,"PC-101","2026-12"),/Later ledger evidence/);
  assert.throws(() => approveCorrection(updated,"PC-101","2026-12"),/Later ledger evidence/);
});
