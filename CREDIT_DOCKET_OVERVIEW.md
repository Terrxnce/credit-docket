# Credit Docket

**Credit Docket helps Microsoft cloud resellers prove that service credits reached the right customers.** It finds credits that are due and still missing, shows the evidence behind each shortfall, and verifies the correction against a later billing export.

The question it answers is: *“Microsoft issued this credit. Did the right customer actually receive the right amount?”* Microsoft Partner Center already identifies the customer, product, and invoice associated with a credit. The reseller still needs to check what was applied in its own customer billing records. [Microsoft Partner Center billing guidance](https://learn.microsoft.com/en-us/partner-center/billing/provide-billing-support)

## Who would use it and why

| User | When they use it | What they get |
|---|---|---|
| **Billing analyst at a cloud reseller or MSP** | Before monthly invoices are finalized, or when a customer disputes a credit | A queue of cases that need attention, with the amount due and the evidence beside each case |
| **Billing manager or controller** | When approving adjustments and checking open items at month-end | A record of what finance approved and what the ledger confirms was actually applied |
| **Customer support or account manager** | When a customer asks where their credit is | An answer backed by a claim, agreement clause, and ledger entry |

The best initial customer is a reseller that bills many customer accounts and keeps provider credits, claims, and applied credits in separate systems. The strongest reason to adopt it is **less time investigating exceptions and fewer missed or duplicate credits**. A pilot can measure both against a real billing cycle using masked exports.

## How it works

1. **Import the records.** The MVP accepts provider credits, customer mappings, claims, customer invoices, and an applied-credit ledger as CSVs. An approved policy file supplies the pass-through rate and the billing cycle when the credit is due.
2. **Calculate what’s outstanding.** The backend matches customer and claim IDs, totals valid ledger entries, and applies the policy. It distinguishes a real shortfall from a credit already applied through a separate memo, a credit due next cycle, or a case with missing evidence.
3. **Review and approve.** The billing analyst sees the evidence beside the case. Finance can approve a correction and export a draft CSV for its billing system. The case moves to **Awaiting verification**.
4. **Verify the application.** When billing applies the credit, the analyst uploads the updated ledger. Credit Docket checks the customer, claim, correction ID, and amount before marking the correction **Verified**.

## What makes the workflow agentic

The **reconciliation rules find and price the exception**. The **agent investigates it**.

When an analyst clicks **Run review**, Gemini receives the selected case and can choose among four read-only tools: inspect the approved claim and customer mapping, check invoice references, inspect applied ledger entries, or retrieve the agreement through Cognee. The records it finds inform its next lookup. A partially credited case calls for ledger evidence. A timing question calls for the agreement. An ambiguous customer mapping calls for a person to supply the missing record.

The app shows the tool calls, the source rows, and the recommendation. **The backend controls the numbers, finance approves the draft, and the applied ledger determines whether the correction is verified.** That gives the agent a real investigation job and gives finance a way to check its work.

## Tech stack

| Technology | Role |
|---|---|
| **Next.js, React, and TypeScript** | Exception queue, evidence panel, CSV import and export, and server-side reconciliation |
| **MongoDB Atlas** | Persists imported records, investigation history, and corrections |
| **Gemini** | Selects evidence tools and writes the case explanation. The app uses Gemini 4 Hydrogen as its primary model and Gemini 3.5 Flash-Lite as its fallback. |
| **Cognee Cloud** | Retrieves the relevant agreement clause and claim notes for a case |
| **CSV and Markdown** | Let the team test the workflow with billing exports and an approved policy file |

## Competitors and alternatives

| Product | Where it overlaps |
|---|---|
| **Microsoft Partner Center** | The upstream source for requesting Microsoft credits and identifying them in reconciliation exports. [Microsoft credit requests](https://learn.microsoft.com/en-us/partner-center/billing/request-credit) |
| **Cloudmore** | A close competitor for CSP billing reconciliation. Its reports compare Microsoft and Cloudmore costs and flag discrepancies, including missing customer mappings. [Cloudmore reconciliation report](https://kb.cloudmore.com/kb/microsoft-reconciliation-report-5-0) |
| **CSP Control Center (C3)** | Manages reseller invoices and lets billing teams add customer credit adjustments before invoices are finalized. [C3 adjustment workflow](https://docs.cspcontrolcenter.com/docs/add-adjustments) |
| **AppDirect** | A close competitor on credit execution and tracking. It creates and applies credit memos and shows how much of a memo was applied to each invoice. [AppDirect credit memo workflow](https://help.appdirect.com/platform/Billing/Credit%20memos/create-credit-memos) |
| **Excel and the existing billing system** | The practical alternative. An analyst can match exports, check the agreement, and track corrections manually. Microsoft documents an Excel workflow for reviewing reconciliation files. [Microsoft reconciliation guide](https://learn.microsoft.com/en-us/partner-center/billing/use-the-reconciliation-files) |

**The product’s focus is an independent check across those records.** It follows a specific provider credit through the customer agreement, the approved correction, and the final applied ledger. Existing tools already cover significant parts of that workflow. The commercial question is whether resellers have enough exceptions across systems to pay for a dedicated review and verification step.

## The hackathon pitch

> “Three customers were each owed a $600 outage credit. Their invoices all looked like the credit was missing. Credit Docket found that one customer already received it through a separate memo, one was due next month, and only Acme needed a $200 correction. Then we uploaded the updated ledger and proved Acme received it.”

Show **$200 outstanding → Draft approved, $200 still outstanding → Applied and verified, $0 outstanding**. The last step is the clearest proof of what you built.
