import { Problem } from "./fields";

export interface RemoteTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface Endpoint {
  url: string;
  token: string | null;
}

const TIMEOUT = 60_000;
const VERSION = "2025-11-25";

function lastEvent(stream: string, id: number): any {
  for (const event of stream.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data) continue;
    const message = JSON.parse(data);
    if (message.id === id) return message;
  }
  return null;
}

class Session {
  private id: string | null = null;
  private next = 1;

  constructor(private readonly endpoint: Endpoint) {}

  private post(message: Record<string, unknown>): Promise<Response> {
    return fetch(this.endpoint.url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": VERSION,
        ...(this.endpoint.token && { Authorization: `Bearer ${this.endpoint.token}` }),
        ...(this.id && { "Mcp-Session-Id": this.id }),
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    });
  }

  async request(method: string, params: Record<string, unknown>): Promise<any> {
    const id = this.next++;
    const response = await this.post({ id, method, params }).catch(() => null);
    if (!response) throw new Problem(502, "The connection didn’t answer.");
    if (response.status === 401 || response.status === 403) throw new Problem(502, "The connection refused the token.");
    if (!response.ok) throw new Problem(502, `The connection answered with status ${response.status}.`);

    this.id = response.headers.get("mcp-session-id") ?? this.id;
    const body = await response.text();
    try {
      const message = response.headers.get("content-type")?.includes("text/event-stream") ? lastEvent(body, id) : JSON.parse(body);
      if (message?.error) throw new Problem(502, String(message.error.message).slice(0, 500));
      if (message?.result) return message.result;
    } catch (error) {
      if (error instanceof Problem) throw error;
    }
    throw new Problem(502, "The connection sent an answer we can’t read. Check that the address is an MCP server.");
  }

  async open(): Promise<this> {
    await this.request("initialize", { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: "does.rest", version: "1.0.0" } });
    await this.post({ method: "notifications/initialized" }).catch(() => null);
    return this;
  }
}

export async function listRemoteTools(endpoint: Endpoint): Promise<RemoteTool[]> {
  const session = await new Session(endpoint).open();
  const tools: RemoteTool[] = [];
  let cursor: string | undefined;
  do {
    const page = await session.request("tools/list", cursor ? { cursor } : {});
    for (const { name, description = "", inputSchema } of page.tools ?? []) {
      tools.push({ name, description: String(description).slice(0, 1000), inputSchema });
    }
    cursor = page.nextCursor;
  } while (cursor && tools.length < 200);
  return tools.slice(0, 200);
}

export async function callRemoteTool(endpoint: Endpoint, name: string, input: Record<string, unknown>): Promise<string> {
  const session = await new Session(endpoint).open();
  const { content = [], isError } = await session.request("tools/call", { name, arguments: input });
  const text = content
    .filter((part: { type: string }) => part.type === "text")
    .map((part: { text: string }) => part.text)
    .join("\n");
  return isError ? `The tool reported an error: ${text}` : text || "Done. The tool returned no text.";
}
