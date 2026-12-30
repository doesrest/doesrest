import { Hono } from "hono";
import { agents } from "./pages/agents";
import { connections } from "./pages/connections";
import { goals } from "./pages/goals";
import { inbox } from "./pages/inbox";
import { schedules, webhooks } from "./pages/schedules";
import { createServer } from "./platform/app";
import type { Access } from "./platform/session";
import type { App } from "./platform/space";
import { agentTools, apiActions } from "./work/actions";
import { countOpen } from "./work/inbox";

export { work } from "./work/engine";

const start = new Hono<App>().get("/", (c) => c.redirect("/goals"));

export const createApp = (access: Access, more: Hono<App>[] = []) =>
  createServer({ access, api: apiActions, tools: agentTools, open: webhooks, pages: [start, goals, inbox, agents, schedules, connections, ...more], waiting: countOpen });
