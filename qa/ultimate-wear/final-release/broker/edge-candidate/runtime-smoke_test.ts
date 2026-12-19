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
