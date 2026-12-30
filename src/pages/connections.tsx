import { Hono } from "hono";
import { choice, optional, Problem, text } from "../platform/fields";
import { goTo, readForm, show } from "../platform/page";
import type { App, Ctx } from "../platform/space";
import { Card, Choice, Head, Icon, IconButton, type Option } from "../platform/ui";
import { addConnection, getConnection, listConnections, refreshConnection, removeConnection, ruleFor, setRule, toolsOf } from "../work/connections";
import { addModel, findModels, listModels, PROVIDERS, removeModel } from "../work/models";
import type { ToolRule } from "../work/types";

export const connections = new Hono<App>();

const MODEL = {
  provider: optional(text("Provider", { max: 40 })),
  name: optional(text("Name", { max: 80 })),
  api: optional(choice("Format", ["openai", "anthropic"])),
  url: optional(text("Address")),
  model: optional(text("Model", { max: 200 })),
  key: optional(text("Key", { max: 4000 })),
};

async function readModel(c: Ctx) {
  const { provider: id, api, url, ...rest } = await readForm(c, MODEL);
  const provider = PROVIDERS.find((candidate) => candidate.id === id);
  if (!provider && !url) throw new Problem(400, "Address is missing.", "url");
  return { ...rest, api: provider?.api ?? api ?? "openai", url: provider?.url ?? url! };
}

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
                <span>{name}{name !== model && <span class="muted small">{model}</span>}</span>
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

connections.get("/connections/models/new", async (c) => {
  const space = c.get("space");
  const providers = PROVIDERS.filter(({ url }) => space.privateNetwork || url.startsWith("https:"));
  const saved = new Set((await listModels(space)).filter(({ sealed_key }) => sealed_key).map(({ url }) => url));
  return show(
    c,
    "Add a model",
    <div class="narrow">
      <Head title="Add a model" back={{ label: "Connections", href: "/connections" }} />
      <form method="post" action="/connections/models" class="card stack" data-model-form="/connections/models/available">
        <fieldset data-toggles="provider">
          <legend>Provider</legend>
          <div class="chips">
            {providers.map(({ id, name, url, keys }, index) => (
              <label class="chip"><input type="radio" name="provider" value={id} checked={!index} data-keys={keys} data-saved={saved.has(url) ? "" : undefined} data-open={url.startsWith("http:") ? "" : undefined} />{name}</label>
            ))}
            <label class="chip"><input type="radio" name="provider" value="other" data-open="" />Other</label>
          </div>
        </fieldset>
        <div class="fields" data-when="other" hidden>
          <label>Address<input name="url" type="url" placeholder="https://example.com/v1" /></label>
          <label>
            Speaks
            <select name="api">
              <option value="openai">OpenAI’s format</option>
              <option value="anthropic">Anthropic’s format</option>
            </select>
          </label>
        </div>
        <label>Key<input name="key" type="password" autocomplete="off" spellcheck={false} /><small data-key-hint>Stored encrypted.</small></label>
        <div class="combobox">
          <label for="model">Model</label>
          <input id="model" name="model" required maxlength={200} autocomplete="off" autocapitalize="none" spellcheck={false} />
          <ul id="models" role="listbox" aria-label="Models" hidden />
          <small data-model-hint role="status" />
        </div>
        <input type="hidden" name="name" />
        <button class="button">Add model</button>
      </form>
    </div>,
  );
});

connections.post("/connections/models/available", async (c) => c.json({ models: await findModels(c.get("space"), await readModel(c)) }));

connections.post("/connections/models", async (c) => {
  const { model: id, ...input } = await readModel(c);
  if (!id) throw new Problem(400, "Choose a model.", "model");
  const model = await addModel(c.get("space"), { ...input, model: id });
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
