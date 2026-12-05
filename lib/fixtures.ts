export const CSV_KINDS = ["provider", "customers", "claims", "invoices", "ledger"] as const;
export type CsvKind = (typeof CSV_KINDS)[number];
export type ImportKind = CsvKind | "policy";
export type ImportFile = { kind: ImportKind; name: string; text: string };

export const sampleFiles: Record<ImportKind, string> = {
  provider: "provider-credits.csv",
  customers: "customer-map.csv",
  claims: "claim-register.csv",
  invoices: "customer-invoices.csv",
  ledger: "applied-credits.csv",
  policy: "reseller-policy.md",
};

export const demoFiles: ImportFile[] = [
  {kind: "provider", name: sampleFiles.provider, text: [
    "provider_credit_id,provider_customer_id,billing_period,currency,amount_cents,reference",
    "PC-101,tenant-acme,2026-12,USD,60000,Outage OR-95",
    "PC-102,tenant-bridge,2026-12,USD,60000,Outage OR-95",
    "PC-103,tenant-cobalt,2026-12,USD,60000,Outage OR-95",
  ].join("\n")},
  {kind: "customers", name: sampleFiles.customers, text: [
    "provider_customer_id,customer_id,customer_name",
    "tenant-acme,ACME,Acme Systems", "tenant-bridge,BRIDGE,Bridge Labs", "tenant-cobalt,COBALT,Cobalt Works",
  ].join("\n")},
  {kind: "claims", name: sampleFiles.claims, text: [
    "claim_id,provider_credit_id,customer_id,approved_at,agreement_ref",
    "CLAIM-101,PC-101,ACME,2026-12-01,STANDARD",
    "CLAIM-102,PC-102,BRIDGE,2026-12-01,STANDARD",
    "CLAIM-103,PC-103,COBALT,2026-12-01,NEXT",
  ].join("\n")},
  {kind: "invoices", name: sampleFiles.invoices, text: [
    "invoice_id,customer_id,billing_period,currency,credit_refs",
    "INV-201,ACME,2026-12,USD,", "INV-202,BRIDGE,2026-12,USD,", "INV-203,COBALT,2026-12,USD,",
  ].join("\n")},
  {kind: "ledger", name: sampleFiles.ledger, text: [
    "application_id,customer_id,claim_id,amount_cents,applied_at,status,correction_id,reverses_entry_id",
    "A-001,ACME,CLAIM-101,40000,2026-12-02,applied,,",
    "B-001,BRIDGE,CLAIM-102,60000,2026-12-02,applied,,",
  ].join("\n")},
  {kind: "policy", name: sampleFiles.policy, text: [
    "# Synthetic reseller agreement",
    "## STANDARD | 10000 | 0",
    "Section 6.1. Pass through 100% of the service credit to the named customer in the provider credit’s billing cycle.",
    "## NEXT | 10000 | 1",
    "Section 6.2. Pass through 100% of the service credit in the billing cycle after the provider credit's billing cycle.",
  ].join("\n")},
];

export const followupFile: ImportFile = {
  kind: "ledger",
  name: "follow-up-ledger.csv",
  text: [
    "application_id,customer_id,claim_id,amount_cents,applied_at,status,correction_id,reverses_entry_id",
    "A-002,ACME,CLAIM-101,20000,2026-12-05,applied,ADJ-PC-101-1,",
  ].join("\n"),
};
