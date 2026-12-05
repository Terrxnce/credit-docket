import { type Correction, type Policy, type Row, type State, ValidationError } from "./imports";

export const statuses = {
  short: "Shortfall", credited: "Fully credited", not_due: "Not yet due", needs_evidence: "Needs evidence",
} as const;
export type CaseStatus = keyof typeof statuses;
export type CreditCase = {
  id: string;
  customerId: string;
  customerName: string;
  claimId: string;
  currency: string;
  expected: number;
  applied: number;
  actionable: number;
  duePeriod: string | null;
  status: CaseStatus;
  note: string;
  provider: Row;
  mapping?: Row;
  claim?: Row;
  policy?: Policy;
  invoices: Row[];
  appliedEntries: Row[];
  evidenceIssues: Row[];
  correction?: Correction & {status:"awaiting" | "verified" | "superseded"};
};

function group(rows: Row[], key: string) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const value = row.values[key];
    const entries = groups.get(value);
    if (entries) entries.push(row);
    else groups.set(value,[row]);
  }
  return groups;
}
function monthAfter(period: string, offset: number) {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0,7);
}

export function buildCases(state: State, period: string): CreditCase[] {
  const maps = new Map(state.rows.customers.map(row => [row.id,row]));
  const claims = group(state.rows.claims.filter(row => row.values.approved_at.slice(0,7) <= period),"provider_credit_id");
  const policies = new Map(state.policies.map(policy => [policy.ref,policy]));
  const invoices = group(state.rows.invoices.filter(row => row.values.billing_period <= period),"customer_id");
  const ledger = state.rows.ledger.filter(row => row.values.applied_at.slice(0,7) <= period);
  const byClaim = group(ledger,"claim_id");
  const unlinked = group(ledger.filter(row => !row.values.claim_id),"customer_id");
  const corrections = new Map(state.corrections.map(row => [row.caseId,row]));

  return state.rows.provider.filter(row => row.values.billing_period <= period).map(provider => {
    const mapping = maps.get(provider.values.provider_customer_id);
    const customerId = mapping?.values.customer_id ?? "";
    const claimMatches = claims.get(provider.id) ?? [];
    const claim = claimMatches.length === 1 ? claimMatches[0] : undefined;
    const claimId = claim?.id ?? "";
    const policy = claim ? policies.get(claim.values.agreement_ref) : undefined;
    const related = claimId ? byClaim.get(claimId) ?? [] : [];
    const wrongCustomer = related.filter(row => row.values.customer_id !== customerId);
    const customerMissingReferences = unlinked.get(customerId) ?? [];
    const matching = related.filter(row => row.values.customer_id === customerId);
    const applications = new Map(matching.filter(row => row.values.status === "applied").map(row => [row.id,row]));
    const reversed = new Set<string>();
    const badReversals: Row[] = [];
    for (const row of matching) {
      if (row.values.status !== "reversed") continue;
      const target = applications.get(row.values.reverses_entry_id);
      if (!target || Number(target.values.amount_cents) !== Number(row.values.amount_cents) || target.values.applied_at > row.values.applied_at || reversed.has(target.id)) {
        badReversals.push(row);
      } else {
        reversed.add(target.id);
      }
    }
    const appliedEntries = [...applications.values()].filter(row => !reversed.has(row.id));
    const applied = appliedEntries.reduce((sum,row) => sum+Number(row.values.amount_cents),0);
    const expected = policy ? Math.round(Number(provider.values.amount_cents)*policy.basisPoints/10000) : Number(provider.values.amount_cents);
    const duePeriod = policy ? monthAfter(provider.values.billing_period,policy.offset) : null;
    const difference = Math.max(expected - applied,0);
    const evidenceIssues = [...wrongCustomer,...customerMissingReferences,...badReversals];

    let status: CaseStatus = "needs_evidence";
    let note: string;
    if (!mapping) note = "No verified customer mapping was found for this provider credit.";
    else if (!claim) note = claimMatches.length ? "More than one claim points to this credit." : "No approved claim links this credit to the customer.";
    else if (claim.values.customer_id !== customerId) note = "The approved claim and customer mapping disagree.";
    else if (!policy) note = "The agreement reference is missing from the approved policy.";
    else if (wrongCustomer.length || badReversals.length || (difference > 0 && customerMissingReferences.length)) note = "A ledger entry needs a verified customer, claim or reversal link before a correction can be proposed.";
    else if (applied > expected) note = "The applied amount exceeds the expected credit. Review the difference.";
    else if (difference === 0) {
      status = "credited";
      note = "The full credit is applied to the verified customer and claim.";
    } else if (duePeriod && duePeriod > period) {
      status = "not_due";
      note = `The approved agreement makes this credit due in ${duePeriod}.`;
    } else {
      status = "short";
      note = "The credit is due, and the applied ledger entries do not cover the full amount.";
    }
    const draft = corrections.get(provider.id);
    const appliedToDraft = draft ? appliedEntries.filter(row => row.values.correction_id === draft.id)
      .reduce((sum,row) => sum+Number(row.values.amount_cents),0) : 0;
    const correctionStatus = status === "credited" && draft && appliedToDraft === draft.amount ? "verified"
      : status === "short" && difference === draft?.amount ? "awaiting" : "superseded";
    return {
      id:provider.id, customerId,
      customerName:mapping?.values.customer_name || customerId || provider.values.provider_customer_id,
      claimId, currency:provider.values.currency, expected, applied, actionable:status==="short" ? difference : 0,
      duePeriod, status, note, provider, mapping, claim, policy, invoices:invoices.get(customerId) ?? [],
      appliedEntries,evidenceIssues, correction:draft ? {...draft,status:correctionStatus} : undefined,
    };
  });
}

