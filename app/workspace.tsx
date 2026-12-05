"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { WorkspacePayload } from "./api/workspace/route";
import type { CreditCase, CaseStatus } from "@/lib/reconciliation";
import type { Source } from "@/lib/imports";
import { sampleFiles, type ImportKind } from "@/lib/fixtures";

const labels: Record<CaseStatus,string> = {short:"Shortfall",credited:"Fully credited",not_due:"Not yet due",needs_evidence:"Needs evidence"};
const importLabels: Record<ImportKind,string> = {
  provider:"Provider credits",customers:"Customer map",claims:"Claim register",
  invoices:"Customer invoices",ledger:"Applied credit ledger",policy:"Reseller policy",
};
const categories = Object.keys(importLabels) as ImportKind[];
type Mode = "demo" | "import";
type QueueView = "action" | "awaiting" | "verified" | "all";
const initialPeriod = (mode:Mode) => mode === "demo" ? "2026-12" : new Date().toISOString().slice(0,7);
const queueViews: [QueueView,string][] = [
  ["action","Needs action"],["awaiting","Awaiting verification"],["verified","Verified"],["all","All cases"],
];

function needsAction(credit:CreditCase) {
  return credit.status==="needs_evidence" || credit.correction?.status==="superseded" ||
    (credit.status==="short" && !credit.correction);
}

function inQueue(credit:CreditCase,view:QueueView) {
  if (view==="all") return true;
  if (view==="action") return needsAction(credit);
  return credit.correction?.status===view;
}

