import type { Hono } from "hono";
import { getWithFetch, readPublic } from "./read";
import type { App, Services } from "./space";
import { Store, type Database } from "./store";

export interface WorkerEnv {
  DB: D1Database;
  WORK: Queue;
  APP_URL: string;
  APP_SECRET: string;
  ACCESS_KEY: string;
  ALLOW_PRIVATE_ADDRESSES?: string;
}

export interface WorkerApp {
  createApp(options: { accessKey: string }): Hono<App>;
  work(services: Services): Promise<void>;
}

const MIN_SECRET_LENGTH = 24;

export const toServices = (env: Omit<WorkerEnv, "ACCESS_KEY">): Services => ({
  store: new Store(env.DB as unknown as Database),
  secret: env.APP_SECRET,
  url: env.APP_URL.replace(/\/$/, ""),
  privateNetwork: env.ALLOW_PRIVATE_ADDRESSES === "yes",
  wake: async () => void (await env.WORK.send("work")),
  readPublic: (url, limit) => readPublic(getWithFetch, url, limit),
  spend: async () => {},
});

export function toWorker({ createApp, work }: WorkerApp): ExportedHandler<WorkerEnv> {
  let app: Hono<App> | undefined;
  return {
    fetch(request, env, context) {
      if (!(env.APP_SECRET?.length >= MIN_SECRET_LENGTH && env.ACCESS_KEY?.length >= MIN_SECRET_LENGTH)) {
        return new Response("Set APP_SECRET and ACCESS_KEY first. The README shows how.", { status: 503 });
      }
      app ??= createApp({ accessKey: env.ACCESS_KEY });
      return app.fetch(request, { services: toServices(env) }, context);
    },
    queue: (_batch, env) => work(toServices(env)),
    scheduled: (_event, env) => work(toServices(env)),
  };
}
