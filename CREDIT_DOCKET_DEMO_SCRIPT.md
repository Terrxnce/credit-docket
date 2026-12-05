# Credit Docket demo script

## Before presenting

- Open [Credit Docket](http://127.0.0.1:3035) in **Sandbox** for **December 2026**.
- Confirm the dashboard shows **$200 outstanding** and the **Needs action** queue is open.
- Click **Download sample follow-up ledger**. Keep the CSV handy for step 5.
- Keep a recording of a successful agent review available in case the live review stalls.

## 1. Introduce the problem

**On screen** · Point to **$200 outstanding**.

> Imagine a small business buys Microsoft 365 through an IT company. That IT company is the cloud reseller. When Microsoft issues an outage credit, the reseller gets it on one bill and has to apply it on another. That’s where a credit can get missed or only partly applied. Credit Docket checks whether the customer actually got what they were owed.

## 2. Show the cases

**Click** · **All cases**, then return to **Needs action** and point to Acme.

> In this sample, three customers are each owed a $600 credit. Bridge already got its credit through a separate memo. Cobalt’s credit is due next month. Acme is the only customer we need to act on today. They were owed $600, received $400, and are still owed $200.

## 3. Explain what the agent does

**Click** · With Acme selected, click **Run review**. While it runs, point to the ledger entry and the agreement in the evidence panel.

> The app has already calculated the $200 from the billing records. The agent’s job is to investigate why it’s outstanding. Gemini chooses which records to check. It can look at the claim, the invoice, the applied ledger, or ask Cognee to retrieve the agreement. Here on the right, you can already see the $400 ledger entry and the clause that says when the credit is due.

**On screen** · When the review finishes, point to the tool trace and the **Cognee Cloud** label.

> Here’s the agreement it retrieved and the evidence it used. A billing analyst can check those sources before approving anything.

## 4. Approve the draft

**Click** · **Approve $200.00 draft**. Pause on **Awaiting verification** and point to **$200 outstanding**.

> Now I’m approving the $200 correction for billing. Watch the balance. It still says $200. We’ve authorized the correction, and we’re waiting for the ledger to confirm Acme received it.

## 5. Verify the applied credit

**Click** · **Upload applied ledger**, select `follow-up-ledger.csv`, and click **Import selected files**. Pause on **$0** and **Applied and verified**.

> In this sample, billing has now applied the credit. I’m uploading the updated ledger. Credit Docket matches the entry to Acme, the claim, and the correction ID. Now the balance is zero, and we have the record that proves it.

## 6. Close

**Click** · Reload the page and open **Verified**.

> I can reopen the case and the verified correction is still there. That’s Credit Docket. It finds who still needs a credit and gives finance the evidence to close the case.

## If the live agent review stalls

**On screen** · Show the recording of a completed review, then return to the live app for approval and ledger upload.

> Here’s the source-backed review from our rehearsal.

**Presenter cue** · Slow down at **$200 after approval** and **$0 after upload**.
