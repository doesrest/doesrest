import { newId } from "../platform/crypto";
import { Problem } from "../platform/fields";
import type { Space } from "../platform/space";
import type { Agent } from "./types";

export const LOOKS = 8;

export const STARTERS = [
  { name: "Scout", instructions: "You research. Find facts, open the sources, and return short findings with a link for each one. Say what you couldn’t confirm." },
  { name: "Writer", instructions: "You write. Turn findings into clear text for the reader the task names. Short sentences, plain words, no filler." },
  { name: "Checker", instructions: "You check. Compare the work with the task and its sources. List what’s wrong or missing, then return a corrected version." },
];

interface AgentInput {
  name: string;
  instructions: string;
  runner: Agent["runner"];
  model?: string;
}

export const showAgent = ({ id, name, instructions, runner, model_id, created_at }: Agent) => ({ id, name, instructions, runner, model: model_id, createdAt: created_at });

export const listAgents = ({ store, workspace }: Space) =>
  store.all<Agent>("SELECT * FROM agents WHERE workspace = ? AND removed_at IS NULL ORDER BY created_at, look", workspace);

export const listTeam = ({ store, workspace }: Space) => store.all<Agent>("SELECT * FROM agents WHERE workspace = ?", workspace);

export async function getAgent({ store, workspace }: Space, id: string): Promise<Agent> {
  const agent = await store.first<Agent>("SELECT * FROM agents WHERE id = ? AND workspace = ? AND removed_at IS NULL", id, workspace);
  if (!agent) throw new Problem(404, "This agent doesn’t exist.");
  return agent;
}

async function checkInput({ store, workspace }: Space, { name, model }: AgentInput, id = "") {
  const twin = await store.first("SELECT id FROM agents WHERE workspace = ? AND lower(name) = lower(?) AND removed_at IS NULL AND id <> ?", workspace, name, id);
  if (twin) throw new Problem(409, "Another agent already has this name.", "name");
  if (model && !(await store.first("SELECT id FROM models WHERE id = ? AND workspace = ?", model, workspace))) throw new Problem(400, "This model doesn’t exist.", "model");
}

export async function addAgent(space: Space, input: AgentInput): Promise<Agent> {
  await checkInput(space, input);
  const { total } = (await space.store.first<{ total: number }>("SELECT count(*) AS total FROM agents WHERE workspace = ?", space.workspace))!;
  const id = newId("agent");
  await space.store.run(
    "INSERT INTO agents (id, workspace, name, instructions, runner, model_id, look, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id, space.workspace, input.name, input.instructions, input.runner, input.model ?? null, total % LOOKS, Date.now(),
  );
  return getAgent(space, id);
}

export async function editAgent(space: Space, id: string, input: Partial<AgentInput>): Promise<Agent> {
  const agent = await getAgent(space, id);
  const next = { name: agent.name, instructions: agent.instructions, runner: agent.runner, model: agent.model_id ?? undefined, ...input };
  await checkInput(space, next, id);
  await space.store.run("UPDATE agents SET name = ?, instructions = ?, runner = ?, model_id = ? WHERE id = ?", next.name, next.instructions, next.runner, next.model ?? null, id);
  return getAgent(space, id);
}

export async function removeAgent(space: Space, id: string) {
  await getAgent(space, id);
  const busy = await space.store.first(
    "SELECT tasks.id FROM tasks JOIN goals ON goals.id = tasks.goal_id WHERE tasks.agent_id = ? AND goals.status IN ('draft', 'running', 'paused') AND tasks.status NOT IN ('done', 'skipped') LIMIT 1",
    id,
  );
  if (busy) throw new Problem(409, "This agent still has open tasks. Give them to another agent or stop the goal first.");
  await space.store.run("UPDATE agents SET removed_at = ? WHERE id = ?", Date.now(), id);
}

export async function ensureAgents(space: Space): Promise<Agent[]> {
  const agents = await listAgents(space);
  if (agents.length) return agents;
  for (const starter of STARTERS) await addAgent(space, { ...starter, runner: "hosted" });
  return listAgents(space);
}
