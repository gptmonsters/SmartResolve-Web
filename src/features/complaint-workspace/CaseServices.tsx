import { useEffect, useState, type FormEvent } from "react";
import { ActionLink, Button, Field, Panel } from "../../components/ui";
import { localClient } from "../onboarding/client";

type Role = "student" | "officer" | "institution-admin";
type Notice = {
  id: string;
  kind: string;
  institution_id: string | null;
  complaint_id: string | null;
  scope: string;
  read_at: string | null;
};
type Inbox = { unread: number; items: Notice[] };
type Preferences = { inApp: boolean; email: boolean };
type Deadline = { version: number; dueAt: string; escalated: boolean };
type Policy = {
  version: number;
  timezone: string;
  working_days: number[];
  holidays: string[];
  opens: string;
  closes: string;
  priority_minutes: Record<string, number>;
  category_minutes: Record<string, Record<string, number>>;
  warning_minutes: number;
  escalation_minutes: number;
  recommendation: string;
};
type Escalation = {
  id: string;
  complaint_id: string;
  kind: string;
  recommendation: string | null;
};
const priorities = ["low", "normal", "high", "urgent"];
const noticeRole: Record<string, Role> = {
  student: "student",
  officer: "officer",
  admin: "institution-admin",
};
const casePath = (role: Role, tenant: string, id: string) =>
  "/portal/" +
  role +
  "/complaints/" +
  encodeURIComponent(id) +
  "?institution=" +
  encodeURIComponent(tenant);
const words = (value: string) => value.replaceAll("_", " ");

async function request<T>(
  operation: string,
  data: Record<string, unknown> = {},
) {
  if (!localClient) throw new Error("Local complaint services unavailable.");
  const response = await localClient.rpc("complaint_services", {
    operation,
    data,
  });
  if (response.error) throw new Error(response.error.message);
  return response.data as T;
}
const failure = (error: unknown) =>
  error instanceof Error ? error.message : "Request failed.";

export function ComplaintNotifications() {
  const [inbox, setInbox] = useState<Inbox>();
  const [preferences, setPreferences] = useState<Preferences>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([
      request<Inbox>("inbox"),
      request<Preferences>("preferences"),
    ]).then(
      ([items, settings]) => {
        if (active) {
          setInbox(items);
          setPreferences(settings);
        }
      },
      (err) => {
        if (active) setError(failure(err));
      },
    );
    return () => {
      active = false;
    };
  }, []);
  const update = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      setInbox(await request<Inbox>("inbox"));
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="Notifications">
      <div className="stack">
        {error && <p role="alert">{error}</p>}
        <p role="status">
          {inbox
            ? inbox.unread + " unread"
            : error
              ? "Notifications unavailable."
              : "Loading notifications…"}
        </p>
        {inbox?.items.length === 0 && <p>No notifications to show.</p>}
        {inbox?.items.map((item) => {
          const role = noticeRole[item.scope];
          return (
            <div key={item.id} className="button-row">
              <span>
                {words(item.kind)}
                {item.read_at ? "" : " · Unread"}
              </span>
              {role && item.institution_id && item.complaint_id && (
                <ActionLink
                  appearance="outline"
                  to={casePath(role, item.institution_id, item.complaint_id)}
                >
                  Open complaint
                </ActionLink>
              )}
              {!item.read_at && (
                <Button
                  appearance="ghost"
                  disabled={busy}
                  onClick={() =>
                    void update(() => request("mark_read", { id: item.id }))
                  }
                >
                  Mark read
                </Button>
              )}
            </div>
          );
        })}
        {preferences && (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              void update(async () =>
                setPreferences(
                  await request<Preferences>("preferences", {
                    inApp: values.has("inApp"),
                    email: values.has("email"),
                  }),
                ),
              );
            }}
          >
            <label>
              <input
                name="inApp"
                type="checkbox"
                defaultChecked={preferences.inApp}
              />{" "}
              Show in-app notifications
            </label>
            <label>
              <input
                name="email"
                type="checkbox"
                defaultChecked={preferences.email}
              />{" "}
              Send updates to my verified email
            </label>
            <Button type="submit" appearance="outline" disabled={busy}>
              Save notification preferences
            </Button>
          </form>
        )}
      </div>
    </Panel>
  );
}

export function ComplaintDeadline({
  institutionId,
  complaintId,
  revision,
  closed,
}: {
  institutionId: string;
  complaintId: string;
  revision: number;
  closed: boolean;
}) {
  const [deadline, setDeadline] = useState<Deadline | null>();
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const result = await request<{ sla: Deadline | null }>(
          "case_services",
          { institutionId, complaintId },
        );
        if (active) {
          setDeadline(result.sla);
          setError("");
          setNow(Date.now());
        }
      } catch (err) {
        if (active) {
          setDeadline(undefined);
          setError(failure(err));
        }
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [institutionId, complaintId, revision]);
  const remaining = deadline ? Date.parse(deadline.dueAt) - now : 0;
  return (
    <Panel title="Deadline and attachments">
      {error ? (
        <p role="alert">{error}</p>
      ) : deadline ? (
        <div className="stack">
          <p>
            Due {new Date(deadline.dueAt).toLocaleString()} · SLA policy v
            {deadline.version}
          </p>
          <p>
            {closed
              ? "Closed"
              : deadline.escalated
                ? "Escalated"
                : remaining <= 0
                  ? "Overdue"
                  : Math.ceil(remaining / 60000) + " minutes remaining"}
          </p>
        </div>
      ) : (
        <p role="status">
          {deadline === null
            ? "No deadline was configured for this complaint cycle."
            : "Loading SLA deadline…"}
        </p>
      )}
      <p>
        Uploading, previewing and downloading files require verified private
        storage and malware scanning. Leave names and identifying details out of
        confidential files and text.
      </p>
    </Panel>
  );
}

