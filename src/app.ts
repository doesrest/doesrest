import { Hono } from "hono";
import { agents } from "./pages/agents";
import { connections } from "./pages/connections";
import { goals } from "./pages/goals";
import { inbox } from "./pages/inbox";
import { schedules, webhooks } from "./pages/schedules";
import { settings } from "./pages/settings";
import { createServer } from "./platform/app";
import { accessKeySignIn } from "./platform/session";
import type { App } from "./platform/space";
import { agentTools, apiActions } from "./work/actions";

export { work } from "./work/engine";

const pages = new Hono<App>();
pages.get("/", (c) => c.redirect("/goals"));
for (const part of [goals, inbox, agents, schedules, connections, settings]) pages.route("/", part);

export const createApp = ({ accessKey }: { accessKey: string }) =>
  createServer({ access: accessKeySignIn(accessKey), api: apiActions, tools: agentTools, open: webhooks, pages });
