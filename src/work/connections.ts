import { webAddress } from "../platform/address";
import { newId, seal, unseal } from "../platform/crypto";
import { Problem } from "../platform/fields";
import { callRemoteTool, listRemoteTools, type RemoteTool } from "../platform/mcp-client";
import type { Services, Space } from "../platform/space";
import type { Connection, ToolRule } from "./types";

export const toolsOf = (connection: Connection) => JSON.parse(connection.tools) as RemoteTool[];

export const ruleFor = (connection: Connection, tool: string): ToolRule => (JSON.parse(connection.rules) as Record<string, ToolRule>)[tool] ?? "ask";

export const showConnection = (connection: Connection) => ({
  id: connection.id,
  name: connection.name,
  url: connection.url,
  tools: toolsOf(connection).map(({ name, description }) => ({ name, description, rule: ruleFor(connection, name) })),
  createdAt: connection.created_at,
});

const endpointOf = async ({ secret }: Services, { url, sealed_token }: Connection) => ({ url, token: sealed_token ? await unseal(secret, sealed_token) : null });

export const listConnections = ({ store }: Services, workspace: string) => store.all<Connection>("SELECT * FROM connections WHERE workspace = ? ORDER BY created_at", workspace);

export async function getConnection({ store, workspace }: Space, id: string): Promise<Connection> {
  const connection = await store.first<Connection>("SELECT * FROM connections WHERE id = ? AND workspace = ?", id, workspace);
  if (!connection) throw new Problem(404, "This connection doesn’t exist.");
  return connection;
}

export async function addConnection(space: Space, { name, url, token }: { name: string; url: string; token?: string }): Promise<Connection> {
  const address = webAddress(url, space).href;
  const tools = await listRemoteTools({ url: address, token: token ?? null });
  const id = newId("conn");
  await space.store.run(
    "INSERT INTO connections (id, workspace, name, url, sealed_token, tools, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    id, space.workspace, name, address, token ? await seal(space.secret, token) : null, JSON.stringify(tools), Date.now(),
  );
  return getConnection(space, id);
}

export async function refreshConnection(space: Space, id: string): Promise<Connection> {
  const tools = await listRemoteTools(await endpointOf(space, await getConnection(space, id)));
  await space.store.run("UPDATE connections SET tools = ? WHERE id = ?", JSON.stringify(tools), id);
  return getConnection(space, id);
}

export async function setRule(space: Space, id: string, tool: string, rule: ToolRule): Promise<Connection> {
  const connection = await getConnection(space, id);
  if (!toolsOf(connection).some(({ name }) => name === tool)) throw new Problem(404, "This connection has no such tool.");
  await space.store.run("UPDATE connections SET rules = ? WHERE id = ?", JSON.stringify({ ...JSON.parse(connection.rules), [tool]: rule }), id);
  return getConnection(space, id);
}

export async function removeConnection(space: Space, id: string) {
  await getConnection(space, id);
  await space.store.run("DELETE FROM connections WHERE id = ?", id);
}

export const callConnection = async (services: Services, connection: Connection, tool: string, input: Record<string, unknown>) =>
  callRemoteTool(await endpointOf(services, connection), tool, input);
