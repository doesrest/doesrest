import { Hono } from "hono";
import { choice, optional, text } from "../platform/fields";
import { goTo, readForm, show } from "../platform/page";
import type { App } from "../platform/space";
import { Card, Choice, Head, Icon, IconButton, type Option } from "../platform/ui";
import { addConnection, getConnection, listConnections, refreshConnection, removeConnection, ruleFor, setRule, toolsOf } from "../work/connections";
import { addModel, listModels, removeModel } from "../work/models";
import type { ToolRule } from "../work/types";

export const connections = new Hono<App>();

const PROVIDERS = [
  { name: "OpenAI", api: "openai", url: "https://api.openai.com/v1" },
  { name: "Anthropic", api: "anthropic", url: "https://api.anthropic.com/v1" },
  { name: "OpenRouter", api: "openai", url: "https://openrouter.ai/api/v1" },
  { name: "Mistral", api: "openai", url: "https://api.mistral.ai/v1" },
  { name: "Ollama", api: "openai", url: "http://localhost:11434/v1" },
];

const RULES: (Option & { value: ToolRule })[] = [
  { value: "run", label: "Allow", icon: "check", tone: "good" },
  { value: "ask", label: "Ask me first", icon: "hand", tone: "waiting" },
  { value: "off", label: "Never", icon: "ban", tone: "bad" },
];

const Legend = () => (
  <span class="legend">
    {RULES.map(({ label, icon, tone }) => <span class={`fact ${tone}`}><Icon name={icon} size={14} />{label}</span>)}
  </span>
);

connections.get("/connections", async (c) => {
  const space = c.get("space");
  const [models, servers] = await Promise.all([listModels(space), listConnections(space, space.workspace)]);
  return show(
    c,
    "Connections",
    <div class="narrow">
      <Head title="Connections" />
      <Card title="Models" icon="brain" action={<a class="button quiet small" href="/connections/models/new"><Icon name="plus" size={16} />Add</a>}>
        {models.length > 0 && (
          <ul class="log">
            {models.map(({ id, name, model }) => (
              <li class="between">
                <span>{name}<span class="muted small">{model}</span></span>
                <IconButton action={`/connections/models/${id}/remove`} label="Remove" icon="trash-2" tone="bad" confirm={`Remove ${name}? Agents that use it switch to your first model.`} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Tools" icon="wrench" action={<a class="button quiet small" href="/connections/new"><Icon name="plus" size={16} />Add</a>}>
        {servers.length > 0 && (
          <ul class="log">
            {servers.map((server) => (
              <li><a class="between" href={`/connections/${server.id}`}><span>{server.name}<span class="muted small">{toolsOf(server).length} tools</span></span><Icon name="chevron-right" /></a></li>
            ))}
          </ul>
        )}
      </Card>
    </div>,
  );
});

connections.get("/connections/models/new", (c) =>
  show(
    c,
    "Add a model",
    <div class="narrow">
      <Head title="Add a model" lead="We send one short message to check that it works." back={{ label: "Connections", href: "/connections" }} />
      <form method="post" action="/connections/models" class="card stack">
        <fieldset>
          <legend>Fill in for</legend>
          <div class="chips">
            {PROVIDERS.map(({ name, api, url }) => <button type="button" data-fill={JSON.stringify({ name, api, url })}>{name}</button>)}
          </div>
        </fieldset>
        <div class="fields">
          <label>Name<input name="name" required maxlength={40} placeholder="OpenAI" /></label>
          <label>
            Speaks
            <select name="api">
              <option value="openai">OpenAI’s format</option>
              <option value="anthropic">Anthropic’s format</option>
            </select>
          </label>
        </div>
        <label>Address<input name="url" type="url" required placeholder="https://api.openai.com/v1" /></label>
        <label>Model<input name="model" required maxlength={120} autocomplete="off" spellcheck={false} /></label>
        <label>Key<input name="key" type="password" autocomplete="off" /><small>Stored encrypted. Leave it empty for a model on your own computer.</small></label>
        <button class="button">Add model</button>
      </form>
    </div>,
  ),
);

connections.post("/connections/models", async (c) => {
  const model = await addModel(
    c.get("space"),
    await readForm(c, {
      name: text("Name", { max: 40 }),
      api: choice("Format", ["openai", "anthropic"]),
      url: text("Address"),
      model: text("Model", { max: 120 }),
      key: optional(text("Key", { max: 4000 })),
    }),
  );
  return goTo(c, "/goals", `${model.name} works. Start your first goal.`);
});

connections.post("/connections/models/:id/remove", async (c) => {
  await removeModel(c.get("space"), c.req.param("id"));
  return goTo(c, "/connections", "Model removed");
});

connections.get("/connections/new", (c) =>
  show(
    c,
    "Add tools",
    <div class="narrow">
      <Head title="Add tools" lead="Enter the address of an MCP server, such as your issue tracker or your database." back={{ label: "Connections", href: "/connections" }} />
      <form method="post" action="/connections" class="card stack">
        <label>Name<input name="name" required maxlength={40} placeholder="Issue tracker" /></label>
        <label>Address<input name="url" type="url" required placeholder="https://example.com/mcp" /></label>
        <label>Token<input name="token" type="password" autocomplete="off" /><small>Stored encrypted. Leave it empty if the server doesn’t need one.</small></label>
        <button class="button">Connect</button>
      </form>
    </div>,
  ),
);

connections.post("/connections", async (c) => {
  const connection = await addConnection(c.get("space"), await readForm(c, { name: text("Name", { max: 40 }), url: text("Address"), token: optional(text("Token", { max: 4000 })) }));
  return goTo(c, `/connections/${connection.id}`, `Found ${toolsOf(connection).length} tools`);
});

connections.get("/connections/:id", async (c) => {
  const connection = await getConnection(c.get("space"), c.req.param("id"));
  const path = `/connections/${connection.id}`;
  return show(
    c,
    connection.name,
    <div class="narrow">
      <Head title={connection.name} lead={connection.url} back={{ label: "Connections", href: "/connections" }}>
        <IconButton action={`${path}/refresh`} label="Refresh" icon="refresh-cw" />
        <IconButton action={`${path}/remove`} label="Remove" icon="trash-2" tone="bad" confirm={`Disconnect ${connection.name}? Its token is deleted.`} />
      </Head>
      <Card title="Tools" icon="wrench" action={<Legend />}>
        <ul class="log">
          {toolsOf(connection).map((tool) => {
            const current = ruleFor(connection, tool.name);
            return (
              <li class="between tool">
                <span>{tool.name}<span class="muted small">{tool.description}</span></span>
                <form method="post" action={`${path}/rules`} data-autosave>
                  <input type="hidden" name="tool" value={tool.name} />
                  <Choice name="rule" label={`Rule for ${tool.name}`} options={RULES} selected={current} compact />
                  <noscript><button class="button small">Save</button></noscript>
                </form>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>,
  );
});

connections.post("/connections/:id/rules", async (c) => {
  const { tool, rule } = await readForm(c, { tool: text("Tool"), rule: choice("Rule", ["run", "ask", "off"]) });
  await setRule(c.get("space"), c.req.param("id"), tool, rule);
  return goTo(c, `/connections/${c.req.param("id")}`, "Saved");
});

connections.post("/connections/:id/refresh", async (c) => {
  await refreshConnection(c.get("space"), c.req.param("id"));
  return goTo(c, `/connections/${c.req.param("id")}`, "Tools are up to date");
});

connections.post("/connections/:id/remove", async (c) => {
  await removeConnection(c.get("space"), c.req.param("id"));
  return goTo(c, "/connections", "Disconnected");
});
