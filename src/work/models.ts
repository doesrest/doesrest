import { webAddress } from "../platform/address";
import { newId, seal, unseal } from "../platform/crypto";
import { Problem } from "../platform/fields";
import type { Services, Space } from "../platform/space";
import type { Message, Model, ToolCall, ToolSpec } from "./types";

export interface Reply {
  text: string;
  calls: ToolCall[];
  tokens: number;
}

interface Request {
  system: string;
  messages: Message[];
  tools: ToolSpec[];
}

export class TemporaryProblem extends Problem {
  constructor(message: string) {
    super(502, message);
  }
}

const TIMEOUT = 180_000;
const MAX_OUTPUT = 8_000;

const parseInput = (value: string): Record<string, unknown> => {
  try {
    const input = JSON.parse(value || "{}");
    return typeof input === "object" && input !== null ? input : {};
  } catch {
    return {};
  }
};

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  const response = await fetch(url, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new TemporaryProblem("The model didn’t answer.");
  });
  const answer = (await response.json().catch(() => null)) as any;
  if (response.ok && answer) return answer;

  const reason = typeof answer?.error?.message === "string" ? answer.error.message.slice(0, 300) : `status ${response.status}`;
  if (response.status === 401 || response.status === 403) throw new Problem(502, "The model refused the key. Check it under Connections.");
  if (response.status === 429 || response.status >= 500) throw new TemporaryProblem(`The model is busy: ${reason}`);
  throw new Problem(502, `The model refused the request: ${reason}`);
}

async function askOpenAi(model: Model, key: string | null, { system, messages, tools }: Request): Promise<Reply> {
  const answer = await post(`${model.url}/chat/completions`, key ? { Authorization: `Bearer ${key}` } : {}, {
    model: model.model,
    messages: [
      { role: "system", content: system },
      ...messages.map((message) => {
        if (message.role === "user") return { role: "user", content: message.text };
        if (message.role === "tool") return { role: "tool", tool_call_id: message.callId, content: message.text };
        const calls = message.calls.map(({ id, name, input }) => ({ id, type: "function", function: { name, arguments: JSON.stringify(input) } }));
        return { role: "assistant", content: message.text || null, ...(calls.length && { tool_calls: calls }) };
      }),
    ],
    ...(tools.length && { tools: tools.map(({ name, description, schema }) => ({ type: "function", function: { name, description, parameters: schema } })) }),
  });
  const reply = answer.choices?.[0]?.message;
  if (!reply) throw new TemporaryProblem("The model sent an empty answer.");
  return {
    text: reply.content ?? "",
    calls: (reply.tool_calls ?? []).map((call: any) => ({ id: call.id, name: call.function.name, input: parseInput(call.function.arguments) })),
    tokens: answer.usage?.total_tokens ?? 0,
  };
}

function toAnthropicMessages(messages: Message[]) {
  const turns: { role: "user" | "assistant"; content: Record<string, unknown>[] }[] = [];
  const add = (role: "user" | "assistant", ...content: Record<string, unknown>[]) => {
    const last = turns.at(-1);
    if (last?.role === role) last.content.push(...content);
    else turns.push({ role, content });
  };
  for (const message of messages) {
    if (message.role === "user") add("user", { type: "text", text: message.text });
    if (message.role === "tool") add("user", { type: "tool_result", tool_use_id: message.callId, content: message.text });
    if (message.role === "assistant") {
      const text = message.text ? [{ type: "text", text: message.text }] : [];
      add("assistant", ...text, ...message.calls.map((call) => ({ type: "tool_use", ...call })));
    }
  }
  return turns;
}

async function askAnthropic(model: Model, key: string | null, { system, messages, tools }: Request): Promise<Reply> {
  const headers = { "anthropic-version": "2023-06-01", ...(key && { "x-api-key": key }) };
  const answer = await post(`${model.url}/messages`, headers, {
    model: model.model,
    max_tokens: MAX_OUTPUT,
    system,
    messages: toAnthropicMessages(messages),
    ...(tools.length && { tools: tools.map(({ name, description, schema }) => ({ name, description, input_schema: schema })) }),
  });
  const parts: any[] = answer.content ?? [];
  return {
    text: parts.filter((part) => part.type === "text").map((part) => part.text).join("\n"),
    calls: parts.filter((part) => part.type === "tool_use").map(({ id, name, input }) => ({ id, name, input })),
    tokens: (answer.usage?.input_tokens ?? 0) + (answer.usage?.output_tokens ?? 0),
  };
}

export async function askModel(services: Services, model: Model, request: Request): Promise<Reply> {
  const key = model.sealed_key ? await unseal(services.secret, model.sealed_key) : null;
  return model.api === "openai" ? askOpenAi(model, key, request) : askAnthropic(model, key, request);
}

export const listModels = ({ store, workspace }: Space) => store.all<Model>("SELECT * FROM models WHERE workspace = ? ORDER BY created_at", workspace);

export async function pickModel(services: Services, workspace: string, id: string | null): Promise<Model> {
  const model =
    (id && (await services.store.first<Model>("SELECT * FROM models WHERE id = ? AND workspace = ?", id, workspace))) ||
    (await services.store.first<Model>("SELECT * FROM models WHERE workspace = ? ORDER BY created_at LIMIT 1", workspace));
  if (!model) throw new Problem(409, "Add a model under Connections first, so agents have something to think with.");
  return model;
}

export async function addModel(space: Space, input: { name: string; api: Model["api"]; url: string; model: string; key?: string }) {
  const url = webAddress(input.url, space).href.replace(/\/+$/, "");
  const model: Model = {
    id: newId("model"),
    workspace: space.workspace,
    name: input.name,
    api: input.api,
    url,
    model: input.model,
    sealed_key: input.key ? await seal(space.secret, input.key) : null,
    created_at: Date.now(),
  };
  await askModel(space, model, { system: "Answer with one word.", messages: [{ role: "user", text: "Say ready." }], tools: [] });
  await space.store.run(
    "INSERT INTO models (id, workspace, name, api, url, model, sealed_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    model.id, model.workspace, model.name, model.api, model.url, model.model, model.sealed_key, model.created_at,
  );
  return showModel(model);
}

export async function removeModel(space: Space, id: string) {
  const removed = await space.store.run("DELETE FROM models WHERE id = ? AND workspace = ?", id, space.workspace);
  if (!removed) throw new Problem(404, "This model doesn’t exist.");
}

export const showModel = ({ id, name, api, url, model, created_at }: Model) => ({ id, name, api, url, model, createdAt: created_at });
