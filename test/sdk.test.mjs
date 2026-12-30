import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { importSource, startApp, startModel } from "./helpers.mjs";
import { addModel, finish, isPlanning, plan } from "./stand-ins.mjs";

const { DoesRest, DoesRestError } = await importSource("sdk/typescript/src/index.ts");

let app;
let model;

before(async () => {
  model = await startModel();
  model.reply = (body) => (isPlanning(body) ? plan("Greet", [{ title: "Greet", brief: "Say hello", agent: "Scout", needs: [] }]) : finish("Hello"));
  app = await startApp();
  await addModel(app, model);
  await app.get("/agents");
});

after(async () => {
  await app.close();
  await model.close();
});

test("the TypeScript SDK starts a goal and waits for it", async () => {
  const rest = new DoesRest({ key: app.key, url: `${app.url}/` });
  const { id } = await rest.goals.start({ brief: "Say hello" });
  const goal = await rest.goals.wait(id, { every: 50 });
  assert.equal(goal.result, "Hello");
  assert.equal((await rest.goals.list({ status: "done" }))[0].id, id);
  await assert.rejects(rest.goals.start({ brief: "" }), (error) => error instanceof DoesRestError && error.status === 400 && error.field === "brief");
});

test("the TypeScript SDK lets an agent work on tasks", async () => {
  const rest = new DoesRest({ key: app.key, url: app.url });
  const agent = await rest.agents.add({ name: "Coder", instructions: "Code", runner: "outside" });
  const { id } = await rest.goals.start({ brief: "Say hello", start: false });
  await rest.goals.wait(id, { every: 50 });
  await rest.goals.addTask(id, { title: "Code", brief: "Code it", agent: agent.id });
  await rest.goals.run(id);
  const work = await rest.work.claim("Coder");
  assert.equal(work.brief, "Code it");
  assert.equal(await rest.work.claim("Coder"), null);
  await rest.work.note(work.task, "Halfway");
  await rest.work.finish(work.task, "Coded");
  assert.match((await rest.goals.wait(id, { every: 50 })).result, /Coded/);
});

test("the Python SDK starts a goal and explains mistakes", async () => {
  const script = `
from doesrest_doesrest import DoesRest, DoesRestError
rest = DoesRest("${app.key}", url="${app.url}")
goal = rest.goals.start("Say hello")
print(rest.goals.wait(goal["id"], every=0.05)["result"])
print(len(rest.goals.list(status="done")) > 0)
print(rest.work.claim("Coder"))
try:
    rest.goals.get("goal_missing")
except DoesRestError as error:
    print(error.status, error)
`;
  const { stdout } = await promisify(execFile)("python3", ["-c", script], { env: { ...process.env, PYTHONPATH: "sdk/python", PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(stdout, "Hello\nTrue\nNone\n404 This goal doesn’t exist.\n");
});
