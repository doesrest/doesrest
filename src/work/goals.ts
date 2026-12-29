import { newId } from "../platform/crypto";
import { Problem } from "../platform/fields";
import type { Services, Space } from "../platform/space";
import type { Store } from "../platform/store";
import { getAgent } from "./agents";
import type { Goal, GoalStatus, Question, Task } from "./types";

export const DEFAULT_TOKEN_LIMIT = 500_000;
export const MAX_TASKS = 50;

export interface PlannedTask {
  title: string;
  brief: string;
  agent: string;
  needs: number[];
}

export const needsOf = (task: Task) => JSON.parse(task.needs) as string[];

export const showGoal = (goal: Goal) => ({
  id: goal.id,
  title: goal.title,
  brief: goal.brief,
  status: goal.status,
  result: goal.result,
  problem: goal.problem,
  tokens: goal.tokens,
  tokenLimit: goal.token_limit,
  createdAt: goal.created_at,
  startedAt: goal.started_at,
  finishedAt: goal.finished_at,
});

export const showTask = (task: Task) => ({
  id: task.id,
  goal: task.goal_id,
  title: task.title,
  brief: task.brief,
  agent: task.agent_id,
  needs: needsOf(task),
  status: task.status,
  result: task.result,
  problem: task.problem,
  tokens: task.tokens,
});

export const shorten = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);

export async function getGoal({ store, workspace }: Space, id: string): Promise<Goal> {
  const goal = await store.first<Goal>("SELECT * FROM goals WHERE id = ? AND workspace = ?", id, workspace);
  if (!goal) throw new Problem(404, "This goal doesn’t exist.");
  return goal;
}

export async function getTask({ store, workspace }: Space, id: string): Promise<Task> {
  const task = await store.first<Task>("SELECT * FROM tasks WHERE id = ? AND workspace = ?", id, workspace);
  if (!task) throw new Problem(404, "This task doesn’t exist.");
  return task;
}

export const listTasks = (store: Store, goalId: string) => store.all<Task>("SELECT * FROM tasks WHERE goal_id = ? ORDER BY position", goalId);

export const listGoals = ({ store, workspace }: Space, { status, limit = 50, before }: { status?: GoalStatus; limit?: number; before?: number } = {}) =>
  store.all<Goal>(
    "SELECT * FROM goals WHERE workspace = ? AND (? IS NULL OR status = ?) AND created_at < ? ORDER BY created_at DESC LIMIT ?",
    workspace, status ?? null, status ?? null, before ?? Number.MAX_SAFE_INTEGER, limit,
  );

export async function listRecentTasks({ store, workspace }: Space, goals: Goal[]): Promise<Task[]> {
  const oldest = goals.at(-1);
  if (!oldest) return [];
  return store.all<Task>(
    "SELECT tasks.* FROM tasks JOIN goals ON goals.id = tasks.goal_id WHERE goals.workspace = ? AND goals.created_at >= ? ORDER BY goals.created_at DESC, tasks.position",
    workspace, oldest.created_at,
  );
}

interface GoalInput {
  brief: string;
  start?: boolean;
  tokenLimit?: number;
  schedule?: string;
}

export async function addGoal(services: Services, workspace: string, { brief, start = false, tokenLimit = DEFAULT_TOKEN_LIMIT, schedule }: GoalInput): Promise<string> {
  const id = newId("goal");
  await services.store.run(
    "INSERT INTO goals (id, workspace, title, brief, status, auto_start, schedule_id, token_limit, created_at) VALUES (?, ?, ?, ?, 'planning', ?, ?, ?, ?)",
    id, workspace, shorten(brief.split("\n")[0]!, 80), brief, Number(start), schedule ?? null, tokenLimit, Date.now(),
  );
  await services.wake();
  return id;
}

export async function savePlan(store: Store, goal: Goal, title: string, plan: PlannedTask[]) {
  const ids = plan.map(() => newId("task"));
  const now = Date.now();
  await store.batch([
    store.query("DELETE FROM tasks WHERE goal_id = ?", goal.id),
    ...plan.map((task, position) =>
      store.query(
        "INSERT INTO tasks (id, workspace, goal_id, position, title, brief, agent_id, needs, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)",
        ids[position]!, goal.workspace, goal.id, position, task.title, task.brief, task.agent, JSON.stringify(task.needs.map((index) => ids[index]!)), now,
      ),
    ),
    store.query("UPDATE goals SET title = ?, status = 'draft', problem = NULL, lease_until = NULL WHERE id = ? AND status = 'planning'", title, goal.id),
  ]);
}

