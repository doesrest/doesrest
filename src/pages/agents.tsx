import { Hono } from "hono";
import { choice, optional, text } from "../platform/fields";
import type { App } from "../platform/space";
import { Badge, Button, Head, Icon, Orb, Snippet } from "../platform/ui";
import { addAgent, editAgent, ensureAgents, getAgent, removeAgent } from "../work/agents";
import { listModels } from "../work/models";
import type { Agent, Model } from "../work/types";
import { goTo, readForm, show } from "./shared";

export const agents = new Hono<App>();

const FIELDS = {
  name: text("Name", { max: 40 }),
  instructions: text("Instructions", { max: 12_000 }),
  runner: choice("Where it works", ["hosted", "outside"]),
  model: optional(text("Model")),
};

interface Load {
  agent_id: string;
  done: number;
  open: number;
}

agents.get("/agents", async (c) => {
  const space = c.get("space");
  const team = await ensureAgents(space);
  const loads = await space.store.all<Load>(
    "SELECT agent_id, sum(status = 'done') AS done, sum(status IN ('ready', 'working', 'asking')) AS open FROM tasks WHERE workspace = ? GROUP BY agent_id",
    space.workspace,
  );
  return show(
    c,
    "Agents",
    <>
      <Head title="Agents" lead="Each one has a job. The planner picks who does what.">
        <a class="button" href="/agents/new"><Icon name="plus" size={16} />Add an agent</a>
      </Head>
      <ul class="tiles">
        {team.map((agent) => {
          const load = loads.find(({ agent_id }) => agent_id === agent.id);
          return (
            <li>
              <a href={`/agents/${agent.id}`}>
                <Orb look={agent.look} size={64} />
                <h2>{agent.name}</h2>
                <p class="muted">{agent.instructions}</p>
                <span class="tile-foot">
                  {agent.runner === "outside" && <Badge tone="calm">Works elsewhere</Badge>}
                  {load?.open ? <Badge tone="active">{load.open} in progress</Badge> : null}
                  <span class="muted small">{load?.done ?? 0} done</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </>,
  );
});

const AgentForm = ({ action, agent, models }: { action: string; agent?: Agent; models: Model[] }) => (
  <form method="post" action={action} class="card stack">
    <label>
      Name
      <input name="name" required maxlength={40} value={agent?.name} placeholder="Editor" />
    </label>
    <label>
      Instructions
      <textarea name="instructions" rows={7} required maxlength={12_000} placeholder="What it does, how it works, and what it hands back">{agent?.instructions}</textarea>
    </label>
    <fieldset>
      <legend>Where it works</legend>
      <label class="switch">
        <input type="radio" name="runner" value="hosted" checked={agent?.runner !== "outside"} />
        <span>Here, on its own</span>
      </label>
      <label class="switch">
        <input type="radio" name="runner" value="outside" checked={agent?.runner === "outside"} />
        <span>Elsewhere, such as a coding agent on your computer</span>
      </label>
    </fieldset>
    {models.length > 1 && (
      <label>
        Model
        <select name="model">
          <option value="">Your first model</option>
          {models.map(({ id, name }) => <option value={id} selected={id === agent?.model_id}>{name}</option>)}
        </select>
      </label>
    )}
    <button class="button">{agent ? "Save" : "Add agent"}</button>
  </form>
);

agents.get("/agents/new", async (c) =>
  show(
    c,
    "Add an agent",
    <div class="narrow">
      <Head title="Add an agent" back={{ label: "Agents", href: "/agents" }} />
      <AgentForm action="/agents" models={await listModels(c.get("space"))} />
    </div>,
  ),
);

agents.post("/agents", async (c) => {
  const agent = await addAgent(c.get("space"), await readForm(c, FIELDS));
  return goTo(c, agent.runner === "outside" ? `/agents/${agent.id}` : "/agents", `${agent.name} joined the team`);
});

agents.get("/agents/:id", async (c) => {
  const space = c.get("space");
  const [agent, models] = await Promise.all([getAgent(space, c.req.param("id")), listModels(space)]);
  return show(
    c,
    agent.name,
    <div class="narrow">
      <Head title={<span class="with-orb"><Orb look={agent.look} size={44} />{agent.name}</span>} back={{ label: "Agents", href: "/agents" }}>
        <Button action={`/agents/${agent.id}/remove`} label="Remove" icon="trash-2" kind="quiet" confirm={`Remove ${agent.name} from the team? Finished work stays.`} />
      </Head>
      {agent.runner === "outside" && (
        <Snippet
          title="Tell your agent this, after you connect it under Settings"
          value={`Call claim_task with the agent name "${agent.name}". Do the task it returns, then call finish_task with the complete result. Repeat until there are no tasks left.`}
        />
      )}
      <AgentForm action={`/agents/${agent.id}`} agent={agent} models={models} />
    </div>,
  );
});

agents.post("/agents/:id", async (c) => {
  await editAgent(c.get("space"), c.req.param("id"), await readForm(c, FIELDS));
  return goTo(c, "/agents", "Saved");
});

agents.post("/agents/:id/remove", async (c) => {
  await removeAgent(c.get("space"), c.req.param("id"));
  return goTo(c, "/agents", "Agent removed");
});
