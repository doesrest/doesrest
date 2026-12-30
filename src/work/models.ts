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
  const answer = await post(`${model.url}/chat/completions`, headersFor("openai", key), {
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
  const answer = await post(`${model.url}/messages`, headersFor("anthropic", key), {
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

interface Provider {
  id: string;
  name: string;
  api: Model["api"];
  url: string;
  keys?: string;
  keyCheck?: string;
}

export const PROVIDERS: Provider[] = [
  { id: "openai", name: "OpenAI", api: "openai", url: "https://api.openai.com/v1", keys: "https://platform.openai.com/api-keys" },
  { id: "anthropic", name: "Anthropic", api: "anthropic", url: "https://api.anthropic.com/v1", keys: "https://console.anthropic.com/settings/keys" },
  { id: "openrouter", name: "OpenRouter", api: "openai", url: "https://openrouter.ai/api/v1", keys: "https://openrouter.ai/settings/keys", keyCheck: "/key" },
  { id: "mistral", name: "Mistral", api: "openai", url: "https://api.mistral.ai/v1", keys: "https://console.mistral.ai/api-keys" },
  { id: "ollama", name: "Ollama", api: "openai", url: "http://localhost:11434/v1" },
];

const LIST_TIMEOUT = 20_000;
const CANT_WORK = /embed|whisper|tts|dall-e|image|moderation|audio|realtime|transcribe|speech|sora|veo|babbage|davinci|rerank|\bocr\b/i;

interface Listed {
  id: string;
  name?: string;
  display_name?: string;
  created?: number;
  supported_parameters?: string[];
  capabilities?: { completion_chat?: boolean; function_calling?: boolean };
}

const canWork = ({ id, supported_parameters: parameters, capabilities }: Listed) =>
  !CANT_WORK.test(id) && (!parameters || parameters.includes("tools")) && capabilities?.completion_chat !== false && capabilities?.function_calling !== false;

const headersFor = (api: Model["api"], key: string | null): Record<string, string> =>
  api === "openai" ? (key ? { Authorization: `Bearer ${key}` } : {}) : { "anthropic-version": "2023-06-01", ...(key && { "x-api-key": key }) };

const cleanAddress = (space: Space, url: string) => webAddress(url, space).href.replace(/\/+$/, "");

async function sealedKeyFor(space: Space, url: string, key?: string): Promise<string | null> {
  if (key) return seal(space.secret, key);
  const saved = await space.store.first<{ sealed_key: string }>("SELECT sealed_key FROM models WHERE workspace = ? AND url = ? AND sealed_key IS NOT NULL ORDER BY created_at DESC LIMIT 1", space.workspace, url);
  return saved?.sealed_key ?? null;
}

export async function findModels(space: Space, input: { api: Model["api"]; url: string; key?: string }): Promise<{ id: string; name: string }[]> {
  const url = cleanAddress(space, input.url);
  const sealed = await sealedKeyFor(space, url, input.key);
  const headers = headersFor(input.api, sealed && (await unseal(space.secret, sealed)));
  const read = async (path: string) => {
    const response = await fetch(url + path, { redirect: "manual", signal: AbortSignal.timeout(LIST_TIMEOUT), headers }).catch(() => {
      throw new Problem(502, "This provider doesn’t answer. Try again in a moment.");
    });
    if (response.status === 401 || response.status === 403) throw new Problem(400, sealed ? "The provider refused this key." : "This provider needs a key.", "key");
    if (response.status === 429 || response.status >= 500) throw new Problem(502, "This provider is busy. Try again in a moment.");
    return response.ok ? ((await response.json().catch(() => null)) as { data?: Listed[] } | null) : null;
  };

  const check = PROVIDERS.find((provider) => provider.url === url)?.keyCheck;
  if (check) await read(check);
  const answer = await read(input.api === "anthropic" ? "/models?limit=1000" : "/models");
  const listed = Array.isArray(answer?.data) ? answer.data.filter((model) => typeof model?.id === "string") : [];
  return listed
    .filter(canWork)
    .sort((one, other) => (other.created ?? 0) - (one.created ?? 0))
    .map(({ id, name, display_name }) => ({ id, name: display_name ?? name ?? id }));
}

export const listModels = ({ store, workspace }: Space) => store.all<Model>("SELECT * FROM models WHERE workspace = ? ORDER BY created_at", workspace);

export async function pickModel(services: Services, workspace: string, id: string | null): Promise<Model> {
  const model =
    (id && (await services.store.first<Model>("SELECT * FROM models WHERE id = ? AND workspace = ?", id, workspace))) ||
    (await services.store.first<Model>("SELECT * FROM models WHERE workspace = ? ORDER BY created_at LIMIT 1", workspace));
  if (!model) throw new Problem(409, "Add a model under Connections first, so agents have something to think with.");
  return model;
}

export async function addModel(space: Space, input: { name?: string; api: Model["api"]; url: string; model: string; key?: string }) {
  const url = cleanAddress(space, input.url);
  const model: Model = {
    id: newId("model"),
    workspace: space.workspace,
    name: input.name ?? input.model.split("/").at(-1)!,
    api: input.api,
    url,
    model: input.model,
    sealed_key: await sealedKeyFor(space, url, input.key),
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