export function SLAManagement({
  institutionId,
  categories,
}: {
  institutionId: string;
  categories: { id: string; name: string }[];
}) {
  const [policy, setPolicy] = useState<Policy | null>();
  const [events, setEvents] = useState<Escalation[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([
      request<Policy | null>("sla_policy", { institutionId }),
      request<Escalation[]>("escalations", { institutionId }),
    ]).then(
      ([current, history]) => {
        if (active) {
          setPolicy(current);
          setEvents(history);
        }
      },
      (err) => {
        if (active) setError(failure(err));
      },
    );
    return () => {
      active = false;
    };
  }, [institutionId]);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const fields = Object.fromEntries(values);
    const priorityMinutes = Object.fromEntries(
      priorities.map((p) => [p, Number(fields[p])]),
    );
    const categoryMinutes = Object.fromEntries(
      categories.flatMap(({ id }) => {
        const overrides = priorities.flatMap((p) =>
          fields[id + p] ? [[p, Number(fields[id + p])]] : [],
        );
        return overrides.length ? [[id, Object.fromEntries(overrides)]] : [];
      }),
    );
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await request<{ version: number }>("sla_save", {
        institutionId,
        priorityMinutes,
        categoryMinutes,
        timezone: fields.timezone,
        opens: fields.opens,
        closes: fields.closes,
        workingDays: values.getAll("day").map(Number),
        holidays: String(fields.holidays)
          .split(/[\s,]+/)
          .filter(Boolean),
        warningMinutes: Number(fields.warning),
        escalationMinutes: Number(fields.escalation),
        recommendation: fields.recommendation,
      });
      setStatus("Saved SLA policy version " + result.version + ".");
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="SLA policy and escalations">
      {error && <p role="alert">{error}</p>}
      {policy === undefined ? (
        <p role="status">
          {error ? "SLA policy unavailable." : "Loading SLA policy…"}
        </p>
      ) : (
        <form className="stack" onSubmit={(event) => void save(event)}>
          <p>
            New policies apply when a complaint is created or reopened. Enter
            durations in minutes.
          </p>
          <Field label="IANA time zone">
            <input
              name="timezone"
              required
              defaultValue={policy?.timezone ?? "Africa/Lagos"}
            />
          </Field>
          <div className="content-grid">
            <Field label="Opens">
              <input
                name="opens"
                type="time"
                required
                defaultValue={policy?.opens ?? "08:00"}
              />
            </Field>
            <Field label="Closes">
              <input
                name="closes"
                type="time"
                required
                defaultValue={policy?.closes ?? "16:00"}
              />
            </Field>
          </div>
          <fieldset>
            <legend>Working days</legend>
            <div className="button-row">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                (day, i) => (
                  <label key={day}>
                    <input
                      name="day"
                      type="checkbox"
                      value={i + 1}
                      defaultChecked={
                        policy?.working_days.includes(i + 1) ?? i < 5
                      }
                    />{" "}
                    {day}
                  </label>
                ),
              )}
            </div>
          </fieldset>
          <Field label="Holidays (YYYY-MM-DD, separated by commas)">
            <textarea
              name="holidays"
              defaultValue={policy?.holidays.join(", ")}
            />
          </Field>
          <div className="content-grid">
            {priorities.map((p) => (
              <Field label={p + " priority"} key={p}>
                <input
                  name={p}
                  type="number"
                  min={1}
                  max={10080}
                  required
                  defaultValue={policy?.priority_minutes[p] ?? 480}
                />
              </Field>
            ))}
          </div>
          {categories.length > 0 && (
            <details>
              <summary>Category deadline overrides</summary>
              {categories.map(({ id, name }) => (
                <fieldset key={id}>
                  <legend>{name}</legend>
                  <div className="content-grid">
                    {priorities.map((p) => (
                      <Field label={p + " priority"} key={p}>
                        <input
                          name={id + p}
                          type="number"
                          min={1}
                          max={10080}
                          defaultValue={policy?.category_minutes[id]?.[p]}
                        />
                      </Field>
                    ))}
                  </div>
                </fieldset>
              ))}
            </details>
          )}
          <Field label="Warning minutes before deadline">
            <input
              name="warning"
              type="number"
              min={0}
              max={10080}
              required
              defaultValue={policy?.warning_minutes ?? 60}
            />
          </Field>
          <Field label="Escalation minutes after deadline">
            <input
              name="escalation"
              type="number"
              min={0}
              max={10080}
              required
              defaultValue={policy?.escalation_minutes ?? 60}
            />
          </Field>
          <Field label="Escalation recommendation">
            <select name="recommendation" defaultValue={policy?.recommendation}>
              <option value="notify_admin">Notify administrators</option>
              <option value="review_reassignment">Review reassignment</option>
            </select>
          </Field>
          <Button type="submit" disabled={busy}>
            Save new SLA version
          </Button>
          {status && <p role="status">{status}</p>}
        </form>
      )}
      <h3>Warning, overdue and escalation history</h3>
      {events.length ? (
        <ul>
          {events.map((entry) => (
            <li key={entry.id}>
              <ActionLink
                appearance="ghost"
                to={casePath(
                  "institution-admin",
                  institutionId,
                  entry.complaint_id,
                )}
              >
                {words(entry.kind)}
                {entry.recommendation
                  ? " · " + words(entry.recommendation)
                  : ""}{" "}
                · View complaint
              </ActionLink>
            </li>
          ))}
        </ul>
      ) : (
        <p>No SLA events recorded.</p>
      )}
    </Panel>
  );
}
