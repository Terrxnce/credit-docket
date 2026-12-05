import { strict as assert } from "node:assert";
import { test } from "node:test";
import { demoFiles } from "../lib/fixtures";
import { blankState, ingest } from "../lib/imports";
import { investigate } from "../lib/investigation";
import { buildCases } from "../lib/reconciliation";

test("Gemini-selected tools retrieve scoped Cognee evidence and leave the amount untouched", async t => {
  const env = {
    GEMINI_API_KEY:"gemini-test",
    GEMINI_MODEL:"gemini-4-hydrogen",
    GEMINI_FALLBACK_MODEL:"gemini-3.5-flash-lite",
    COGNEE_API_KEY:"cognee-test",
    COGNEE_BASE_URL:"https://tenant.cognee.ai",
  };
  const previous = Object.entries(env).map(([key]) => [key,process.env[key]] as const);
  t.after(() => {
    for (const [key,value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env,env);
  const state = ingest(blankState(),demoFiles).state;
  const [record] = buildCases(state,"2026-12");
  let dataset: FormDataEntryValue | null = null;
  const seen: string[] = [];
  let primaryFailures = 0;
  let fallbackScenario = false;
  let missingMappingScenario = false;
  t.mock.method(globalThis,"fetch",async (input:URL|string,init:RequestInit) => {
    const {host,pathname} = new URL(input);
    const headers = new Headers(init.headers);
    seen.push(pathname);
    if (host === "generativelanguage.googleapis.com") {
      assert.equal(pathname,"/v1/interactions");
      assert.equal(headers.get("x-goog-api-key"),env.GEMINI_API_KEY);
      const body = JSON.parse(String(init.body));
      assert.equal(body.store,false);
      assert.equal(body.input[0].type,"user_input");
      if (missingMappingScenario) {
        assert.deepEqual(body.tools.map((tool:{name:string})=>tool.name),["inspect_claim"]);
        if (body.input.length === 1)
          return Response.json({steps:[{type:"function_call",id:"claim",name:"inspect_claim"}]});
        const evidence = JSON.parse(body.input[2].result[0].text);
        assert.equal(evidence.mapping,undefined);
        return Response.json({steps:[{type:"model_output",content:[{type:"text",text:"Supply the customer mapping for tenant-acme."}]}]});
      }
      if (fallbackScenario && body.model === env.GEMINI_MODEL) {
        primaryFailures++;
        return primaryFailures === 1
          ? Response.json({}, {status:503,headers:{"Retry-After":"0"}})
          : Response.json({}, {status:429,headers:{"Retry-After":"60"}});
      }
      assert.equal(body.model,fallbackScenario ? env.GEMINI_FALLBACK_MODEL : env.GEMINI_MODEL);
      if (body.input.length === 1) {
        assert.ok(body.tools.every((tool: {name:string}) => !tool.name.includes("approve")));
        return Response.json({steps:[
          {type:"thought",signature:"keep-this-signature"},
          {type:"function_call",id:"policy",name:"retrieve_policy"},
          {type:"function_call",id:"ledger",name:"inspect_applied_ledger"},
        ]});
      }
      assert.equal(body.input[1].signature,"keep-this-signature");
      assert.equal(body.input[4].type,"function_result");
      assert.equal(body.input[4].call_id,"policy");
      assert.match(body.input[4].result[0].text,/Cognee sample extract/);
      assert.match(body.input[5].result[0].text,/"appliedCents":40000/);
      return Response.json({steps:[{type:"model_output",content:[{type:"text",text:"CLAIM-101 needs a $200 correction."}]}]});
    }
    assert.equal(host,"tenant.cognee.ai");
    assert.equal(headers.get("x-api-key"),env.COGNEE_API_KEY);
    if (init.body instanceof FormData) {
      dataset = init.body.get("datasetName");
      assert.match(String(dataset),/^credit-policy-[a-f0-9]{28}$/);
      assert.ok(init.body.get("data") instanceof Blob);
      return Response.json({status:"ok"});
    }
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.datasets,[dataset]);
    if (pathname === "/api/v1/cognify") return Response.json({status:"ok"});
    assert.equal(pathname,"/api/v1/search");
    assert.equal(body.search_type,"CHUNKS");
    return Response.json(["Cognee sample extract"]);
  });
  const result = await investigate(record,"integration-test");
  assert.equal(result.mode,"gemini");
  assert.deepEqual(result.steps.map(step => step.source),["Cognee Cloud","Source records"]);
  assert.deepEqual(seen,["/v1/interactions","/api/v1/add","/api/v1/cognify","/api/v1/search","/v1/interactions"]);
  fallbackScenario = true;
  const recovered = await investigate(record,"integration-fallback-test");
  assert.equal(primaryFailures,2);
  assert.equal(recovered.mode,"gemini");
  assert.equal(recovered.model,env.GEMINI_FALLBACK_MODEL);
  assert.deepEqual(recovered.steps.map(step => step.source),["Cognee Cloud","Source records"]);
  assert.match(recovered.notice ?? "",/429/);
  missingMappingScenario = true;
  const [unmapped] = buildCases(ingest(blankState(),demoFiles.filter(file=>file.kind!=="customers")).state,"2026-12");
  const unresolved = await investigate(unmapped,"integration-missing-mapping");
  assert.equal(unresolved.mode,"gemini");
  assert.deepEqual(unresolved.steps.map(step=>step.title),["Verify customer and claim"]);
  assert.match(unresolved.summary,/customer mapping/);
  assert.equal(buildCases(state,"2026-12")[0].actionable,20000);
  assert.equal(state.corrections.length,0);
});
