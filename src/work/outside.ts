import { newId } from "../platform/crypto";
import { Problem } from "../platform/fields";
import type { Space } from "../platform/space";
import { listAgents } from "./agents";
import { advance, getGoal, getTask, listTasks, needsOf, taskQuestions } from "./goals";
import { ask } from "./inbox";
import type { Task } from "./types";

const LEASE = 30 * 60_000;

async function describeWork(space: Space, task: Task) {
  const [goal, tasks, questions] = await Promise.all([getGoal(space, task.goal_id), listTasks(space.store, task.goal_id), taskQuestions(space.store, task.id)]);
  const needs = new Set(needsOf(task));
  return {
    task: task.id,
    title: task.title,
    brief: task.brief,
    goal: { id: goal.id, brief: goal.brief },
    results: tasks.filter(({ id }) => needs.has(id)).map(({ title, result }) => ({ title, result })),
    answers: questions.filter(({ answer }) => answer !== null).map(({ title, answer }) => ({ question: title, answer })),
  };
}

export async function claimWork(space: Space, name: string) {
  const agent = (await listAgents(space)).find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
  if (!agent) throw new Problem(404, "There is no agent with this name.", "agent");
  if (agent.runner !== "outside") throw new Problem(409, "This agent runs on its own. Only agents that work elsewhere can claim tasks.", "agent");

  const now = Date.now();
  const task = await space.store.first<Task>(
    `UPDATE tasks SET status = 'working', lease = ?, lease_until = ? WHERE id = (
      SELECT tasks.id FROM tasks JOIN goals ON goals.id = tasks.goal_id
      WHERE tasks.agent_id = ? AND tasks.status = 'ready' AND goals.status = 'running' ORDER BY tasks.created_at, tasks.position LIMIT 1
    ) AND status = 'ready' RETURNING *`,
    newId("lease"), now + LEASE, agent.id,
  );
  if (!task) return { task: null };
  if (!task.started_at) {
    try {
      await space.spend(space.workspace, "tasks", 1);
    } catch (error) {
      await space.store.run("UPDATE tasks SET status = 'ready', lease = NULL, lease_until = NULL WHERE id = ?", task.id);
      throw error;
    }
    await space.store.run("UPDATE tasks SET started_at = ? WHERE id = ?", now, task.id);
  }
  return describeWork(space, task);
}

async function getOwnWork(space: Space, id: string): Promise<Task> {
  const task = await getTask(space, id);
  const agent = await space.store.first<{ runner: string }>("SELECT runner FROM agents WHERE id = ?", task.agent_id);
  if (agent?.runner !== "outside" || task.status !== "working") throw new Problem(409, "Claim this task first.");
  return task;
}

export async function noteProgress(space: Space, id: string, note: string) {
  await getOwnWork(space, id);
  const now = Date.now();
  await space.store.batch([
    space.store.query("INSERT INTO steps (task_id, kind, body, created_at) VALUES (?, 'note', ?, ?)", id, note, now),
    space.store.query("UPDATE tasks SET lease_until = ? WHERE id = ? AND status = 'working'", now + LEASE, id),
  ]);
}

export async function finishWork(space: Space, id: string, result: string) {
  const task = await getOwnWork(space, id);
  const finished = await space.store.run(
    "UPDATE tasks SET status = 'done', result = ?, problem = NULL, lease = NULL, lease_until = NULL, finished_at = ? WHERE id = ? AND status = 'working'",
    result, Date.now(), id,
  );
  if (!finished) throw new Problem(409, "Claim this task first.");
  await advance(space.store, task.goal_id);
  await space.wake();
}

export async function failWork(space: Space, id: string, reason: string) {
  const task = await getOwnWork(space, id);
  await space.store.run("UPDATE tasks SET status = 'failed', problem = ?, lease = NULL, lease_until = NULL WHERE id = ? AND status = 'working'", reason, id);
  await ask(space.store, { workspace: space.workspace, goal: task.goal_id, task: id, kind: "failure", title: `“${task.title}” couldn’t be finished`, detail: reason });
}

export async function askFromOutside(space: Space, id: string, question: string, options: string[]) {
  const task = await getOwnWork(space, id);
  const asked = await ask(space.store, { workspace: space.workspace, goal: task.goal_id, task: id, kind: "question", title: question, options });
  await space.store.run("UPDATE tasks SET status = 'asking', lease = NULL, lease_until = NULL WHERE id = ? AND status = 'working'", id);
  return asked;
}