export async function advance({ store, tell }: Services, goalId: string) {
  const goal = await store.first<Goal>("SELECT * FROM goals WHERE id = ?", goalId);
  if (goal?.status !== "running") return;

  const tasks = await listTasks(store, goalId);
  const settled = new Set(tasks.filter(({ status }) => status === "done" || status === "skipped").map(({ id }) => id));
  const unlocked = tasks.filter((task) => task.status === "waiting" && needsOf(task).every((id) => settled.has(id)));
  await store.batch(unlocked.map(({ id }) => store.query("UPDATE tasks SET status = 'ready' WHERE id = ? AND status = 'waiting'", id)));

  if (settled.size < tasks.length) return;
  const needed = new Set(tasks.flatMap(needsOf));
  const result = tasks
    .filter((task) => !needed.has(task.id) && task.result)
    .map((task) => task.result)
    .join("\n\n");
  const finished = await store.run("UPDATE goals SET status = 'done', result = ?, finished_at = ? WHERE id = ? AND status = 'running'", result, Date.now(), goalId);
  if (finished) await tell(goal.workspace, { type: "goal.done", title: `Done: ${goal.title}`, detail: shorten(result, 400), path: `/goals/${goalId}`, subject: goalId });
}

export async function startGoal(space: Space, id: string): Promise<Goal> {
  const goal = await getGoal(space, id);
  if (goal.status !== "draft" && goal.status !== "paused") throw new Problem(409, "Only a goal with a plan that isn’t running can start.");
  if (!(await listTasks(space.store, id)).length) throw new Problem(409, "Add a task first.");
  await space.store.run("UPDATE goals SET status = 'running', started_at = coalesce(started_at, ?), problem = NULL WHERE id = ?", Date.now(), id);
  await space.store.run("UPDATE questions SET answer = 'Continued', answered_by = ?, answered_at = ? WHERE goal_id = ? AND kind = 'limit' AND answered_at IS NULL", space.actor, Date.now(), id);
  await advance(space, id);
  await space.wake();
  return getGoal(space, id);
}

export async function pauseGoal(space: Space, id: string): Promise<Goal> {
  await getGoal(space, id);
  if (!(await space.store.run("UPDATE goals SET status = 'paused' WHERE id = ? AND status = 'running'", id))) throw new Problem(409, "This goal isn’t running.");
  return getGoal(space, id);
}

export async function stopGoal(space: Space, id: string): Promise<Goal> {
  await getGoal(space, id);
  const stopped = await space.store.run("UPDATE goals SET status = 'stopped', finished_at = ? WHERE id = ? AND status NOT IN ('done', 'stopped')", Date.now(), id);
  if (!stopped) throw new Problem(409, "This goal is already finished.");
  await space.store.run("UPDATE questions SET answer = 'The goal was stopped', answered_by = ?, answered_at = ? WHERE goal_id = ? AND answered_at IS NULL", space.actor, Date.now(), id);
  return getGoal(space, id);
}

export async function removeGoal(space: Space, id: string) {
  const goal = await getGoal(space, id);
  if (goal.status === "running" || goal.status === "planning") throw new Problem(409, "Stop the goal before you delete it.");
  await space.store.run("DELETE FROM goals WHERE id = ?", id);
}

export async function replanGoal(space: Space, id: string, brief?: string) {
  const goal = await getGoal(space, id);
  if (goal.status !== "draft") throw new Problem(409, "Only a plan that hasn’t started can be made again.");
  await space.store.run("UPDATE goals SET status = 'planning', brief = ?, problem = NULL WHERE id = ?", brief ?? goal.brief, id);
  await space.wake();
}

interface TaskInput {
  title: string;
  brief: string;
  agent: string;
  needs?: string[];
}

function wouldLoop(tasks: Task[], id: string, needs: string[]): boolean {
  const byId = new Map(tasks.map((task) => [task.id, needsOf(task)]));
  const reaches = (from: string): boolean => from === id || (byId.get(from) ?? []).some(reaches);
  return needs.some(reaches);
}

async function checkNeeds(space: Space, goalId: string, needs: string[], id = "") {
  const tasks = await listTasks(space.store, goalId);
  if (needs.some((need) => !tasks.some((task) => task.id === need))) throw new Problem(400, "Choose tasks from the same goal.", "needs");
  if (id && wouldLoop(tasks, id, needs)) throw new Problem(400, "These tasks would wait for each other forever.", "needs");
  return tasks;
}

