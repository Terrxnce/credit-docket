import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { demoFiles, followupFile, type ImportFile } from "@/lib/fixtures";
import { blankState, ingest, isImportKind, type State, validPeriod, ValidationError } from "@/lib/imports";
import { approveCorrection, buildCases, correctionCsv, currentCorrectionCase } from "@/lib/reconciliation";
import { evidenceVersion, integrations, investigate, type Investigation } from "@/lib/investigation";
import { readWorkspace, storageLabel, updateWorkspace } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxUpload = 2_000_000;
const cookieName = "credit_workspace";
const samplePeriod = "2026-12";
function context(request: NextRequest) {
  const cookie = request.cookies.get(cookieName)?.value;
  const session = cookie && /^[a-f0-9-]{36}$/.test(cookie) ? cookie : randomUUID();
  const mode = request.nextUrl.searchParams.get("mode") === "import" ? "import" : "demo";
  const period = request.nextUrl.searchParams.get("period") ||
    (mode === "demo" ? samplePeriod : new Date().toISOString().slice(0,7));
  if (!validPeriod(period)) throw new ValidationError("Choose a valid YYYY-MM billing cycle.");
  return {session,id:`${session}:${mode}`,period,mode,initial:() => mode === "demo" ? ingest(blankState(),demoFiles).state : blankState()};
}

function payload(state: State, scope:ReturnType<typeof context>) {
  const cases = buildCases(state,scope.period);
  const reviews = Object.create(null) as Record<string,Investigation>;
  const evidence = new Map(cases.map(record => [record.id, evidenceVersion(record)]));
  for (const review of state.reviews ?? []) {
    if (review.period === scope.period && evidence.get(review.caseId) === review.evidenceVersion) {
      reviews[review.caseId] = review.result;
    }
  }
  return {
    cases,reviews,period:scope.period,mode:scope.mode,integrations:integrations(),storage:storageLabel,
    currency:cases[0]?.currency ?? state.rows.provider[0]?.values.currency ?? "USD",
    imports:state.imports.slice(-15).reverse(),importCount:state.imports.length,
    totals: {
      expected:cases.reduce((sum,item)=>sum+item.expected,0),
      applied:cases.reduce((sum,item)=>sum+item.applied,0),
      actionable:cases.reduce((sum,item)=>sum+item.actionable,0),
      unresolved:cases.filter(item=>item.status==="needs_evidence").length,
    },
  };
}
export type WorkspacePayload = ReturnType<typeof payload>;

function json(data:unknown,session:string,status=200) {
  const result = NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
  result.cookies.set(cookieName,session,{httpOnly:true,sameSite:"strict",path:"/",maxAge:604_800});
  return result;
}
function download(text:string,name:string,mime="text/csv") {
  return new NextResponse(text,{headers:{"content-type":mime+"; charset=utf-8","content-disposition":`attachment; filename="${name}"`,"cache-control":"no-store","x-content-type-options":"nosniff"}});
}
function handleError(error:unknown) {
  if (error instanceof ValidationError) return NextResponse.json({error:error.message},{status:error.status});
  console.error("[credit-workspace]",error instanceof Error ? error.name : "Unexpected error");
  return NextResponse.json({error:"The request could not be completed. Check the server connection and try again."},{status:500});
}

export async function GET(request:NextRequest) {
  try {
    const scope = context(request);
    const sample = request.nextUrl.searchParams.get("sample");
    if (sample) {
      const file = sample === "followup" ? followupFile : demoFiles.find(item=>item.kind===sample);
      if (!file) throw new ValidationError("Sample file not found.",404);
      return download(file.text+"\n",file.name,file.kind==="policy" ? "text/markdown" : "text/csv");
    }
    const state = await readWorkspace(scope.id,scope.initial);
    const exportId = request.nextUrl.searchParams.get("export");
    if (exportId) {
      const record = currentCorrectionCase(state,exportId,scope.period);
      return download(correctionCsv(record),"approved-correction.csv");
    }
    return json(payload(state,scope),scope.session);
  } catch (error) { return handleError(error); }
}

export async function POST(request:NextRequest) {
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin && origin !== `http://${host}` && origin !== `https://${host}`)
      throw new ValidationError("Open the workspace directly to make changes.",403);
    if (Number(request.headers.get("content-length")) > maxUpload+25_000)
      throw new ValidationError("Upload at most 2 MB at a time.",413);
    const scope = context(request);
    const action = request.nextUrl.searchParams.get("action");

    if (action==="import") {
      let form:FormData;
      try { form=await request.formData(); } catch { throw new ValidationError("Select CSV or Markdown files to import."); }
      const files:ImportFile[] = [];
      let totalSize=0;
      for (const [kind,file] of form.entries()) {
        if (!isImportKind(kind) || typeof file==="string") throw new ValidationError("Choose an import type for each file.");
        totalSize+=file.size;
        if (totalSize>maxUpload || files.length>=12) throw new ValidationError("Upload at most 12 files totaling 2 MB.",413);
        if (!file.name.toLowerCase().endsWith(kind==="policy"?".md":".csv")) throw new ValidationError(`${file.name} has the wrong file extension for this input.`);
        files.push({kind,name:file.name.replace(/[\r\n]/g," ").slice(0,150),text:await file.text()});
      }
      if (!files.length) throw new ValidationError("Select at least one file to import.");
      const {state,result} = await updateWorkspace(scope.id,scope.initial,old=>{
        const {state,added,skipped}=ingest(old,files);
        return {state,result:{added,skipped}};
      });
      return json({...payload(state,scope),receipt:result},scope.session);
    }

    const caseId=request.nextUrl.searchParams.get("case") ?? "";
    if (action==="approve") {
      const {state}=await updateWorkspace(scope.id,scope.initial,state=>{
        const result=approveCorrection(state,caseId,scope.period);
        return {state,result};
      });
      return json(payload(state,scope),scope.session);
    }
    if (action==="investigate") {
      const state=await readWorkspace(scope.id,scope.initial);
      const record=buildCases(state,scope.period).find(item=>item.id===caseId);
      if (!record) throw new ValidationError("Credit case not found.",404);
      const version = evidenceVersion(record);
      const result = await investigate(record,scope.id);
      const saved = await updateWorkspace(scope.id,scope.initial,latest => {
        const current = buildCases(latest,scope.period).find(item=>item.id===caseId);
        if (!current || evidenceVersion(current) !== version)
          throw new ValidationError("New evidence arrived during the review. Run the review again.",409);
        latest.reviews = [...(latest.reviews ?? []).slice(-99),{
          caseId,period:scope.period,evidenceVersion:version,reviewedAt:new Date().toISOString(),result,
        }];
        return {state:latest,result:null};
      });
      return json(payload(saved.state,scope),scope.session);
    }
    if (action==="reset-demo" && scope.mode==="demo") {
      const {state}=await updateWorkspace(scope.id,scope.initial,()=>({state:scope.initial(),result:null}));
      return json(payload(state,scope),scope.session);
    }
    throw new ValidationError("Choose a supported workspace action.");
  } catch (error) { return handleError(error); }
}
