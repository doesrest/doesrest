import { list, optional, parseFields, Problem, text, toSchema, type Fields } from "../platform/fields";
import { toPlainText } from "../platform/read";
import type { Services, Space } from "../platform/space";
import { listAgents } from "./agents";
import { callConnection, ruleFor, toolsOf } from "./connections";
import { addTask, shorten } from "./goals";
import { APPROVE, ask } from "./inbox";
import type { Connection, Question, Task, ToolCall, ToolSpec } from "./types";

export type Outcome = { kind: "answer"; text: string } | { kind: "finish"; result: string } | { kind: "wait" };

export interface Bench {
  services: Services;
  task: Task;
  connections: Connection[];
  begin(call: ToolCall): Promise<void>;
}

const MAX_PAGE = 400_000;
const MAX_ANSWER = 24_000;

const answer = (value: string): Outcome => ({ kind: "answer", text: shorten(value, MAX_ANSWER) });

const FIELDS = {
  finish: { result: text("The complete result. Whoever continues sees only this.", { max: 60_000 }) },
  ask_person: { question: text("One clear question", { max: 500 }), options: optional(list("Up to five short answers to choose from", text("An answer", { max: 80 }), 5)) },
  read_page: { url: text("The full address of a public page") },
  hand_over: {
    title: text("What has to be done, in a few words", { max: 120 }),
    brief: text("Everything the other agent needs to know", { max: 8000 }),
    agent: text("The name of the agent"),
  },
} satisfies Record<string, Fields>;

const DESCRIPTIONS: Record<keyof typeof FIELDS, string> = {
  finish: "Hand in the result and end this task.",
  ask_person: "Ask the person in charge when only they can decide. The task waits for the answer.",
  read_page: "Read the text of a public web page.",
  hand_over: "Give follow-up work to another agent. It starts after this task and sees its result.",
};

const isBuiltIn = (name: string): name is keyof typeof FIELDS => name in FIELDS;

const toolName = (connection: Connection, tool: string) => `${connection.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20)}_${connection.id.slice(-4)}__${tool}`.slice(0, 64);

function findRemote(connections: Connection[], name: string) {
  for (const connection of connections) {
    const tool = toolsOf(connection).find((candidate) => toolName(connection, candidate.name) === name);
    if (tool) return { connection, tool };
  }
  return null;
}

export const toolSpecs = (connections: Connection[]): ToolSpec[] => [
  ...Object.entries(FIELDS).map(([name, fields]) => ({ name, description: DESCRIPTIONS[name as keyof typeof FIELDS], schema: toSchema(fields) })),
  ...connections.flatMap((connection) =>
    toolsOf(connection)
      .filter((tool) => ruleFor(connection, tool.name) !== "off")
      .map((tool) => ({ name: toolName(connection, tool.name), description: `${connection.name}: ${tool.description}`, schema: tool.inputSchema })),
  ),
];

const findQuestion = ({ services, task }: Bench, call: ToolCall) =>
  services.store.first<Question>("SELECT * FROM questions WHERE task_id = ? AND call_id = ? ORDER BY created_at DESC LIMIT 1", task.id, call.id);

async function askPerson(bench: Bench, call: ToolCall): Promise<Outcome> {
  const { question, options = [] } = parseFields(FIELDS.ask_person, call.input);
  const asked = await findQuestion(bench, call);
  if (asked) return asked.answer === null ? { kind: "wait" } : answer(asked.answer);
  const { workspace, goal_id, id } = bench.task;
  await ask(bench.services.store, { workspace, goal: goal_id, task: id, call: call.id, kind: "question", title: question, options });
  return { kind: "wait" };
}

async function handOver({ services, task }: Bench, call: ToolCall): Promise<Outcome> {
  const { title, brief, agent: name } = parseFields(FIELDS.hand_over, call.input);
  const space: Space = { ...services, workspace: task.workspace, actor: "agent" };
  const agents = await listAgents(space);
  const agent = agents.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
  if (!agent) return answer(`There is no agent called ${name}. Choose one of: ${agents.map((candidate) => candidate.name).join(", ")}.`);
  await addTask(space, task.goal_id, { title, brief, agent: agent.id, needs: [task.id] });
  return answer(`${agent.name} will start once you finish.`);
}

async function useConnection(bench: Bench, call: ToolCall): Promise<Outcome> {
  const found = findRemote(bench.connections, call.name);
  if (!found) return answer(`There is no tool called ${call.name}.`);
  const { connection, tool } = found;
  const rule = ruleFor(connection, tool.name);
  if (rule === "off") return answer("This tool is turned off.");

  if (rule === "ask") {
    const asked = await findQuestion(bench, call);
    if (!asked) {
      const { workspace, goal_id, id } = bench.task;
      const title = `Use ${tool.name} in ${connection.name}?`;
      await ask(bench.services.store, { workspace, goal: goal_id, task: id, call: call.id, kind: "approval", title, detail: JSON.stringify(call.input, null, 2) });
      return { kind: "wait" };
    }
    if (asked.answer === null) return { kind: "wait" };
    if (asked.answer !== APPROVE) return answer("The person in charge declined this. Continue without it, or ask what to do instead.");
  }

  await bench.begin(call);
  return answer(await callConnection(bench.services, connection, tool.name, call.input));
}

export async function useTool(bench: Bench, call: ToolCall): Promise<Outcome> {
  try {
    if (!isBuiltIn(call.name)) return await useConnection(bench, call);
    switch (call.name) {
      case "finish":
        return { kind: "finish", result: parseFields(FIELDS.finish, call.input).result };
      case "ask_person":
        return await askPerson(bench, call);
      case "read_page": {
        const { type, body } = await bench.services.readPublic(parseFields(FIELDS.read_page, call.input).url, MAX_PAGE);
        return answer(type.includes("html") ? toPlainText(body) : body);
      }
      case "hand_over":
        return await handOver(bench, call);
    }
  } catch (error) {
    if (error instanceof Problem) return answer(`That didn’t work. ${error.message}`);
    throw error;
  }
}
