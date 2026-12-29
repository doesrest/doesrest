import type { Child } from "hono/jsx";
import { setCookie } from "hono/cookie";
import { parseFields, type Fields, type Input } from "../platform/fields";
import type { Ctx } from "../platform/space";
import type { IconName } from "../platform/icons";
import { Badge, Dot, Page, type Tone } from "../platform/ui";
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

interface Look {
  tone: Tone;
  label: string;
  icon: IconName;
}

const GOAL_STATUS: Record<GoalStatus, Look> = {
  planning: { tone: "active", label: "Planning", icon: "loader-circle" },
  draft: { tone: "waiting", label: "Ready to review", icon: "eye" },
  running: { tone: "active", label: "Running", icon: "loader-circle" },
  paused: { tone: "waiting", label: "Paused", icon: "pause" },
  done: { tone: "good", label: "Done", icon: "check" },
  stopped: { tone: "calm", label: "Stopped", icon: "circle-stop" },
};

const NEEDS_YOU: Look = { tone: "waiting", label: "Needs you", icon: "hand" };

const TASK_STATUS: Record<TaskStatus, Look> = {
  waiting: { tone: "calm", label: "Waiting", icon: "clock" },
  ready: { tone: "calm", label: "Up next", icon: "circle-dashed" },
  working: { tone: "active", label: "Working", icon: "loader-circle" },
  asking: { tone: "waiting", label: "Asks you", icon: "hand" },
  done: { tone: "good", label: "Done", icon: "check" },
  failed: { tone: "bad", label: "Stuck", icon: "triangle-alert" },
  skipped: { tone: "calm", label: "Skipped", icon: "skip-forward" },
};

export const taskTone = (status: TaskStatus) => TASK_STATUS[status].tone;

const StatusBadge = ({ tone, label, icon }: Look) => <Badge tone={tone} icon={icon}>{label}</Badge>;

export const GoalBadge = ({ status }: { status: GoalStatus }) => <StatusBadge {...GOAL_STATUS[status]} />;

export const GoalDot = ({ status, needsYou }: { status: GoalStatus; needsYou: boolean }) => <Dot {...(needsYou ? NEEDS_YOU : GOAL_STATUS[status])} />;

export const TaskBadge = ({ status }: { status: TaskStatus }) => <StatusBadge {...TASK_STATUS[status]} />;

export const TaskDot = ({ status }: { status: TaskStatus }) => <Dot {...TASK_STATUS[status]} />;