function money(amount:number,currency:string) {
  return new Intl.NumberFormat("en-US",{style:"currency",currency,minimumFractionDigits:2}).format(amount/100);
}
function periodName(period:string) {
  if (!period) return "";
  return new Intl.DateTimeFormat("en-US",{month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(period+"-01T00:00:00Z"));
}
function endpoint(mode:Mode,period:string,options:Record<string,string>={}) {
  return "/api/workspace?"+new URLSearchParams({mode,period,...options}).toString();
}
async function api<T>(url:string,options?:RequestInit):Promise<T> {
  const response=await fetch(url,{...options,cache:"no-store"});
  const data=await response.json();
  if (!response.ok) throw new Error(data.error || "The request failed.");
  return data;
}
function Status({status}:{status:CaseStatus}) {
  return <span className={`status status-${status}`}><i aria-hidden="true"/>{labels[status]}</span>;
}
function Citation({source}:{source:Source}) {
  return <span className="citation">{source.file}<span> · row {source.row}</span></span>;
}

function CaseStatusLabel({credit}:{credit:CreditCase}) {
  const correction = credit.correction?.status;
  if (correction==="awaiting") return <span className="status status-awaiting">Draft approved</span>;
  if (correction==="verified") return <span className="status status-credited">Correction verified</span>;
  if (correction==="superseded") return <span className="status status-needs_evidence">Review correction</span>;
  return <Status status={credit.status}/>;
}

function CaseEvidence({credit}:{credit:CreditCase}) {
  return <section className="case-evidence" aria-label="Case evidence">
    <h3>Evidence</h3>
    <p className="finding">{credit.note}</p>
    <dl className="evidence-list">
      <div>
        <dt>Agreement</dt>
        <dd>{credit.policy ? <><p>{credit.policy.excerpt}</p><Citation source={credit.policy.source}/></>
          : <p className="muted">No approved clause is linked to this case.</p>}</dd>
      </div>
      <div>
        <dt>Applied ledger</dt>
        <dd>{credit.appliedEntries.length ? <ul className="ledger-entries">{credit.appliedEntries.map(row=><li key={row.id}>
          <div><strong>{row.id}</strong><strong>{money(Number(row.values.amount_cents),credit.currency)}</strong></div>
          <Citation source={row.source}/>
        </li>)}</ul> : <p className="muted">No applied entries match this claim.</p>}</dd>
      </div>
      {!!credit.evidenceIssues.length && <div>
        <dt>Entries to review</dt>
        <dd><ul className="ledger-entries">{credit.evidenceIssues.map(row=><li key={row.id}>
          <strong>{row.id}</strong> <Citation source={row.source}/>
        </li>)}</ul></dd>
      </div>}
    </dl>
    <details className="sources" key={credit.id}>
      <summary>Provider, claim and invoice records</summary>
      <ul>
        <li><strong>Provider credit · {credit.provider.id}</strong><Citation source={credit.provider.source}/></li>
        {credit.claim && <li><strong>Approved claim · {credit.claim.id}</strong><Citation source={credit.claim.source}/></li>}
        {credit.mapping && <li><strong>Customer mapping · {credit.customerId}</strong><Citation source={credit.mapping.source}/></li>}
        {credit.invoices.map(invoice=><li key={invoice.id}>
          <strong>Invoice · {invoice.id}</strong>
          <p>{invoice.values.credit_refs ? `Listed credits: ${invoice.values.credit_refs}` : "No credit reference on the invoice."}</p>
          <Citation source={invoice.source}/>
        </li>)}
      </ul>
    </details>
  </section>;
}

export default function CreditWorkspace() {
  const [mode,setMode]=useState<Mode>("demo");
  const [period,setPeriod]=useState(initialPeriod("demo"));
  const [data,setData]=useState<WorkspacePayload>();
  const [view,setView]=useState<QueueView>("action");
  const [search,setSearch]=useState("");
  const [importKind,setImportKind]=useState<"all"|"ledger">("all");
  const [selected,setSelected]=useState("");
  const [page,setPage]=useState<"cases"|"imports">("cases");
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [refresh,setRefresh]=useState(0);
  const dialog=useRef<HTMLDialogElement>(null);
  const detailRef=useRef<HTMLElement>(null);
  const cases=data?.cases ?? [];
  const counts = {
    action:cases.filter(needsAction).length,
    awaiting:cases.filter(credit=>inQueue(credit,"awaiting")).length,
    verified:cases.filter(credit=>inQueue(credit,"verified")).length,
    all:cases.length,
  };
  const query = search.trim().toLowerCase();
  const tableCases = cases.filter(credit=>inQueue(credit,view) &&
    [credit.customerName,credit.customerId,credit.claimId,credit.id].some(field=>field.toLowerCase().includes(query)))
    .sort((first,second)=>Number(needsAction(second))-Number(needsAction(first)) || second.actionable-first.actionable);
  const active=tableCases.find(credit=>credit.id===selected) ?? tableCases[0];
  const result=active && data && Object.hasOwn(data.reviews,active.id) ? data.reviews[active.id] : undefined;
  const currency=data?.currency ?? "USD";
  const currentUrl=endpoint(mode,period);

  useEffect(()=>{
    const controller=new AbortController();
    api<WorkspacePayload>(endpoint(mode,period),{signal:controller.signal})
      .then(payload=>{if(!controller.signal.aborted) setData(payload);})
      .catch(reason=>{if(!controller.signal.aborted) setError(reason.message);});
    return ()=>controller.abort();
  },[mode,period,refresh]);

  function changeMode(value:Mode) {
    if (value===mode) return;
    setData(undefined);setView("action");setSearch("");setSelected("");setPage("cases");setError("");setNotice("");
    setMode(value);setPeriod(initialPeriod(value));
  }
  function selectCase(id:string) {
    setSelected(id);
    if (window.matchMedia("(max-width: 900px)").matches)
      requestAnimationFrame(()=>detailRef.current?.focus());
  }
  async function mutate(label:string,operation:()=>Promise<void>) {
    if (busy) return;
    setBusy(label);setError("");setNotice("");
    try { await operation(); } catch(reason) { setError(reason instanceof Error?reason.message:"Something went wrong."); }
    finally { setBusy(""); }
  }
  function openImport(kind:"all"|"ledger"="all") {
    setImportKind(kind);
    dialog.current?.showModal();
    if (kind==="ledger")
      requestAnimationFrame(()=>dialog.current?.querySelector<HTMLInputElement>("input[name=ledger]")?.focus());
  }
  function upload(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget;
    const files=new FormData(form);
    for (const [key,file] of [...files.entries()]) if (file instanceof File && !file.name) files.delete(key);
    if (![...files.keys()].length) { setError("Select at least one file to import."); return; }
    void mutate("import",async()=>{
      const response=await api<WorkspacePayload & {receipt:{added:{rows:number}[];skipped:string[]}}>(endpoint(mode,period,{action:"import"}),{method:"POST",body:files});
      const affectedCase=response.cases.find(credit=>credit.id===active?.id);
      const isNewlyVerified=active?.correction?.status==="awaiting" && affectedCase?.correction?.status==="verified";
      if (isNewlyVerified) {
        setSelected(affectedCase.id);
        if (view!=="all") setView("verified");
      } else if (affectedCase && view!=="all" && needsAction(affectedCase)) {
        setSelected(affectedCase.id);
        setView("action");
      }
      setData(response);setPage("cases");form.reset();dialog.current?.close();
      const count=response.receipt.added.reduce((sum,item)=>sum+item.rows,0);
      setNotice(isNewlyVerified ? `${affectedCase.customerName}'s correction was verified against the applied ledger.` :
        count ? `Imported ${count} ${count===1?"record":"records"}.` :
        response.receipt.skipped.length ? "These files were already imported. Balances are unchanged." : "Files checked. No new records were added.");
    });
  }
  function investigateCase(record:CreditCase) {
    void mutate("investigate",async()=>{
      setData(await api<WorkspacePayload>(endpoint(mode,period,{action:"investigate",case:record.id}),{method:"POST"}));
    });
  }
  function approveCase(record:CreditCase) {
    void mutate("approve",async()=>{
      setData(await api<WorkspacePayload>(endpoint(mode,period,{action:"approve",case:record.id}),{method:"POST"}));
      setSelected(record.id);
      if (view!=="all") setView("awaiting");
      setNotice("Draft approved. The balance stays open until the ledger shows the credit.");
    });
  }
  function resetDemo() {
    void mutate("reset",async()=>{
      setData(await api<WorkspacePayload>(endpoint(mode,period,{action:"reset-demo"}),{method:"POST"}));
      setSelected("");setView("action");setSearch("");setNotice("Demo data restored.");
    });
  }
  const totals=data?.totals;

  return <>
    <header className="topbar">
      <div className="topbar-inner">
        <a className="brand" href="/" aria-label="Credit Docket home"><i className="brand-mark" aria-hidden="true"><b/><b/><b/></i><span>Credit Docket</span></a>
        <nav aria-label="Workspace views">
          <button aria-current={page==="cases"?"page":undefined} onClick={()=>setPage("cases")}>Reconciliation</button>
          <button aria-current={page==="imports"?"page":undefined} onClick={()=>setPage("imports")}>Import history</button>
        </nav>
        <div className="workspace-switch" aria-label="Workspace">
          <button disabled={!!busy} aria-pressed={mode==="demo"} onClick={()=>changeMode("demo")}>Sandbox</button>
          <button disabled={!!busy} aria-pressed={mode==="import"} onClick={()=>changeMode("import")}>My imports</button>
        </div>
      </div>
    </header>
    <main className="shell">
      <section className="masthead" aria-labelledby="page-title">
        <div>
          <h1 id="page-title">Reseller credit reconciliation</h1>
        </div>
        <div className="masthead-controls">
          <label className="period-picker"><span>Billing cycle</span><input aria-label="Billing cycle" type="month" min="2000-01" max="2099-12" value={period} disabled={!!busy} onChange={event=>{if(event.target.value){setData(undefined);setPeriod(event.target.value);setError("");}}}/></label>
          <button className="primary" disabled={!!busy} onClick={()=>openImport()}>Import files</button>
        </div>
      </section>
      {error && <div className="message error" role="alert">{error} {!data && <button onClick={()=>{setError("");setRefresh(n=>n+1);}}>Retry</button>}<button aria-label="Dismiss error" onClick={()=>setError("")}>×</button></div>}
      {notice && <div className="message" role="status">{notice}<button aria-label="Dismiss update" onClick={()=>setNotice("")}>×</button></div>}
      <section className="metrics" aria-label="Billing cycle totals">
        <div className="metric lead-metric"><span>Outstanding credit</span><strong>{totals ? money(totals.actionable,currency) : "—"}</strong></div>
        <div className="metric"><span>Cases needing action</span><strong>{data ? counts.action : "—"}</strong></div>
        <div className="metric"><span>Awaiting verification</span><strong>{data ? counts.awaiting : "—"}</strong></div>
        <div className="metric"><span>Applied to customers</span><strong>{totals ? money(totals.applied,currency) : "—"}</strong></div>
      </section>
      {page==="cases" ? <section className="review-layout">
        <div className="panel queue">
          <div className="panel-heading"><h2>Case queue</h2></div>
          <div className="filters" role="group" aria-label="Case queue filter">
            {queueViews.map(([id,label])=><button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)}>
              {label}{data && <span className="filter-count" aria-hidden="true">{counts[id]}</span>}
            </button>)}
          </div>
          <div className="queue-search">
            <label htmlFor="case-search" className="visually-hidden">Search customer or claim ID</label>
            <input id="case-search" type="search" placeholder="Search customer or claim ID" value={search} onChange={event=>setSearch(event.target.value)}/>
          </div>
          <div className="table-scroll">
            <table className="case-table">
              <thead><tr><th scope="col">Customer / claim</th><th scope="col">Status</th><th scope="col" className="due-column">Due cycle</th><th scope="col" className="amount-column">Outstanding</th></tr></thead>
              <tbody>{tableCases.map(credit=><tr key={credit.id} className={active?.id===credit.id?"current-row":""}>
                <td><button className="customer-button" aria-pressed={active?.id===credit.id} onClick={()=>selectCase(credit.id)}><strong>{credit.customerName}</strong><span>{credit.claimId || credit.id}</span></button></td>
                <td><CaseStatusLabel credit={credit}/></td>
                <td className="due-column">{periodName(credit.duePeriod ?? "") || "—"}</td>
                <td className="amount-column">{credit.status==="needs_evidence" ? "—" : money(credit.actionable,credit.currency)}</td>
              </tr>)}</tbody>
            </table>
            {!tableCases.length && <div className="empty">
              <h3>{!data ? error ? "Cases unavailable" : "Loading cases…" : !cases.length ? "No credits imported" :
                query ? "No matching cases" : view==="action" ? "No cases need action" :
                view==="awaiting" ? "No corrections awaiting verification" : "No verified corrections"}</h3>
              {data && !cases.length && <><p>Import your provider credits and supporting billing records for this cycle.</p><button className="secondary" onClick={()=>openImport()}>Choose files</button></>}
              {data && !!cases.length && (query
                ? <button className="secondary" onClick={()=>setSearch("")}>Clear search</button>
                : <button className="secondary" onClick={()=>setView(counts.awaiting && view==="action" ? "awaiting" : "all")}>
                  {counts.awaiting && view==="action" ? "Show awaiting verification" : "Show all cases"}
                </button>)}
            </div>}
          </div>
          <div className="table-footer"><span aria-live="polite">{data ? `${tableCases.length} of ${counts.all} cases` : ""}</span>{mode==="demo" && <a href={endpoint(mode,period,{sample:"followup"})}>Download sample follow-up ledger</a>}</div>
        </div>
        <aside className="panel detail" ref={detailRef} tabIndex={-1} aria-label="Credit case details">
          {active ? <>
            <div className="panel-heading"><div><h2>{active.customerName}</h2><p className="mono case-id">{active.claimId || active.id}{active.duePeriod && <span> · Due {periodName(active.duePeriod)}</span>}</p></div><CaseStatusLabel credit={active}/></div>
            <div className="detail-body">
              <div className="comparison"><div><span>Expected</span><strong>{money(active.expected,active.currency)}</strong></div><div><span>Applied</span><strong>{money(active.applied,active.currency)}</strong></div><div className={active.actionable?"difference":""}><span>Outstanding</span><strong>{active.status==="needs_evidence" ? "—" : money(active.actionable,active.currency)}</strong></div></div>
              <CaseEvidence credit={active}/>
              {(active.status==="short" || active.correction) && <section className="correction" aria-label="Correction">
                <h3>Correction</h3>
                {active.correction?.status==="superseded"
                  ? <p>The amount or evidence changed after approval. Review the applied ledger before issuing another correction.</p>
                  : <>
                    <ol className="correction-stages" aria-label="Correction stages">
                      <li aria-current={!active.correction?"step":undefined}>Approve draft</li>
                      <li aria-current={active.correction?.status==="awaiting"?"step":undefined}>Awaiting ledger</li>
                      <li aria-current={active.correction?.status==="verified"?"step":undefined}>Verified</li>
                    </ol>
                    {!active.correction ? <button className="primary" disabled={!!busy} onClick={()=>approveCase(active)}>
                      {busy==="approve"?"Approving…":`Approve ${money(active.actionable,active.currency)} draft`}
                    </button> : active.correction.status==="verified"
                      ? <p className="verified">Applied and verified · {active.correction.id}</p>
                      : <><p><strong>{active.correction.id}</strong> is approved. The {money(active.actionable,active.currency)} balance stays open until the ledger shows the credit.</p>
                        <div className="correction-actions">
                          <a className="secondary" href={endpoint(mode,period,{export:active.id})}>Export correction CSV</a>
                          <button className="primary" disabled={!!busy} onClick={()=>openImport("ledger")}>Upload applied ledger</button>
                        </div>
                      </>}
                  </>}
              </section>}
              <div className="agent-area">
                <div className="agent-head"><h3>Investigation</h3><button className="secondary" disabled={!!busy} onClick={()=>investigateCase(active)}>{busy==="investigate"?"Reviewing evidence…":result?"Run again":"Run review"}</button></div>
                {result && <div className="agent-result" aria-live="polite">
                  <p className="result-mode">{result.mode==="gemini"?result.model:"Local evidence"}</p>
                  {result.notice&&<p className="agent-notice">{result.notice}</p>}
                  <p className="agent-summary">{result.summary}</p>
                  <ol className="steps">{result.steps.map((step,index)=><li key={index}><strong>{step.title} <span>{step.source}</span></strong><p>{step.detail}</p>{step.refs.map((source,i)=><Citation key={i} source={source}/>)}</li>)}</ol>
                </div>}
              </div>
            </div>
          </> : <div className="empty"><h3>Case details</h3><p>Choose a credit case to inspect its evidence and correction status.</p></div>}
        </aside>
      </section> : <section className="panel history">
        <div className="panel-heading"><div><h2>Import history</h2><p>Files used to reconcile this workspace.</p></div><span className="count">{data?.importCount ?? 0}</span></div>
        <div className="table-scroll"><table><thead><tr><th>File</th><th>Type</th><th>New records</th><th>Fingerprint</th></tr></thead>
          <tbody>{data?.imports.map(file=><tr key={file.fingerprint}><td>{file.name}</td><td>{importLabels[file.kind]}</td><td>{file.rows}</td><td className="mono">{file.fingerprint.slice(0,12)}</td></tr>)}</tbody>
        </table></div>
        {!data?.imports.length && <div className="empty"><h3>No files imported</h3><p>Your imported files will appear here.</p></div>}
      </section>}
      <footer className="footer"><span>{mode==="demo"?"Synthetic data · Simulated billing":"File-based reconciliation · No live billing writes"}</span><span>{data?.storage ?? "Connecting"} · {data?.integrations.cognee?"Cognee configured":"Local policy"}{mode==="demo"&&<> · <button disabled={!!busy} onClick={resetDemo}>Reset sandbox</button></>}</span></footer>
    </main>
    <dialog ref={dialog} className="import-dialog" aria-labelledby="import-title" onClose={()=>setError("")}>
      <form onSubmit={upload}>
        <div className="dialog-head"><div>
          <h2 id="import-title">{importKind==="ledger" ? "Upload applied ledger" : "Import billing records"}</h2>
          <p>{importKind==="ledger" ? "Use the billing export that links the applied credit to its correction ID." : `Add files for the ${periodName(period)} billing cycle.`}</p>
        </div><button type="button" className="close" aria-label="Close import dialog" disabled={!!busy} onClick={()=>dialog.current?.close()}>×</button></div>
        <div className={importKind==="ledger"?"file-grid ledger-upload":"file-grid"}>{(importKind==="ledger" ? ["ledger" as const] : categories).map(kind=><div className="file-input" key={kind}>
          <label htmlFor={`import-${kind}`}>{importLabels[kind]}</label><input id={`import-${kind}`} name={kind} type="file" accept={kind==="policy"?".md":".csv"} disabled={!!busy}/>
          <a href={currentUrl+"&sample="+kind} download={sampleFiles[kind]}>Download template</a>
        </div>)}</div>
        {importKind==="all" && <p className="dialog-note">Use synthetic or masked records when running a review with Gemini and Cognee.</p>}
        {error&&<p className="dialog-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button type="button" className="secondary" disabled={!!busy} onClick={()=>dialog.current?.close()}>Cancel</button><button className="primary" disabled={!!busy}>{busy==="import"?"Importing…":"Import selected files"}</button></div>
      </form>
    </dialog>
  </>;
}