export function currentCorrectionCase(state: State, caseId: string, period: string): CreditCase {
  const record = buildCases(state,period).find(item => item.id === caseId);
  if (!record) throw new ValidationError("Credit case not found.",404);
  if (record.status !== "short") throw new ValidationError("Only a verified shortfall can be approved.",409);
  const latestPeriod = state.rows.ledger.reduce((latest,row) => {
    const ledgerPeriod = row.values.applied_at.slice(0,7);
    const related = row.values.claim_id === record.claimId || row.values.customer_id === record.customerId;
    return related && ledgerPeriod > latest ? ledgerPeriod : latest;
  },period);
  if (latestPeriod > period) {
    const latest = buildCases(state,latestPeriod).find(item => item.id === caseId);
    if (latest?.status !== "short" || latest.actionable !== record.actionable || latest.claimId !== record.claimId)
      throw new ValidationError("Later ledger evidence changed this case. Review the latest billing cycle before issuing an adjustment.",409);
  }
  return record;
}

export function approveCorrection(state: State, caseId: string, period: string): Correction {
  const record = currentCorrectionCase(state,caseId,period);
  if (record.correction) {
    if (record.correction.status !== "awaiting") throw new ValidationError("The existing draft no longer matches the current shortfall. Review the applied ledger before issuing a new adjustment.",409);
    return record.correction;
  }
  const draft: Correction = {
    id:`ADJ-${caseId}-1`,caseId,claimId:record.claimId,customerId:record.customerId,
    currency:record.currency,amount:record.actionable,approvedAt:new Date().toISOString(),
  };
  state.corrections.push(draft);
  return draft;
}

function csvCell(value: string | number) {
  const string = String(value);
  return `"${(/^[\t\r\n =+@-]/.test(string) ? "'" + string : string).replaceAll('"','""')}"`;
}

export function correctionCsv(record: CreditCase) {
  const draft = record.correction;
  if (!draft || draft.status !== "awaiting")
    throw new ValidationError("Only an approved draft matching an outstanding shortfall can be exported.",409);
  return "correction_id,provider_credit_id,claim_id,customer_id,currency,credit_amount_cents\r\n" +
    [draft.id,draft.caseId,draft.claimId,draft.customerId,draft.currency,draft.amount].map(csvCell).join(",") + "\r\n";
}
