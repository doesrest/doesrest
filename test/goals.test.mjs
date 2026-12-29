import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { ON_WORKERS, startApp, startModel, until } from "./helpers.mjs";
import { addModel, finish, getGoal, isPlanning, lastMessage, plan, startTools } from "./stand-ins.mjs";

let app;
let model;

before(async () => {
  model = await startModel();
  app = await startApp();
  const added = await addModel(app, model);
  assert.equal(added.status, 303);
});

after(async () => {
  await app.close();
  await model.close();
});

const start = async (brief, extra = {}) => (await app.api("POST", "/goals", { brief, start: true, ...extra })).body.id;

const waitFor = (id, status) =>
  until(
    async () => {
      const goal = await getGoal(app, id);
      return goal.status === status && goal;
    },
    { label: `goal to be ${status}` },
  );

const openQuestion = (id) => until(async () => (await app.api("GET", "/questions")).body.questions.find(({ goal }) => goal === id), { label: "a question" });

test("a goal becomes a plan, runs side by side and passes results on", async () => {
  model.reply = (body) => {
    if (isPlanning(body)) {
      return plan("Compare two tools", [
        { title: "Read about A", brief: "Return facts about A", agent: "Scout", needs: [] },
        { title: "Read about B", brief: "Return facts about B", agent: "Scout", needs: [] },
        { title: "Write it up", brief: "Compare both", agent: "Writer", needs: [0, 1] },
      ]);
    }
    const prompt = body.messages[1].content;
    if (prompt.startsWith("Your task: Read about A")) return finish("A is fast");
    if (prompt.startsWith("Your task: Read about B")) return finish("B is cheap");
    assert.match(prompt, /A is fast/);
    assert.match(prompt, /B is cheap/);
    return finish("Choose A for speed and B for price.");
  };
  const goal = await waitFor(await start("Compare A and B"), "done");
  assert.equal(goal.title, "Compare two tools");
  assert.equal(goal.result, "Choose A for speed and B for price.");
  assert.deepEqual(goal.tasks.map(({ status }) => status), ["done", "done", "done"]);
  assert.equal(goal.tokens, 40);
  assert.equal(model.requests.at(-1).headers.authorization, "Bearer model-key");
});

test("a plan waits for review and can be edited before it runs", async () => {
  model.reply = (body) => (isPlanning(body) ? plan("Draft", [{ title: "Write", brief: "Write it", agent: "Writer", needs: [] }]) : finish(lastMessage(body).includes("in French") ? "Bonjour" : "Hello"));
  const { body } = await app.api("POST", "/goals", { brief: "Say hello" });
  const draft = await waitFor(body.id, "draft");
  await app.api("PATCH", `/tasks/${draft.tasks[0].id}`, { brief: "Write it in French" });
  await app.api("POST", `/goals/${body.id}/run`);
  assert.equal((await waitFor(body.id, "done")).result, "Bonjour");
});

test("a broken plan is corrected once, then reported", async () => {
  let tries = 0;
  model.reply = (body) => (isPlanning(body) ? (tries++ ? plan("Fixed", [{ title: "Do", brief: "Do it", agent: "Scout", needs: [] }]) : plan("Loop", [{ title: "Do", brief: "Do it", agent: "Scout", needs: [0] }])) : finish("ok"));
  assert.equal((await waitFor(await start("Try"), "done")).title, "Fixed");

  model.reply = () => ({ text: "no plan today" });
  const { body } = await app.api("POST", "/goals", { brief: "Try again" });
  const failed = await waitFor(body.id, "draft");
  assert.match(failed.problem, /JSON/);
  assert.equal((await app.api("POST", `/goals/${body.id}/run`)).status, 409);
});

test("an agent asks a person and continues with the answer", async () => {
  model.reply = (body) => {
    if (isPlanning(body)) return plan("Book", [{ title: "Pick a date", brief: "Pick one", agent: "Scout", needs: [] }]);
    const last = body.messages.at(-1);
    return last.role === "tool" ? finish(`Booked for ${last.content}`) : { calls: [{ name: "ask_person", input: { question: "Which day?", options: ["Monday", "Friday"] } }] };
  };
  const id = await start("Book a room");
  const question = await openQuestion(id);
  assert.deepEqual(question.options, ["Monday", "Friday"]);
  assert.equal((await getGoal(app, id)).tasks[0].status, "asking");
  assert.equal((await app.api("POST", `/questions/${question.id}/answer`, { answer: "Friday" })).status, 201);
  assert.equal((await waitFor(id, "done")).result, "Booked for Friday");
  assert.equal((await app.api("POST", `/questions/${question.id}/answer`, { answer: "Monday" })).status, 409);
});