export async function addTask(space: Space, goalId: string, { title, brief, agent, needs = [] }: TaskInput): Promise<Task> {
  const goal = await getGoal(space, goalId);
  if (!["draft", "running", "paused"].includes(goal.status)) throw new Problem(409, "This goal can’t take new tasks.");
  await getAgent(space, agent);
  const tasks = await checkNeeds(space, goalId, needs);
  if (tasks.length >= MAX_TASKS) throw new Problem(409, `A goal can have up to ${MAX_TASKS} tasks.`);

  const id = newId("task");
  await space.store.run(
    "INSERT INTO tasks (id, workspace, goal_id, position, title, brief, agent_id, needs, status, created_at) VALUES (?, ?, ?, (SELECT coalesce(max(position), -1) + 1 FROM tasks WHERE goal_id = ?), ?, ?, ?, ?, 'waiting', ?)",
    id, space.workspace, goalId, goalId, title, brief, agent, JSON.stringify(needs), Date.now(),
  );
  await advance(space, goalId);
  await space.wake();
  return getTask(space, id);
}

const EDITABLE = ["waiting", "ready", "asking", "failed"];

export async function editTask(space: Space, id: string, input: Partial<TaskInput>): Promise<Task> {
  const task = await getTask(space, id);
  if (!EDITABLE.includes(task.status)) throw new Problem(409, "This task is already being worked on or finished.");
  if (input.agent) await getAgent(space, input.agent);
  if (input.needs) await checkNeeds(space, task.goal_id, input.needs, id);
  await space.store.run(
    "UPDATE tasks SET title = ?, brief = ?, agent_id = ?, needs = ? WHERE id = ?",
    input.title ?? task.title, input.brief ?? task.brief, input.agent ?? task.agent_id, input.needs ? JSON.stringify(input.needs) : task.needs, id,
  );
  return getTask(space, id);
}

export async function removeTask(space: Space, id: string) {
  const task = await getTask(space, id);
  const goal = await getGoal(space, task.goal_id);
  if (goal.status !== "draft") throw new Problem(409, "Once a goal runs, skip a task instead of removing it.");
  const others = (await listTasks(space.store, goal.id)).filter((other) => needsOf(other).includes(id));
  const inherited = needsOf(task);
  await space.store.batch([
    ...others.map((other) =>
      space.store.query("UPDATE tasks SET needs = ? WHERE id = ?", JSON.stringify([...new Set([...needsOf(other).filter((need) => need !== id), ...inherited])]), other.id),
    ),
    space.store.query("DELETE FROM tasks WHERE id = ?", id),
  ]);
}

const closeQuestions = (space: Space, taskId: string, answer: string) =>
  space.store.query("UPDATE questions SET answer = ?, answered_by = ?, answered_at = ? WHERE task_id = ? AND answered_at IS NULL", answer, space.actor, Date.now(), taskId);

export async function retryTask(space: Space, id: string): Promise<Task> {
  const task = await getTask(space, id);
  const goal = await getGoal(space, task.goal_id);
  if (!["failed", "done", "skipped"].includes(task.status)) throw new Problem(409, "This task hasn’t finished yet.");
  if (goal.status === "stopped") throw new Problem(409, "This goal was stopped.");

  const tasks = await listTasks(space.store, goal.id);
  const affected = new Set([id]);
  for (let size = 0; size < affected.size; ) {
    size = affected.size;
    for (const other of tasks) if (needsOf(other).some((need) => affected.has(need))) affected.add(other.id);
  }
  await space.store.batch([
    ...[...affected].flatMap((taskId) => [
      space.store.query("DELETE FROM steps WHERE task_id = ?", taskId),
      closeQuestions(space, taskId, "Started again"),
      space.store.query("UPDATE tasks SET status = 'waiting', attempts = 0, result = NULL, problem = NULL, lease = NULL, finished_at = NULL WHERE id = ?", taskId),
    ]),
    space.store.query("UPDATE goals SET status = 'running', result = NULL, finished_at = NULL WHERE id = ?", goal.id),
  ]);
  await advance(space, goal.id);
  await space.wake();
  return getTask(space, id);
}

export async function skipTask(space: Space, id: string): Promise<Task> {
  const task = await getTask(space, id);
  if (task.status === "done" || task.status === "skipped") throw new Problem(409, "This task is already finished.");
  await space.store.batch([space.store.query("UPDATE tasks SET status = 'skipped', lease = NULL, finished_at = ? WHERE id = ?", Date.now(), id), closeQuestions(space, id, "Skipped")]);
  await advance(space, task.goal_id);
  await space.wake();
  return getTask(space, id);
}

export const taskQuestions = (store: Store, taskId: string) => store.all<Question>("SELECT * FROM questions WHERE task_id = ? ORDER BY created_at", taskId);
