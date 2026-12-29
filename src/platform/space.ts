import type { Context } from "hono";
import type { Scope } from "./keys";
import type { Store } from "./store";

export interface Services {
  store: Store;
  secret: string;
  url: string;
  privateNetwork: boolean;
  wake(): Promise<void>;
  readPublic(url: string, limit: number): Promise<{ type: string; body: string }>;
  spend(workspace: string, metric: string, amount: number): Promise<void>;
}

export interface Space extends Services {
  workspace: string;
  actor: string;
}

export type App = { Variables: { services: Services; space: Space; scope: Scope } };
export type Ctx = Context<App>;
