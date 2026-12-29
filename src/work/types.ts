export type GoalStatus = "planning" | "draft" | "running" | "paused" | "done" | "stopped";
export type TaskStatus = "waiting" | "ready" | "working" | "asking" | "done" | "failed" | "skipped";
export type QuestionKind = "question" | "approval" | "failure" | "limit";
export type ToolRule = "run" | "ask" | "off";

export interface Goal {
  id: string;
  workspace: string;
  title: string;
  brief: string;
  status: GoalStatus;
  auto_start: number;
  schedule_id: string | null;
  result: string | null;
  problem: string | null;
  tokens: number;
  token_limit: number;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

export interface Task {
  id: string;
  workspace: string;
  goal_id: string;
  position: number;
  title: string;
  brief: string;
  agent_id: string;
  needs: string;
  status: TaskStatus;
  result: string | null;
  problem: string | null;
  attempts: number;
  tokens: number;
  lease: string | null;
  lease_until: number | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

export interface Agent {
  id: string;
  workspace: string;
  name: string;
  instructions: string;
  runner: "hosted" | "outside";
  model_id: string | null;
  look: number;
  created_at: number;
}

export interface Model {
  id: string;
  workspace: string;
  name: string;
  api: "openai" | "anthropic";
  url: string;
  model: string;
  sealed_key: string | null;
  created_at: number;
}

export interface Connection {
  id: string;
  workspace: string;
  name: string;
  url: string;
  sealed_token: string | null;
  tools: string;
  rules: string;
  created_at: number;
}

export interface Question {
  id: string;
  workspace: string;
  goal_id: string;
  task_id: string | null;
  call_id: string | null;
  kind: QuestionKind;
  title: string;
  detail: string | null;
  options: string;
  answer: string | null;
  answered_by: string | null;
  created_at: number;
  answered_at: number | null;
}

export interface Schedule {
  id: string;
  workspace: string;
  name: string;
  brief: string;
  kind: "time" | "webhook";
  timing: string | null;
  next_at: number | null;
  last_at: number | null;
  active: number;
  created_at: number;
}

export interface Step {
  id: number;
  task_id: string;
  kind: "turn" | "started" | "outcome" | "note";
  call_id: string | null;
  body: string;
  tokens: number;
  created_at: number;
}

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export type Message = { role: "user"; text: string } | { role: "assistant"; text: string; calls: ToolCall[] } | { role: "tool"; callId: string; text: string };

export interface ToolSpec {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}
