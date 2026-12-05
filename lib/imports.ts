import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { CSV_KINDS, type CsvKind, type ImportFile, type ImportKind } from "./fixtures";
import type { Investigation } from "./investigation";

export type Source = { file: string; row: number };
export type Row = { id: string; values: Record<string, string>; source: Source };
export type Policy = { ref: string; basisPoints: number; offset: number; excerpt: string; source: Source };
export type Correction = { id: string; caseId: string; claimId: string; customerId: string; currency: string; amount: number; approvedAt: string };
export type ImportReceipt = { fingerprint: string; name: string; kind: ImportKind; rows: number; importedAt: string };
export type State = {
  rows: Record<CsvKind, Row[]>;
  policies: Policy[];
  imports: ImportReceipt[];
  corrections: Correction[];
  reviews?: {caseId: string; period: string; evidenceVersion: string; reviewedAt: string; result: Investigation}[];
};

export function blankState(): State {
  return { rows: {provider:[], customers:[], claims:[], invoices:[], ledger:[]}, policies:[], imports:[], corrections:[] };
}

export class ValidationError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const fields: Record<CsvKind, { required: string[]; optional: string[] }> = {
  provider: {required:["provider_credit_id","provider_customer_id","billing_period","currency","amount_cents"],optional:["reference"]},
  customers: {required:["provider_customer_id","customer_id"],optional:["customer_name"]},
  claims: {required:["claim_id","provider_credit_id","customer_id","approved_at","agreement_ref"],optional:["notes"]},
  invoices: {required:["invoice_id","customer_id","billing_period","currency"],optional:["credit_refs"]},
  ledger: {required:["application_id","customer_id","claim_id","amount_cents","applied_at","status"],optional:["correction_id","reverses_entry_id"]},
};

export function validPeriod(value: string) { return /^20\d{2}-(0[1-9]|1[0-2])$/.test(value); }
function validDate(value: string) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10) === value;
}

function readPolicies(file: ImportFile) {
  const lines = file.text.split(/\r?\n/);
  const policies: Policy[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].startsWith("## ")) continue;
    const [ref, rate, delay, extra] = lines[index].slice(3).split("|").map(value => value.trim());
    const lineNumber = index + 1;
    if (!ref || extra !== undefined || !/^\d{1,5}$/.test(rate ?? "") || !/^\d{1,2}$/.test(delay ?? "") || +rate > 10000 || +rate < 1 || +delay > 12)
      throw new ValidationError(`${file.name}:${lineNumber}. Expected ## REFERENCE | basis points (1–10000) | months (0–12).`);
    const body: string[] = [];
    while (index + 1 < lines.length && !lines[index + 1].startsWith("## ")) body.push(lines[++index]);
    const excerpt = body.join("\n").trim();
    if (!excerpt || excerpt.length > 3000) throw new ValidationError(`${file.name}:${lineNumber}. Include a clause excerpt of 1–3000 characters.`);
    policies.push({ref, basisPoints:+rate, offset:+delay, excerpt, source:{file:file.name,row:lineNumber}});
  }
  if (!policies.length) throw new ValidationError(`${file.name}. No policy rule headings were found.`);
  return policies;
}

function centsFromDecimal(value: string) {
  if (!/^-?\d{1,9}(\.\d{1,2})?$/.test(value)) throw new ValidationError("A Microsoft credit amount must be a decimal with at most two places.");
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  return String(Number(whole) * 100 + Number(fraction.padEnd(2,"0")));
}

function providerAdapter(headers: string[], raw: Record<string,string>) {
  if (headers.includes("provider_credit_id")) return raw;
  return {
    provider_credit_id:raw.invoicelineid || raw.id || "",
    provider_customer_id:raw.customerid || "",
    billing_period:(raw.chargeenddate || raw.chargestartdate || "").slice(0,7),
    currency:raw.billingcurrency || raw.currency || "",
    amount_cents:centsFromDecimal(raw.subtotal || ""),
    reference:raw.creditreasoncode || raw.chargetype || "",
  };
}

