import { Problem } from "../platform/fields";
import type { Services, Space } from "../platform/space";
import { ensureAgents } from "./agents";
import { savePlan, shorten, startGoal, type PlannedTask } from "./goals";
import { askModel, pickModel } from "./models";
import type { Agent, Goal, Message } from "./types";

const MAX_PLANNED = 12;
const ATTEMPTS = 2;

const systemPrompt = (agents: Agent[]) => `You plan work for a team of agents.

The team:
${agents.map(({ name, instructions }) => `- ${name}: ${shorten(instructions, 300)}`).join("\n")}

Split the goal into the fewest tasks that get it done well, ${MAX_PLANNED} at most. A small goal is one task. Let tasks run side by side when they don’t need each other’s results. An agent sees only its own task and the results it needs, so put every detail it needs into the brief.

Answer with JSON only:
{"title": "the goal in at most eight words", "tasks": [{"title": "a few words that start with a verb", "brief": "what to do and what to return", "agent": "a name from the team", "needs": [positions of earlier tasks, counted from 0]}]}`;

function parsePlan(answer: string, agents: Agent[]): { title: string; tasks: PlannedTask[] } {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  let plan: any;
  try {
    plan = JSON.parse(answer.slice(start, end + 1));
  } catch {
    throw new Problem(502, "The answer isn’t valid JSON.");
  }
  if (typeof plan.title !== "string" || !Array.isArray(plan.tasks) || !plan.tasks.length || plan.tasks.length > MAX_PLANNED) {
    throw new Problem(502, `The plan needs a title and 1 to ${MAX_PLANNED} tasks.`);
  }
  const tasks = plan.tasks.map((task: any, position: number) => {
    const agent = agents.find(({ name }) => name.toLowerCase() === String(task.agent).toLowerCase());
    if (!agent) throw new Problem(502, `Task ${position} names an agent that isn’t on the team.`);
    const needs: unknown[] = Array.isArray(task.needs) ? task.needs : [];
    if (needs.some((need) => !Number.isInteger(need) || (need as number) < 0 || (need as number) >= position)) {
      throw new Problem(502, `Task ${position} may only need earlier tasks.`);
    }
    if (!task.title || !task.brief) throw new Problem(502, `Task ${position} needs a title and a brief.`);
    return { title: shorten(String(task.title), 120), brief: shorten(String(task.brief), 8000), agent: agent.id, needs: [...new Set(needs)] as number[] };
  });
  return { title: shorten(plan.title, 120), tasks };
}

async function makePlan(services: Services, goal: Goal, agents: Agent[]) {
  const model = await pickModel(services, goal.workspace, null);
  const messages: Message[] = [{ role: "user", text: goal.brief }];
  for (let attempt = 1; ; attempt++) {
    const reply = await askModel(services, model, { system: systemPrompt(agents), messages, tools: [] });
    await services.store.run("UPDATE goals SET tokens = tokens + ? WHERE id = ?", reply.tokens, goal.id);
    try {
      return parsePlan(reply.text, agents);
    } catch (error) {
      if (!(error instanceof Problem) || attempt === ATTEMPTS) throw error;
      messages.push({ role: "assistant", text: reply.text, calls: [] }, { role: "user", text: `${error.message} Send the corrected JSON.` });
    }
  }
}

export async function planGoal(services: Services, goal: Goal) {
  const space: Space = { ...services, workspace: goal.workspace, actor: "schedule" };
  try {
    const agents = await ensureAgents(space);
    const { title, tasks } = await makePlan(services, goal, agents);
    await savePlan(services.store, goal, title, tasks);
    if (goal.auto_start) await startGoal(space, goal.id);
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    await services.store.run("UPDATE goals SET status = 'draft', problem = ?, lease_until = NULL WHERE id = ? AND status = 'planning'", error.message, goal.id);
  }
}
