import { listen } from "./helpers.mjs";

export async function startTools(tools) {
  const calls = [];
  const server = await listen(async ({ request, body }) => {
    if (body.id === undefined) return { status: 202 };
    const reply = (result) => ({ body: { jsonrpc: "2.0", id: body.id, result }, headers: { "Mcp-Session-Id": "session-1" } });
    if (body.method === "initialize") return reply({ protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "tools", version: "1" } });
    if (body.method === "tools/list") return reply({ tools: Object.keys(tools).map((name) => ({ name, description: `Runs ${name}`, inputSchema: { type: "object" } })) });
    calls.push({ name: body.params.name, input: body.params.arguments, token: request.headers.authorization, session: request.headers["mcp-session-id"] });
    return reply({ content: [{ type: "text", text: await tools[body.params.name](body.params.arguments) }] });
  });
  return Object.assign({ calls }, server);
}

export const addModel = (app, model) => app.post("/connections/models", { name: "Fake", api: "openai", url: model.url, model: "fake-1", key: "model-key" });

export const getGoal = async (app, id) => (await app.api("GET", `/goals/${id}`)).body;

export const plan = (title, tasks) => ({ text: JSON.stringify({ title, tasks }) });

export const finish = (result) => ({ calls: [{ name: "finish", input: { result } }] });

export const isPlanning = (body) => body.messages[0].content.startsWith("You plan work");

export const lastMessage = (body) => body.messages.at(-1).content;
