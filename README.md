# Credit Docket

A billing review workspace for cloud resellers. It traces provider outage credits to the customer ledger, finds the remaining amount due, and checks that a finance-approved correction actually reached the customer.

## Run locally

Use Node.js 22.13 or newer.

```powershell
npm install
npm run dev
```

Open [the local workspace](http://127.0.0.1:3000). The app listens on loopback. Each browser session gets its own sandbox and upload workspace. Data is persisted in local SQLite by default. Set `MONGODB_URI` in `.env.local` to use MongoDB.

## Run a reconciliation

1. Open **Sandbox** for December 2026. Acme received $400 of a $600 credit. Bridge received its $600 through a separate memo. Cobalt's $600 is due next cycle.
2. In **Needs action**, open Acme and select **Run review**. The review lists its lookups and source rows or policy clause. Select **Approve $200.00 draft** and **Export correction CSV**. The case moves to **Awaiting verification** with $200 still outstanding.
3. Select **Download sample follow-up ledger**, then **Upload applied ledger** in Acme's correction panel. Import the downloaded file. The workspace matches the correction ID, moves Acme to **Verified**, and shows $0 outstanding. Reimporting the file leaves the balance unchanged. Use **Reset sandbox** to repeat the scenario.
4. To try the original import from scratch, switch to **My imports**, select December 2026, and open **Import files**. Download the template for each of the six slots and upload all six. The templates contain the original sample records. For your own cycle, replace those rows with masked exports that follow the template headers.

The five CSVs cover provider credits, customer mapping, claims, customer invoices, and the applied credit ledger. The sixth file is approved policy Markdown. Write each policy heading as `## REFERENCE | 10000 | 0` for a 100% pass-through due in the same month, followed by the clause text. Match the reference to the claim's `agreement_ref`. Normalized amounts use integer cents. The ledger is append-only and assigns a stable ID to each application or reversal. A correction is verified when the applied ledger shows the full payment of that draft and links it to the same claim, customer, and correction ID.

## Enable Gemini and Cognee

Copy `.env.example` to `.env.local`. Set `GEMINI_API_KEY`, `COGNEE_API_KEY`, and `COGNEE_BASE_URL`. Use the HTTPS tenant API URL from Cognee's API Keys page. Restart the server after editing the file. `GEMINI_MODEL` defaults to `gemini-4-hydrogen` and can be set to a tool-capable model enabled on your project.

The review retries short-lived Gemini errors once. If the primary model times out, stays unavailable, or asks for a longer rate-limit delay, the review can use `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`). The result shows the model that completed the review.

Run Acme's review and look for the Gemini model in the result and **Cognee Cloud** on the agreement lookup. Gemini can choose read-only lookups against the selected case. Cognee indexes the approved clause in a scoped dataset and retrieves its excerpt. The application computes amounts and statuses in code. When hosted services are unavailable, the review identifies the fallback and uses the local source records. Use synthetic or masked data when calling hosted services.

To test how evidence changes the investigation, import the five sample files other than the customer map into **My imports** for December 2026. Run Acme's review. Gemini can inspect the claim and ask for the missing customer link. Import the customer map and review the same case again. The agent can now inspect the applied ledger and retrieve the agreement through Cognee. The backend exposes the $200 shortfall once it can match the customer.

For the hackathon presentation, see the [demo script](CREDIT_DOCKET_DEMO_SCRIPT.md) and [demo video](output/credit-docket-demo.mp4).

## Check the build

```powershell
npm test
npm run typecheck
npm run build
```
