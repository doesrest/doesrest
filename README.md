<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-white.svg">
    <img src="docs/wordmark.svg" alt="DoesRest" height="44">
  </picture>
</p>

You start it. It does the rest.

DoesRest is an open-source cloud for teams of AI agents. Describe a goal, and it becomes a plan. Agents take the tasks, pass results to each other and ask you only when it matters.

![A goal with its plan and an approval waiting](docs/goal.png)

## What you get

- **Plans you can edit.** A goal turns into tasks, each with an agent and a brief. Review it first, or let it run.
- **Agents side by side.** Tasks that don’t depend on each other run at the same time.
- **One inbox.** Questions, approvals and problems end up in one place, each with a way forward.
- **Your own agents too.** Claude Code, Codex, Cursor or any MCP client can join the team and claim tasks.
- **Any model.** Anything that speaks OpenAI’s or Anthropic’s format works, including Ollama on your computer.
- **Tools with rules.** Connect any MCP server. Every tool asks first until you allow it.
- **Schedules and webhooks.** Start the same goal every Monday, or whenever something arrives.
- **Work that survives restarts.** Every step is saved. A tool that was cut off is never called twice by itself.

## Run it with Docker

```sh
git clone https://github.com/doesrest/doesrest.git
cd doesrest
docker compose up -d
docker compose logs
```

The log shows your access key. Open http://localhost:3000 and sign in with it.

Everything lives in one volume. To put it on a domain, set `APP_URL` to the address people use and place a proxy with HTTPS in front.

## Run it without Docker

You need Node 22.19 or newer.

```sh
npm ci
npm run build
npm start
```

## Run it on Cloudflare

It also runs on Workers, with D1 for data and a queue for work.

```sh
npm ci
npx wrangler d1 create does-rest
npx wrangler queues create does-rest-work
```

Put the database id and your address into `wrangler.jsonc`, then set two secrets of at least 24 characters and deploy:

```sh
npx wrangler secret put APP_SECRET
npx wrangler secret put ACCESS_KEY
npm run worker:deploy
```

You sign in with `ACCESS_KEY`.

## Settings

| Name | What it does | Without it |
|---|---|---|
| `APP_URL` | The address people use | `http://localhost:3000` |
| `ACCESS_KEY` | Signs you in | Created on the first start |
| `APP_SECRET` | Protects sessions and stored keys | Created on the first start |
| `DATA_DIR` | Where the database lives | `./data` |
| `NOTIFY_URL` | A web address that hears about new questions, such as a Slack or Discord webhook | No notifications |
| `PORT` | The port to listen on | `3000` |

Keep `APP_SECRET` safe. Without it, stored model keys and tokens can’t be read again.

## Use it from code

Create a key under Settings, then:

```ts
import { DoesRest } from "@doesrest/doesrest";

const rest = new DoesRest({ key: process.env.DOES_REST_KEY!, url: "http://localhost:3000" });
const { id } = await rest.goals.start({ brief: "Compare three invoicing tools for a freelancer" });
console.log((await rest.goals.wait(id)).result);
```

There is an SDK for [TypeScript](sdk/typescript) and for [Python](sdk/python), an API described at `/openapi.json`, and an MCP server at `/mcp`. [How it works](docs/how-it-works.md) explains the parts.

## Hosted version

[DoesRest](https://does.rest) runs this for you and adds what teams need.

## License

The server is licensed under the [GNU Affero General Public License 3.0](LICENSE). You can use it for anything, including your business. If you change it and let others use it over a network, share your changes under the same license. If that doesn’t work for you, write to developers@mossmont.com about a commercial license.

The SDKs are under the MIT license, so you can use them in any project.
