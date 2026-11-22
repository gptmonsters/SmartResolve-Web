import { randomUUID } from "node:crypto";

export async function processComplaintServices({ rpc, send }) {
  const maintenance = await rpc("process_complaint_services", {});
  let delivered = 0;
  let failed = 0;
  for (let index = 0; index < 100; index += 1) {
    const lease = randomUUID();
    const job = await rpc("complaint_notification_delivery", { lease });
    if (!job) break;
    if (job.cancelled) continue;
    let outcome = "sent";
    try {
      await send({
        to: job.recipient,
        subject: "A new SmartResolve update",
        text: "Sign in to view your update: http://localhost:5173/onboarding/workspace",
        messageId: "<smartresolve-notification-" + job.id + "@localhost>",
        disableFileAccess: true,
        disableUrlAccess: true,
      });
    } catch {
      outcome = "failed";
    }
    const result = await rpc("complaint_notification_delivery", {
      lease,
      notification: job.id,
      outcome,
    });
    if (!result.acknowledged) throw new Error("Notification lease was lost.");
    if (outcome === "sent") delivered += 1;
    else failed += 1;
  }
  return { maintenance, delivered, failed };
}
