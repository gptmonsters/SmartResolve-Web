// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import {
  ComplaintDeadline,
  ComplaintNotifications,
  SLAManagement,
} from "../src/features/complaint-workspace/CaseServices";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../src/features/onboarding/client", () => ({ localClient: { rpc } }));
afterEach(() => {
  cleanup();
  rpc.mockReset();
});

it("links an authorized notification and updates the unread count after marking it read", async () => {
  let read = false;
  rpc.mockImplementation(async (_name, { operation }) => {
    if (operation === "mark_read") read = true;
    return {
      data:
        operation === "preferences"
          ? { inApp: true, email: false }
          : {
              unread: Number(!read),
              items: [
                {
                  id: "notification-id",
                  kind: "assign_complaint",
                  scope: "student",
                  institution_id: "first-tenant",
                  complaint_id: "first-complaint",
                  read_at: read ? "now" : null,
                },
              ],
            },
    };
  });
  render(
    <MemoryRouter>
      <ComplaintNotifications />
    </MemoryRouter>,
  );
  expect(await screen.findByText("1 unread")).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "Open complaint" }).getAttribute("href"),
  ).toBe("/portal/student/complaints/first-complaint?institution=first-tenant");
  await userEvent.click(screen.getByRole("button", { name: "Mark read" }));
  expect(await screen.findByText("0 unread")).toBeTruthy();
});

it("keeps attachments unavailable while displaying an escalation", async () => {
  rpc.mockResolvedValue({
    data: {
      sla: { version: 2, dueAt: "2000-01-01T00:00:00Z", escalated: true },
    },
  });
  render(
    <ComplaintDeadline
      institutionId="a"
      complaintId="b"
      revision={1}
      closed={false}
    />,
  );
  expect(await screen.findByText("Escalated")).toBeTruthy();
  expect(
    screen.getByText(/require verified private storage and malware scanning/),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: /upload/i })).toBeNull();
});

it("submits an SLA policy scoped to the selected institution", async () => {
  rpc.mockImplementation(async (_name, { operation }) => ({
    data:
      operation === "sla_save"
        ? { version: 1 }
        : operation === "escalations"
          ? []
          : null,
  }));
  render(<SLAManagement institutionId="selected-tenant" categories={[]} />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Save new SLA version" }),
  );
  expect(await screen.findByText("Saved SLA policy version 1.")).toBeTruthy();
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("complaint_services", {
      operation: "sla_save",
      data: expect.objectContaining({
        institutionId: "selected-tenant",
        timezone: "Africa/Lagos",
        workingDays: [1, 2, 3, 4, 5],
      }),
    }),
  );
});
