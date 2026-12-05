---
title: Reseller Credit Reconciliation
type: builder-brief
status: ready-for-team-review
method: ICM pipeline
---

# Builder’s brief — Reseller Credit Reconciliation

## Start here

Build a web app for the billing manager at a Microsoft Cloud Solution Provider (CSP) reseller. Before monthly invoices go out, it shows which customers received their full outage credit, which are still owed money, and which cases need more evidence.

The repeating unit is **one reseller billing cycle**. Follow [the build sequence](#build-sequence) for ownership and handoffs, [the reconciliation rules](#reconciliation-rules) for shared behavior, and [the demo and acceptance checks](#demo-and-acceptance-checks) for the definition of done. This is a self-contained brief. The stage paths below describe MVP deliverables.

## Why build it

A provider may issue a service credit to a reseller for a particular customer. The reseller then has to apply the right amount to the right customer, under the applicable agreement. The credit may appear on an invoice, as a separate applied memo, or in a different period. A missing invoice line alone tells finance very little.

Microsoft identifies customer credits in its reconciliation exports. Existing reseller tools can also generate invoices and enter credit adjustments. The opportunity to test is whether an **independent check of the final customer billing records** can save the billing team the work of investigating discrepancies and prevent duplicate corrections. The demo proves the workflow. It does not establish how often credits are missed or whether resellers will pay for a separate tool.

## V1 product

- **One workspace and one billing cycle.** Upload synthetic or masked CSVs for one provider and currency. Supply the relevant reseller agreement or a short approved credit policy.
- **One case queue.** Show the customer, claim, expected credit, applied amount, difference, status, and evidence. Call out verified shortfalls separately from cases missing evidence.
- **One investigation panel.** Show the records the agent checked, its reason for checking them, and the finance action it proposes.
- **One correction loop.** Finance approves a draft adjustment and exports it as CSV. A subsequent ledger import verifies that the adjustment was applied. The MVP uses file imports and exports with a synthetic billing environment.

## Data contract

These are proposed MVP input files and normalized fields. The provider adapter maps Microsoft-style export columns into this format. The sample provider export must not imply that Microsoft supplies a dedicated outage claim ID on every credit row.

| Input | Required data for the MVP |
| --- | --- |
| `provider-credits.csv` | Provider credit ID, provider customer ID, billing period, currency, amount in cents, and available reference or credit reason |
| `customer-map.csv` | Provider customer ID and reseller billing customer ID |
| `claim-register.csv` | Claim ID, provider credit ID, customer ID, approval date, and agreement reference |
| `customer-invoices.csv` | Customer ID, invoice ID, billing period, currency, and any credit references on the invoice |
| `applied-credits.csv` | Credit memo or application ID, customer ID, claim reference if available, applied amount in cents, application date, and reversal status |
| `reseller-policy.md` | Approved pass-through terms, due-period rule, and references to the clauses reviewers should see |

Treat the normalized schemas as stable reference inputs. Files uploaded for each billing cycle, computed cases, and draft corrections belong to that run. Keep the source filename and row reference on each normalized record. Store each imported file’s fingerprint and scope records and retrieval to the current reseller workspace and case.

## Reconciliation rules

- The same amount or a similar name is insufficient to link a credit. Use exact customer and claim relationships where available. Missing or conflicting mappings go to **Needs evidence**.
- A provider credit can be due in a later billing period. Apply the reviewer-approved agreement rule before calling it short. Pending evidence and credits not yet due stay out of the actionable shortfall total.
- Count applied credits only. Exclude unapplied memos and account for reversals. If the invoice and the ledger both reference the same applied adjustment, count it once. Compare amounts in integer cents in one configured currency.
- The backend calculates expected, applied, and outstanding amounts and assigns the status. The agent retrieves evidence and proposes a next step. Include the source clause or record with each explanation.
- Finance approval creates an exportable draft. Only verified application data closes a correction. Reimporting an identical file must not create another adjustment or change any totals.

## Build sequence

### 01 Intake — data and reconciliation owner

**Inputs** — six fixture files from the data contract.

**Process** — Build CSV upload, column mapping, input validation, and file deduplication. Seed three customer cases and a follow-up ledger using the acceptance table below.

**Output** — A normalized billing-cycle dataset with source references and a documented input format.

**Check** — Import the fixture set twice. The second import produces no new records. A credit with a missing customer map is retained as unresolved and never assigned to a customer by name.

### 02 Reconcile — backend owner

**Inputs** — Normalized records from Intake and the reconciliation rules.

**Process** — Join provider credit, claim, customer, and application records. Compute the expected and applied amounts and the status. Return the resulting case and its evidence references.

**Output** — A case queue and a case detail payload with stable IDs. Define the payload early so the UI can use fixtures while the backend is being built.

**Check** — The case statuses and actionable total match the acceptance table. A ledger row pointing to another customer never counts toward the case.

### 03 Investigate — agent owner

**Inputs** — One case, the selected reseller’s contract references, and scoped lookup tools.

**Process** — Give Gemini read-only tools for claim lookup, applied-credit lookup, and policy retrieval through Cognee. Let the agent select its follow-up based on the records it finds. Return source references, the suggested action, and what evidence is still missing when applicable.

**Output** — A visible record of tool calls and a source-backed recommendation for the selected case.

**Check** — Change the evidence for a case during the demo. The agent takes a different follow-up step or asks for the missing record. Verify that it cannot clear a balance or approve a correction on its own.

### 04 Resolve and demo — frontend and demo owners

**Inputs** — The case detail payload, agent evidence, and the follow-up ledger.

**Process** — Build the queue, case detail, human approval, draft export, and ledger reimport. Use the distinction between an approved draft and a credit actually applied to the customer’s account as the final demo beat.

**Output** — One working web app and a repeatable demo run.

**Check** — A teammate who did not build the app follows the demo below without editing records by hand. They can see why each case reached its outcome and verify that the corrected amount arrived.

## Demo and acceptance checks

All three synthetic customers are owed $600, and none of their first imported invoices displays a credit.

| Case | Additional evidence | Expected result |
| --- | --- | --- |
| **A — partial credit** | $400 applied separately for the correct claim and customer, balance due this cycle | **$200 short** and one proposed $200 correction |
| **B — separate full credit** | $600 already applied through a separate memo tied to the same claim | **Fully credited**, with evidence and no correction |
| **C — later billing cycle** | Approved agreement makes the credit due next cycle | **Not yet due**, excluded from the actionable shortfall |

1. Import the first billing cycle. Show **$200 actionable**, not $1,800 based on the invoice view alone.
2. Open A and B. Show different evidence behind each result. On A, approve and export the draft correction.
3. Import a follow-up ledger with a **new $200 application** linked to A. A becomes **Fully credited** and the actionable shortfall becomes **$0**. C stays not yet due.
4. Reimport the same ledger. Totals stay the same, no duplicate correction is created, and the original evidence remains visible.

## Stack and build order

Use **Next.js and TypeScript** for one web app, **MongoDB** for import, case, and decision records, **Gemini 4 Hydrogen** for tool selection and explanation, and **Cognee** for retrieval over the agreement and claim correspondence. Use the team’s Cognee credits for the hosted retrieval path. Keep amount and status checks deterministic.

Build the first vertical slice from CSV import through a single verified case. In parallel, the frontend can work from the agreed case payload and the agent owner can wire the scoped lookups. Add draft export and follow-up import before polishing. The finished demo should show new data changing the outcome during the run.

## References

- [ICM Architect, upstream revision 8bc2f56](https://github.com/RinDig/icm-architect/tree/8bc2f5610d3843b3ffa31a142effe6b6337fef3c) informed the numbered pipeline and the input, output, and check for each stage. The pipeline is expressed in this single brief for team handoff.
- [Microsoft Partner Center reconciliation fields](https://learn.microsoft.com/en-us/partner-center/billing/modern-invoice-reconciliation-file) and [Microsoft guidance on customer credits](https://learn.microsoft.com/en-us/partner-center/billing/provide-billing-support) explain what the upstream export can identify.
- [Example reseller credit obligation](https://www.insight.com/en_US/help/microsoft-cloud-care-reseller-agreement.html) and [CSP Control Center credit adjustments](https://docs.cspcontrolcenter.com/docs/add-adjustments) establish the workflow and existing overlap.
- [Hackathon builder guide](https://drive.google.com/file/d/1q1a75vIKVdX2DBbMYBvAfK0yoqI_IwPB/view) and [Cognee documentation](https://docs.cognee.ai/) support the proposed sponsor integrations.
