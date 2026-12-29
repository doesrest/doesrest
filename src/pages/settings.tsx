import { Hono } from "hono";
import { choice, text } from "../platform/fields";
import { addKey, listKeys, removeKey } from "../platform/keys";
import type { App } from "../platform/space";
import { Badge, Button, Card, Head, Snippet, Time } from "../platform/ui";
import { goTo, readForm, show } from "./shared";

export const settings = new Hono<App>();

settings.get("/settings", async (c) => {
  const space = c.get("space");
  const keys = await listKeys(space);
  return show(
    c,
    "Settings",
    <div class="narrow">
      <Head title="Settings" />
      <Card title="Keys" lead="For the API, the SDKs and agents that work elsewhere.">
        {keys.length > 0 && (
          <ul class="log">
            {keys.map((key) => (
              <li class="between">
                <span>
                  {key.name} <Badge tone="calm">{key.scope === "agent" ? "Agent" : "Full"}</Badge>
                  <span class="muted small">Ends in {key.hint}. {key.used_at ? <>Last used <Time at={key.used_at} /></> : "Not used yet"}</span>
                </span>
                <Button action={`/settings/keys/${key.id}/remove`} label="Remove" kind="quiet small" confirm={`Remove “${key.name}”? Anything that uses it stops working.`} />
              </li>
            ))}
          </ul>
        )}
        <form method="post" action="/settings/keys" class="stack">
          <div class="fields">
            <label>Name<input name="name" required maxlength={60} placeholder="Laptop" /></label>
            <label>
              For
              <select name="scope">
                <option value="agent">An agent</option>
                <option value="full">Your own code</option>
              </select>
              <small>An agent’s key can’t answer questions or approve tools.</small>
            </label>
          </div>
          <button class="button">Create key</button>
        </form>
      </Card>
      <Snippet title="MCP address" value={`${space.url}/mcp`} />
      <Snippet title="API" value={`curl ${space.url}/v1/goals \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"brief": "Summarize this week’s changes", "start": true}'`} />
      <p class="muted small">The full API description is at <a href="/openapi.json">/openapi.json</a>.</p>
    </div>,
  );
});

settings.post("/settings/keys", async (c) => {
  const space = c.get("space");
  const { name, scope } = await readForm(c, { name: text("Name", { max: 60 }), scope: choice("For", ["agent", "full"]) });
  const value = await addKey(space, name, scope);
  return show(
    c,
    "Your new key",
    <div class="narrow">
      <Head title="Your new key" lead="Copy it now, because it’s shown only once." back={{ label: "Settings", href: "/settings" }} />
      <Snippet title={name} value={value} />
      <Snippet title="Any MCP client" value={JSON.stringify({ mcpServers: { "does-rest": { type: "http", url: `${space.url}/mcp`, headers: { Authorization: `Bearer ${value}` } } } }, null, 2)} />
    </div>,
  );
});

settings.post("/settings/keys/:id/remove", async (c) => {
  await removeKey(c.get("space"), c.req.param("id"));
  return goTo(c, "/settings", "Key removed");
});
