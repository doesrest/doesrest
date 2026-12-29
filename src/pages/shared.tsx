import type { Child } from "hono/jsx";
import { setCookie } from "hono/cookie";
import { parseFields, type Fields, type Input } from "../platform/fields";
import type { Ctx } from "../platform/space";
import { Badge, Page, type Tone } from "../platform/ui";
import { countOpen } from "../work/inbox";
import type { GoalStatus, TaskStatus } from "../work/types";

export const show = async (c: Ctx, title: string, content: Child) =>
  c.html(
    <Page title={title} path={c.req.path} waiting={await countOpen(c.get("space"))}>
      {content}
    </Page>,
  );

export const readForm = async <F extends Fields>(c: Ctx, fields: F): Promise<Input<F>> => parseFields(fields, await c.req.parseBody({ all: true }));

export function goTo(c: Ctx, path: string, notice?: string) {
  if (notice) setCookie(c, "notice", notice, { path: "/", maxAge: 20, sameSite: "Lax" });
  return c.redirect(path, 303);
}

const GOAL_STATUS: Record<GoalStatus, [Tone, string]> = {
  planning: ["active", "Planning"],
  draft: ["waiting", "Ready to review"],
  running: ["active", "Running"],
  paused: ["waiting", "Paused"],
  done: ["good", "Done"],
  stopped: ["calm", "Stopped"],
};

const TASK_STATUS: Record<TaskStatus, [Tone, string]> = {
  waiting: ["calm", "Waiting"],
  ready: ["calm", "Up next"],
  working: ["active", "Working"],
  asking: ["waiting", "Asking you"],
  done: ["good", "Done"],
  failed: ["bad", "Stuck"],
  skipped: ["calm", "Skipped"],
};

export const taskTone = (status: TaskStatus) => TASK_STATUS[status][0];

export const GoalBadge = ({ status, needsYou = false }: { status: GoalStatus; needsYou?: boolean }) => {
  const [tone, label] = needsYou ? (["waiting", "Needs you"] as const) : GOAL_STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
};

export const TaskBadge = ({ status }: { status: TaskStatus }) => <Badge tone={TASK_STATUS[status][0]}>{TASK_STATUS[status][1]}</Badge>;
