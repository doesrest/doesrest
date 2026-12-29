import { Hono } from "hono";
import { choice, flag, number, optional, Problem, text } from "../platform/fields";
import { goTo, readForm, show } from "../platform/page";
import type { App } from "../platform/space";
import { Badge, Button, Card, Choice, Empty, Head, Icon, IconButton, Snippet, Time, type Option } from "../platform/ui";
import { addSchedule, DAY_NAMES, describeTiming, listSchedules, receiveWebhook, removeSchedule, runScheduleNow, toggleSchedule, type Timing } from "../work/schedules";
import type { Schedule } from "../work/types";

export const schedules = new Hono<App>();
export const webhooks = new Hono<App>();

const MAX_PAYLOAD = 64_000;

const STARTS: Option[] = [
  { value: "hour", label: "Hourly", icon: "timer" },
  { value: "day", label: "Daily", icon: "sun" },
  { value: "weekday", label: "Weekdays", icon: "briefcase" },
  { value: "week", label: "Weekly", icon: "calendar-days" },
  { value: "webhook", label: "Web request", icon: "webhook" },
];

const ScheduleCard = ({ schedule }: { schedule: Schedule }) => {
  const path = `/schedules/${schedule.id}`;
  return (
    <Card
      title={schedule.name}
      lead={schedule.timing ? describeTiming(JSON.parse(schedule.timing) as Timing) : "Starts when something arrives at its web address"}
      icon={schedule.timing ? "clock" : "webhook"}
      tone={schedule.active ? "good" : "calm"}
      action={<Badge tone={schedule.active ? "good" : "calm"}>{schedule.active ? "On" : "Off"}</Badge>}
    >
      <p class="brief">{schedule.brief}</p>
      <p class="facts-line muted small">
        {schedule.active && schedule.next_at ? <span class="fact" title="Next run"><Icon name="alarm-clock" size={16} /><Time at={schedule.next_at} /></span> : null}
        {schedule.last_at ? <span class="fact" title="Last run"><Icon name="history" size={16} /><Time at={schedule.last_at} /></span> : null}
      </p>
      <div class="buttons">
        <Button action={`${path}/run`} label="Run now" icon="play" kind="quiet small" />
        <Button action={`${path}/switch`} label={schedule.active ? "Turn off" : "Turn on"} icon="power" kind="quiet small" values={{ active: String(!schedule.active) }} />
        <IconButton action={`${path}/remove`} label="Remove" icon="trash-2" tone="bad" confirm={`Remove “${schedule.name}”? Goals it already started stay.`} />
      </div>
    </Card>
  );
};

schedules.get("/schedules", async (c) => {
  const all = await listSchedules(c.get("space"));
  return show(
    c,
    "Schedules",
    <div class="narrow">
      <Head title="Schedules">
        <a class="button" href="/schedules/new"><Icon name="plus" size={16} />Add a schedule</a>
      </Head>
      {all.length ? all.map((schedule) => <ScheduleCard schedule={schedule} />) : <Empty title="Nothing on repeat yet" />}
    </div>,
  );
});

schedules.get("/schedules/new", (c) =>
  show(
    c,
    "Add a schedule",
    <div class="narrow">
      <Head title="Add a schedule" back={{ label: "Schedules", href: "/schedules" }} />
      <form method="post" action="/schedules" class="card stack">
        <label>
          Name
          <input name="name" required maxlength={80} placeholder="Monday report" />
        </label>
        <label>
          What should get done each time
          <textarea name="brief" rows={5} required maxlength={12_000} />
        </label>
        <Choice name="every" label="Starts" options={STARTS} selected="day" toggles />
        <div class="fields" data-when="day weekday week hour">
          <label data-when="week">
            Day
            <select name="day">{DAY_NAMES.map((name, index) => <option value={String(index)} selected={index === 1}>{name}</option>)}</select>
          </label>
          <label>
            Time
            <input name="at" type="time" value="09:00" />
          </label>
        </div>
        <input type="hidden" name="zone" value="UTC" data-zone />
        <button class="button">Add schedule</button>
      </form>
    </div>,
  ),
);

schedules.post("/schedules", async (c) => {
  const { name, brief, every, at, day, zone } = await readForm(c, {
    name: text("Name", { max: 80 }),
    brief: text("Goal", { max: 12_000 }),
    every: choice("Starts", ["hour", "day", "weekday", "week", "webhook"]),
    at: optional(text("Time", { format: /^([01]\d|2[0-3]):[0-5]\d$/ })),
    day: optional(number("Day", { max: 6 })),
    zone: text("Time zone", { max: 60 }),
  });
  const timing = every === "webhook" ? undefined : { every, at: at ?? "09:00", day: day ?? 1, zone };
  const { webhook } = await addSchedule(c.get("space"), { name, brief, timing });
  if (!webhook) return goTo(c, "/schedules", "Schedule added");
  return show(
    c,
    name,
    <div class="narrow">
      <Head title="Your web address" lead="Anything sent here starts the goal. Copy it now, because it’s shown only once." back={{ label: "Schedules", href: "/schedules" }} />
      <Snippet title="Web address" value={webhook} />
      <Snippet title="Try it" value={`curl -X POST ${webhook} -d "Hello"`} />
    </div>,
  );
});

schedules.post("/schedules/:id/run", async (c) => goTo(c, `/goals/${await runScheduleNow(c.get("space"), c.req.param("id"))}`));

schedules.post("/schedules/:id/switch", async (c) => {
  const { active } = await readForm(c, { active: flag("On or off") });
  await toggleSchedule(c.get("space"), c.req.param("id"), active);
  return goTo(c, "/schedules", active ? "Turned on" : "Turned off");
});

schedules.post("/schedules/:id/remove", async (c) => {
  await removeSchedule(c.get("space"), c.req.param("id"));
  return goTo(c, "/schedules", "Schedule removed");
});

webhooks.post("/hooks/:token", async (c) => {
  const payload = await c.req.text();
  if (payload.length > MAX_PAYLOAD) throw new Problem(413, "Send 64 KB at most.");
  return c.json({ goal: await receiveWebhook(c.get("services"), c.req.param("token"), payload) }, 202);
});
