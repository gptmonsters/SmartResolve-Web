import { execFileSync } from "node:child_process";
import nodemailer from "nodemailer";
import { processComplaintServices } from "../functions/_shared/complaint-worker.mjs";

const output = process.env.SMARTRESOLVE_LOCAL_STATUS_FILE
  ? execFileSync("cat", [process.env.SMARTRESOLVE_LOCAL_STATUS_FILE], {
      encoding: "utf8",
    })
  : execFileSync(
      process.env.SMARTRESOLVE_SUPABASE_CLI || "supabase",
      ["status", "-o", "json"],
      {
        encoding: "utf8",
      },
    );
const config = JSON.parse(output);
const api = new URL(config.API_URL);
if (
  !["localhost", "127.0.0.1"].includes(api.hostname) ||
  !["54321", "55421"].includes(api.port) ||
  api.protocol !== "http:" ||
  api.href !== api.origin + "/" ||
  !config.SERVICE_ROLE_KEY
)
  throw new Error("Expected isolated local Supabase.");
const port = Number(process.env.SMARTRESOLVE_LOCAL_SMTP_PORT || "54325");
if (![54325, 55425].includes(port))
  throw new Error("Expected local Mailpit SMTP port.");
const transport = nodemailer.createTransport({
  host: "127.0.0.1",
  port,
  connectionTimeout: 10000,
  socketTimeout: 30000,
});
const rpc = async (name, data) => {
  const response = await fetch(api.origin + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      apikey: config.SERVICE_ROLE_KEY,
      authorization: "Bearer " + config.SERVICE_ROLE_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error("Local outbox RPC failed (" + response.status + ").");
  const body = await response.text();
  return body ? JSON.parse(body) : null;
};

let result;
try {
  result = await processComplaintServices({
    rpc,
    send: (mail) =>
      transport.sendMail({
        ...mail,
        from: "SmartResolve Local <notifications@example.test>",
      }),
  });
} catch (error) {
  await rpc("record_complaint_worker_run", { succeeded: false }).catch(() => {
    console.error("Complaint worker heartbeat could not be recorded.");
  });
  throw error;
}
await rpc("record_complaint_worker_run", { succeeded: true });
console.log(result);
