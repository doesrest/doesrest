export type GoalStatus = "planning" | "draft" | "running" | "paused" | "done" | "stopped";
export type TaskStatus = "waiting" | "ready" | "working" | "asking" | "done" | "failed" | "skipped";

export interface Task {
  id: string;
  goal: string;
  title: string;
  brief: string;
  agent: string;
  needs: string[];
  status: TaskStatus;
  result: string | null;
  problem: string | null;
  tokens: number;
}

export interface Goal {
  id: string;
  title: string;
  brief: string;
  status: GoalStatus;
  result: string | null;
  problem: string | null;
  tokens: number;
  tokenLimit: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface GoalWithTasks extends Goal {
  tasks: Task[];
}

export interface Question {
  id: string;
  goal: string;
  task: string | null;
  kind: "question" | "approval" | "failure" | "limit";
  title: string;
  detail: string | null;
  options: string[];
  answer: string | null;
}

export interface Agent {
  id: string;
  name: string;
  instructions: string;
  runner: "hosted" | "outside";
  model: string | null;
}

export interface Work {
  task: string;
  title: string;
  brief: string;
  goal: { id: string; brief: string };
  results: { title: string; result: string | null }[];
  answers: { question: string; answer: string }[];
}

export class DoesRestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "DoesRestError";
  }
}

export interface Options {
  key: string;
  url?: string;
  fetch?: typeof fetch;
}

const FINISHED: GoalStatus[] = ["done", "stopped", "paused", "draft"];

export class DoesRest {
  private readonly key: string;
  private readonly url: string;
  private readonly fetch: typeof fetch;

  constructor({ key, url = "https://does.rest", fetch: customFetch = fetch }: Options) {
    this.key = key;
    this.url = url.replace(/\/+$/, "");
    this.fetch = customFetch;
  }

  private async request<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await this.fetch.call(globalThis, `${this.url}/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer = (await response.json().catch(() => null)) as any;
    if (!response.ok) throw new DoesRestError(response.status, answer?.error?.message ?? `The server answered with status ${response.status}.`, answer?.error?.field);
    return answer as T;
  }

  readonly goals = {
    start: (input: { brief: string; start?: boolean; tokenLimit?: number }) => this.request<GoalWithTasks>("POST", "/goals", { start: true, ...input }),
    get: (id: string) => this.request<GoalWithTasks>("GET", `/goals/${id}`),
    list: async ({ status, limit = 50 }: { status?: GoalStatus; limit?: number } = {}) =>
      (await this.request<{ goals: Goal[] }>("GET", `/goals?${new URLSearchParams({ limit: String(limit), ...(status && { status }) })}`)).goals,
    run: (id: string) => this.request<Goal>("POST", `/goals/${id}/run`),
    pause: (id: string) => this.request<Goal>("POST", `/goals/${id}/pause`),
    stop: (id: string) => this.request<Goal>("POST", `/goals/${id}/stop`),
    delete: (id: string) => this.request<{ deleted: true }>("DELETE", `/goals/${id}`),
    addTask: (id: string, task: { title: string; brief: string; agent: string; needs?: string[] }) => this.request<Task>("POST", `/goals/${id}/tasks`, task),
    wait: async (id: string, { every = 2000, timeout = 30 * 60_000 }: { every?: number; timeout?: number } = {}): Promise<GoalWithTasks> => {
      const deadline = Date.now() + timeout;
      for (;;) {
        const goal = await this.goals.get(id);
        if (FINISHED.includes(goal.status)) return goal;
        if (Date.now() + every > deadline) throw new DoesRestError(408, "The goal didn’t finish in time. It keeps running.");
        await new Promise((resolve) => setTimeout(resolve, every));
      }
    },
  };

  readonly questions = {
    list: async () => (await this.request<{ questions: Question[] }>("GET", "/questions")).questions,
    answer: (id: string, answer: string) => this.request<Question>("POST", `/questions/${id}/answer`, { answer }),
  };

  readonly agents = {
    list: async () => (await this.request<{ agents: Agent[] }>("GET", "/agents")).agents,
    add: (agent: { name: string; instructions: string; runner: Agent["runner"]; model?: string }) => this.request<Agent>("POST", "/agents", agent),
    remove: (id: string) => this.request<{ removed: true }>("DELETE", `/agents/${id}`),
  };

  readonly work = {
    claim: async (agent: string): Promise<Work | null> => {
      const work = await this.request<Work | { task: null }>("POST", "/work/claim", { agent });
      return work.task ? (work as Work) : null;
    },
    note: (task: string, note: string) => this.request<{ saved: true }>("POST", `/work/${task}/notes`, { note }),
    finish: (task: string, result: string) => this.request<{ finished: true }>("POST", `/work/${task}/finish`, { result }),
    fail: (task: string, reason: string) => this.request<{ returned: true }>("POST", `/work/${task}/fail`, { reason }),
    ask: (task: string, question: string, options?: string[]) => this.request<{ question: string }>("POST", `/work/${task}/ask`, { question, options }),
  };
}