function readCsv(file: ImportFile & {kind:CsvKind}) {
  let headers: string[] = [];
  let parsed: {record:Record<string,string>; info:{lines:number}}[];
  try {
    parsed = parse(file.text, {
      bom:true, trim:true, skip_empty_lines:true, info:true, max_record_size:16000,
      columns(values: string[]) {
        headers = values.map(value => value.trim().toLowerCase());
        if (new Set(headers).size !== headers.length) throw new Error("Duplicate column headings");
        return headers;
      },
    });
  } catch (error) {
    throw new ValidationError(`${file.name}. Invalid CSV: ${error instanceof Error ? error.message : "malformed rows"}`);
  }
  const isMicrosoft = file.kind === "provider" && !headers.includes("provider_credit_id") && headers.includes("chargetype");
  const schema = fields[file.kind];
  if (!isMicrosoft) {
    const missing = schema.required.filter(field => !headers.includes(field));
    if (missing.length) throw new ValidationError(`${file.name}. Missing columns: ${missing.join(", ")}.`);
  }
  const items: Row[] = [];
  for (const {record,info} of parsed) {
    if (isMicrosoft && record.chargetype.toLowerCase() !== "customercredit") continue;
    const raw = isMicrosoft ? providerAdapter(headers,record) : record;
    const values = Object.fromEntries([...schema.required,...schema.optional].map(key => [key,(raw[key] ?? "").trim()]));
    const row = info.lines;
    const fail = (message: string) => { throw new ValidationError(`${file.name}:${row}. ${message}`); };
    for (const column of schema.required) if (!values[column] && !(file.kind === "ledger" && column === "claim_id")) fail(`${column} is required.`);
    if (Object.values(values).some(value => value.length > 500)) fail("Fields must be 500 characters or shorter.");
    if ("billing_period" in values && !validPeriod(values.billing_period)) fail("Use YYYY-MM for the billing period.");
    if ("currency" in values) {
      values.currency = values.currency.toUpperCase();
      if (!/^[A-Z]{3}$/.test(values.currency)) fail("Use a three-letter currency code.");
    }
    if ("amount_cents" in values && (!/^\d{1,11}$/.test(values.amount_cents) || Number(values.amount_cents) <= 0)) fail("The amount must be positive integer cents.");
    for (const key of ["approved_at","applied_at"]) if (key in values && !validDate(values[key])) fail(`${key} must be a valid YYYY-MM-DD date.`);
    if (file.kind === "ledger") {
      if (!["applied","unapplied","reversed"].includes(values.status)) fail("Use applied, unapplied, or reversed for status.");
      if (values.status === "reversed" && !values.reverses_entry_id) fail("A reversal requires reverses_entry_id.");
    }
    items.push({id:values[schema.required[0]],values,source:{file:file.name,row}});
  }
  return items;
}

export function ingest(previous: State, files: ImportFile[]) {
  const state = structuredClone(previous);
  const added: ImportReceipt[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    if (!file.text.trim()) throw new ValidationError(`${file.name} is empty.`);
    const fingerprint = createHash("sha256").update(file.kind+"\0"+file.text.replace(/^\uFEFF/,"").replace(/\r\n/g,"\n").trimEnd()).digest("hex");
    if (state.imports.some(receipt => receipt.fingerprint === fingerprint)) {
      skipped.push(file.name);
      continue;
    }
    let rows = 0;
    if (file.kind === "policy") {
      const existing = new Map(state.policies.map(policy => [policy.ref,policy]));
      for (const policy of readPolicies(file)) {
        const prior = existing.get(policy.ref);
        if (prior) {
          if (prior.basisPoints !== policy.basisPoints || prior.offset !== policy.offset || prior.excerpt !== policy.excerpt)
            throw new ValidationError(`Policy ${policy.ref} conflicts with an existing version. Use a new reference for an amended clause.`);
        } else {
          existing.set(policy.ref,policy);
          rows++;
        }
      }
      state.policies = [...existing.values()];
    } else {
      const existing = new Map(state.rows[file.kind].map(row => [row.id,row]));
      for (const row of readCsv({...file,kind:file.kind})) {
        const prior = existing.get(row.id);
        if (prior && JSON.stringify(prior.values) !== JSON.stringify(row.values))
          throw new ValidationError(`${file.name}:${row.source.row}. ${row.id} conflicts with an existing record.`);
        if (!prior) {
          existing.set(row.id,row);
          rows++;
        }
      }
      state.rows[file.kind] = [...existing.values()];
    }
    const receipt = {fingerprint,name:file.name,kind:file.kind,rows,importedAt:new Date().toISOString()};
    state.imports.push(receipt);
    added.push(receipt);
  }
  const currencies = new Set([...state.rows.provider,...state.rows.invoices].map(row => row.values.currency));
  if (currencies.size > 1) throw new ValidationError("A workspace supports one currency. Start a new workspace for a different currency.");
  return {state,added,skipped};
}

export function isImportKind(kind: string): kind is ImportKind {
  return kind === "policy" || (CSV_KINDS as readonly string[]).includes(kind);
}