test("tools ask for approval until a person allows them", async () => {
  const tools = await startTools({ send_note: ({ text }) => `Sent ${text}`, wipe: () => "gone" });
  const { body: connection } = await app.api("POST", "/connections", { name: "Notes", url: tools.url, token: "tool-token" });
  assert.deepEqual(connection.tools.map(({ rule }) => rule), ["ask", "ask"]);
  await app.api("PATCH", `/connections/${connection.id}/tools/wipe`, { rule: "off" });

  model.reply = (body) => {
    if (isPlanning(body)) return plan("Send", [{ title: "Send a note", brief: "Send it", agent: "Writer", needs: [] }]);
    const names = body.tools.map((tool) => tool.function.name);
    assert.ok(!names.some((name) => name.endsWith("__wipe")));
    const last = body.messages.at(-1);
    return last.role === "tool" ? finish(last.content) : { calls: [{ name: names.find((name) => name.endsWith("__send_note")), input: { text: "hi" } }] };
  };
  const declined = await start("Send a note");
  const first = await openQuestion(declined);
  assert.equal(first.kind, "approval");
  assert.match(first.detail, /"hi"/);
  assert.equal(tools.calls.length, 0);
  await app.api("POST", `/questions/${first.id}/answer`, { answer: "Decline" });
  assert.match((await waitFor(declined, "done")).result, /declined/);
  assert.equal(tools.calls.length, 0);

  const approved = await start("Send a note");
  await app.api("POST", `/questions/${(await openQuestion(approved)).id}/answer`, { answer: "Approve" });
  assert.equal((await waitFor(approved, "done")).result, "Sent hi");
  assert.deepEqual(tools.calls, [{ name: "send_note", input: { text: "hi" }, token: "Bearer tool-token", session: "session-1" }]);

  await app.api("PATCH", `/connections/${connection.id}/tools/send_note`, { rule: "run" });
  assert.equal((await waitFor(await start("Send a note"), "done")).result, "Sent hi");
  await app.api("DELETE", `/connections/${connection.id}`);
  await tools.close();
});

test("a rejected request becomes a question with a way forward", async () => {
  let broken = true;
  model.reply = (body) => {
    if (isPlanning(body)) return plan("Fragile", [{ title: "Try", brief: "Try it", agent: "Scout", needs: [] }, { title: "Continue", brief: "Continue", agent: "Writer", needs: [0] }]);
    return broken ? { status: 400, text: "too long" } : finish("worked");
  };
  const id = await start("Fragile work");
  const question = await openQuestion(id);
  assert.equal(question.kind, "failure");
  assert.match(question.detail, /too long/);
  broken = false;
  await app.api("POST", `/questions/${question.id}/answer`, { answer: "Try again" });
  assert.equal((await waitFor(id, "done")).result, "worked");

  const taskId = (await getGoal(app, id)).tasks[0].id;
  model.reply = () => finish("second time");
  await app.api("POST", `/tasks/${taskId}/retry`);
  const again = await waitFor(id, "done");
  assert.deepEqual(again.tasks.map(({ result }) => result), ["second time", "second time"]);
});

test("a goal pauses at its token limit and continues when a person allows it", async () => {
  model.reply = (body) => {
    if (isPlanning(body)) return { ...plan("Expensive", [{ title: "Think", brief: "Think", agent: "Scout", needs: [] }]), tokens: 2000 };
    return finish("done thinking");
  };
  const id = await start("Think hard", { tokenLimit: 1000 });
  const question = await openQuestion(id);
  assert.equal(question.kind, "limit");
  assert.equal((await getGoal(app, id)).status, "paused");
  await app.api("POST", `/questions/${question.id}/answer`, { answer: "Continue" });
  assert.equal((await waitFor(id, "done")).result, "done thinking");
});

test("an agent hands work over to another agent", async () => {
  model.reply = (body) => {
    if (isPlanning(body)) return plan("Relay", [{ title: "Start", brief: "Start", agent: "Scout", needs: [] }]);
    const prompt = body.messages[1].content;
    if (prompt.includes("Your task: Finish")) return finish(`${prompt.match(/found \w+/)[0]}, written up`);
    return body.messages.at(-1).role === "tool" ? finish("found gold") : { calls: [{ name: "hand_over", input: { title: "Finish", brief: "Write it up", agent: "writer" } }] };
  };
  const goal = await waitFor(await start("Relay race"), "done");
  assert.equal(goal.tasks.length, 2);
  assert.equal(goal.result, "found gold, written up");
});

test("agents can’t read private addresses", async () => {
  model.reply = (body) => {
    if (isPlanning(body)) return plan("Peek", [{ title: "Peek", brief: "Peek", agent: "Scout", needs: [] }]);
    const last = body.messages.at(-1);
    return last.role === "tool" ? finish(last.content) : { calls: [{ name: "read_page", input: { url: `${app.url}/health` } }] };
  };
  assert.match((await waitFor(await start("Peek inside"), "done")).result, /Only public web addresses/);
});

test("a tool that was cut off by a crash is never called twice", { skip: ON_WORKERS && "Needs direct access to the database file" }, async () => {
  let release;
  const hold = new Promise((resolve) => (release = resolve));
  const tools = await startTools({ charge: () => hold });
  const { body: connection } = await app.api("POST", "/connections", { name: "Shop", url: tools.url });
  await app.api("PATCH", `/connections/${connection.id}/tools/charge`, { rule: "run" });
  model.reply = (body) => {
    if (isPlanning(body)) return plan("Charge", [{ title: "Charge", brief: "Charge once", agent: "Scout", needs: [] }]);
    const last = body.messages.at(-1);
    return last.role === "tool" ? finish(last.content) : { calls: [{ name: body.tools.at(-1).function.name, input: {} }] };
  };
  const id = await start("Charge the card");
  await until(() => tools.calls.length === 1, { label: "the tool call" });
  await app.kill();
  release("charged");

  const database = new DatabaseSync(`${app.folder}/data.db`);
  database.exec("UPDATE tasks SET lease_until = 1 WHERE status = 'working'");
  database.close();

  const { key, folder } = app;
  app = await startApp({ data: folder });
  app.key = key;
  assert.match((await waitFor(id, "done")).result, /may or may not have happened/);
  assert.equal(tools.calls.length, 1);
  await tools.close();
});
