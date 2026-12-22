// Review-only Deno runtime smoke. No real secrets, requests or DB.
import {configureCaptureBroker} from "../server/configured-broker.mjs";
import {createConfiguredNativeBindingHandler} from "../../backend/edge-candidate/handler.mjs";
const origin = "https://m26-canary.iberfit.cl";
const request = (o = origin) => new Request("http://127.0.0.1/", {
  method: "POST", headers: {origin: o, "content-type": "application/json"}, body: "{}"
});
const forbidden = () => { throw Error("unexpected upstream"); };
const status = async (handler: (req: Request) => Promise<Response>, o: string, expected: number) => {
  const r = await handler(request(o));
  if (r.status !== expected || r.headers.get("cache-control") !== "no-store") throw Error("unexpected runtime response");
};
Deno.test("unconfigured capture broker denies before DB or Auth", async () => {
  const handler = configureCaptureBroker({getEnv: () => undefined, makePool: forbidden, fetchImpl: forbidden});
  await status(handler, origin, 503);
  await status(handler, "https://app.iberfit.cl", 403);
});
Deno.test("unconfigured identity issuer denies before Auth", async () => {
  const handler = await createConfiguredNativeBindingHandler({getEnv: () => undefined, fetchImpl: forbidden});
  await status(handler, origin, 503);
  await status(handler, "https://app.iberfit.cl", 403);
});

Deno.test("configured enrollment exercises actual Deno crypto and dedicated pool construction", async () => {
  const {generateKeyPairSync,createHash}=await import("node:crypto");
  const env:Record<string,string>={
    SUPABASE_URL:"https://gjztkdwfmunnzhtvxrsu.supabase.co",
    IBERFIT_CAPTURE_BROKER_ENABLED:"false",
    IBERFIT_CAPTURE_BROKER_ENROLLMENT_ONLY:"true",
    IBERFIT_CAPTURE_BROKER_PUBLISHABLE_KEY:"sb_publishable_testsynthetic",
    IBERFIT_CAPTURE_BROKER_DATABASE_URL:"postgresql://iberfit_capture_login:"+"x".repeat(40)+"@db.gjztkdwfmunnzhtvxrsu.supabase.co:5432/postgres"
  };
  for(const name of ["IBERFIT_CAPTURE_GRANT","IBERFIT_CAPTURE_RECEIPT"]){
    const {privateKey,publicKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
    env[name+"_PKCS8"]=privateKey.export({format:"der",type:"pkcs8"}).toString("base64url");
    env[name+"_PIN_SHA256"]=createHash("sha256").update(publicKey.export({format:"der",type:"spki"})).digest("hex");
  }
  let stage="";
  const handler=configureCaptureBroker({getEnv:(k:string)=>env[k],makePool:()=>({connect:forbidden}),fetchImpl:forbidden,onConfiguration:(s:string)=>{stage=s}});
  if(stage!=="ENROLLMENT_READY")throw Error("DENO_CAPTURE_CONFIGURATION_"+stage);
  const r=await handler(new Request("http://127.0.0.1/",{method:"OPTIONS",headers:{origin,"access-control-request-method":"POST"}}));
  if(r.status!==204)throw Error("DENO_CAPTURE_MODE");
});
