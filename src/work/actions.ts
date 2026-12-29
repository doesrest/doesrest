import { action } from "../platform/actions";
import { choice, flag, list, number, object, optional, text } from "../platform/fields";
import { addAgent, editAgent, listAgents, removeAgent, showAgent } from "./agents";
import { addConnection, getConnection, listConnections, refreshConnection, removeConnection, setRule, showConnection } from "./connections";
import { addGoal, addTask, editTask, getGoal, getTask, listGoals, listTasks, pauseGoal, removeGoal, retryTask, showGoal, showTask, skipTask, startGoal, stopGoal } from "./goals";
import { answerQuestion, listQuestions, showQuestion } from "./inbox";
import { listModels, showModel } from "./models";
import { askFromOutside, claimWork, failWork, finishWork, noteProgress } from "./outside";
import { addSchedule, listSchedules, PERIODS, removeSchedule, showSchedule, toggleSchedule } from "./schedules";

const goalId = text("The goal’s id");
const taskId = text("The task’s id");
const agentId = text("The agent’s id");
const connectionId = text("The connection’s id");
const scheduleId = text("The schedule’s id");
const taskTitle = text("A few words that start with a verb", { max: 120 });
const taskBrief = text("What to do and what to return", { max: 8000 });
const taskNeeds = optional(list("Ids of tasks that have to finish first", text("A task’s id")));

const timing = object("When it runs", {
  every: choice("How often", PERIODS),
  at: text("The time, such as 09:00. For every hour, only the minutes count.", { max: 5, format: /^([01]\d|2[0-3]):[0-5]\d$/ }),
  day: optional(number("For every week: the day, from 0 for Sunday to 6", { max: 6 })),
  zone: text("A time zone, such as Europe/Warsaw", { max: 60 }),
});

const goalWithTasks = async (space: Parameters<typeof getGoal>[0], id: string) => ({
  ...showGoal(await getGoal(space, id)),
  tasks: (await listTasks(space.store, id)).map(showTask),
});

export const goalActions = [
  action({
    name: "start_goal",
    title: "Start a goal",
    description: "Describe what should get done. It becomes a plan of tasks for the agents. Set start to run it at once, or review the plan first.",
    method: "post",
    path: "/goals",
    fields: {
      brief: text("What should get done, and what good looks like", { max: 12_000 }),
      start: flag("Run the plan as soon as it’s ready"),
      tokenLimit: optional(number("Pause after this many tokens", { min: 1000 })),
    },
    run: async (space, input) => goalWithTasks(space, await addGoal(space, space.workspace, input)),
  }),
  action({
    name: "list_goals",
    title: "List goals",
    description: "The newest goals first, with their status.",
    method: "get",
    path: "/goals",
    fields: {
      status: optional(choice("Only this status", ["planning", "draft", "running", "paused", "done", "stopped"])),
      limit: optional(number("How many", { min: 1, max: 100 })),
      before: optional(number("Only goals created before this time, in milliseconds", { max: Number.MAX_SAFE_INTEGER })),
    },
    run: async (space, input) => ({ goals: (await listGoals(space, input)).map(showGoal) }),
  }),
  action({
    name: "get_goal",
    title: "Get a goal",
    description: "A goal with all its tasks and results.",
    method: "get",
    path: "/goals/:goal",
    fields: { goal: goalId },
    run: (space, { goal }) => goalWithTasks(space, goal),
  }),
  action({
    name: "run_goal",
    title: "Run a plan",
    description: "Start a reviewed plan, or continue a paused goal.",
    method: "post",
    path: "/goals/:goal/run",
    fields: { goal: goalId },
    run: async (space, { goal }) => showGoal(await startGoal(space, goal)),
  }),
  action({
    name: "pause_goal",
    title: "Pause a goal",
    description: "Agents finish the step they’re on and wait.",
    method: "post",
    path: "/goals/:goal/pause",
    fields: { goal: goalId },
    run: async (space, { goal }) => showGoal(await pauseGoal(space, goal)),
  }),
  action({
    name: "stop_goal",
    title: "Stop a goal",
    description: "End a goal for good. Finished results stay.",
    method: "post",
    path: "/goals/:goal/stop",
    fields: { goal: goalId },
    destructive: true,
    run: async (space, { goal }) => showGoal(await stopGoal(space, goal)),
  }),
  action({
    name: "delete_goal",
    title: "Delete a goal",
    description: "Delete a goal with its tasks and history. This can’t be undone.",
    method: "delete",
    path: "/goals/:goal",
    fields: { goal: goalId },
    destructive: true,
    run: async (space, { goal }) => {
      await removeGoal(space, goal);
      return { deleted: true };
    },
  }),
  action({
    name: "add_task",
    title: "Add a task",
    description: "Add a task to a goal and choose who does it.",
    method: "post",
    path: "/goals/:goal/tasks",
    fields: { goal: goalId, title: taskTitle, brief: taskBrief, agent: agentId, needs: taskNeeds },
    run: async (space, { goal, ...input }) => showTask(await addTask(space, goal, input)),
  }),
  action({
    name: "edit_task",
    title: "Edit a task",
    description: "Change a task that hasn’t started, or give it to another agent.",
    method: "patch",
    path: "/tasks/:task",
    fields: { task: taskId, title: optional(taskTitle), brief: optional(taskBrief), agent: optional(agentId), needs: taskNeeds },
    run: async (space, { task, ...input }) => showTask(await editTask(space, task, input)),
  }),
  action({
    name: "retry_task",
    title: "Run a task again",
    description: "Run a finished or failed task again, with everything that builds on it.",
    method: "post",
    path: "/tasks/:task/retry",
    fields: { task: taskId },
    run: async (space, { task }) => showTask(await retryTask(space, task)),
  }),
  action({
    name: "skip_task",
    title: "Skip a task",
    description: "Continue without this task.",
    method: "post",
    path: "/tasks/:task/skip",
    fields: { task: taskId },
    run: async (space, { task }) => showTask(await skipTask(space, task)),
  }),
];

const outsideActions = [
  action({
    name: "claim_task",
    title: "Claim a task",
    description: "Take the next task for an agent that works elsewhere, such as a coding agent on your computer. Returns the task as null when there is nothing to do.",
    method: "post",
    path: "/work/claim",
    fields: { agent: text("The agent’s name", { max: 60 }) },
    run: (space, { agent }) => claimWork(space, agent),
  }),
  action({
    name: "add_note",
    title: "Note progress",
    description: "Say what you’re doing on a claimed task. A note at least every 30 minutes keeps the task yours.",
    method: "post",
    path: "/work/:task/notes",
    fields: { task: taskId, note: text("What you did or found", { max: 8000 }) },
    run: async (space, { task, note }) => {
      await noteProgress(space, task, note);
      return { saved: true };
    },
  }),
  action({
    name: "finish_task",
    title: "Finish a task",
    description: "Hand in the result of a claimed task. Agents who continue see only this result.",
    method: "post",
    path: "/work/:task/finish",
    fields: { task: taskId, result: text("The complete result", { max: 60_000 }) },
    run: async (space, { task, result }) => {
      await finishWork(space, task, result);
      return { finished: true };
    },
  }),
  action({
    name: "fail_task",
    title: "Give a task back",
    description: "Say why a claimed task can’t be finished. A person decides what happens next.",
    method: "post",
    path: "/work/:task/fail",
    fields: { task: taskId, reason: text("What went wrong", { max: 2000 }) },
    run: async (space, { task, reason }) => {
      await failWork(space, task, reason);
      return { returned: true };
    },
  }),
  action({
    name: "ask_person",
    title: "Ask the person in charge",
    description: "Ask about a claimed task when only a person can decide. Claim the task again after the answer.",
    method: "post",
    path: "/work/:task/ask",
    fields: { task: taskId, question: text("One clear question", { max: 500 }), options: optional(list("Short answers to choose from", text("An answer", { max: 80 }), 5)) },
    run: async (space, { task, question, options = [] }) => ({ question: await askFromOutside(space, task, question, options) }),
  }),
];

const inboxActions = [
  action({
    name: "list_questions",
    title: "List open questions",
    description: "Everything that waits for a person.",
    method: "get",
    path: "/questions",
    fields: { answered: flag("Show answered questions instead") },
    run: async (space, { answered }) => ({ questions: (await listQuestions(space, { answered })).map(showQuestion) }),
  }),
];

const answerAction = action({
  name: "answer_question",
  title: "Answer a question",
  description: "Answer a question so the agent can continue.",
  method: "post",
  path: "/questions/:question/answer",
  fields: { question: text("The question’s id"), answer: text("Your answer", { max: 8000 }) },
  run: async (space, { question, answer }) => showQuestion(await answerQuestion(space, question, answer)),
});

const agentActions = [
  action({
    name: "list_agents",
    title: "List agents",
    description: "Everyone on the team.",
    method: "get",
    path: "/agents",
    fields: {},
    run: async (space) => ({ agents: (await listAgents(space)).map(showAgent) }),
  }),
  action({
    name: "add_agent",
    title: "Add an agent",
    description: "Add an agent to the team. A hosted agent works here. An outside agent claims its tasks from wherever it runs.",
    method: "post",
    path: "/agents",
    fields: {
      name: text("A short name", { max: 40 }),
      instructions: text("What it does and how", { max: 12_000 }),
      runner: choice("Where it works", ["hosted", "outside"]),
      model: optional(text("The id of its model. Without one it uses your first model.")),
    },
    run: async (space, input) => showAgent(await addAgent(space, input)),
  }),
  action({
    name: "edit_agent",
    title: "Edit an agent",
    description: "Change an agent’s name, instructions or model.",
    method: "patch",
    path: "/agents/:agent",
    fields: {
      agent: agentId,
      name: optional(text("A short name", { max: 40 })),
      instructions: optional(text("What it does and how", { max: 12_000 })),
      model: optional(text("The id of its model")),
    },
    run: async (space, { agent, ...input }) => showAgent(await editAgent(space, agent, Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)))),
  }),
  action({
    name: "remove_agent",
    title: "Remove an agent",
    description: "Take an agent off the team. Its finished work stays.",
    method: "delete",
    path: "/agents/:agent",
    fields: { agent: agentId },
    destructive: true,
    run: async (space, { agent }) => {
      await removeAgent(space, agent);
      return { removed: true };
    },
  }),
];

const scheduleActions = [
  action({
    name: "list_schedules",
    title: "List schedules",
    description: "Goals that start on their own.",
    method: "get",
    path: "/schedules",
    fields: {},
    run: async (space) => ({ schedules: (await listSchedules(space)).map(showSchedule) }),
  }),
  action({
    name: "add_schedule",
    title: "Add a schedule",
    description: "Start the same goal at set times. Without a timing you get a web address that starts it when something is sent there.",
    method: "post",
    path: "/schedules",
    fields: { name: text("A short name", { max: 80 }), brief: text("What should get done each time", { max: 12_000 }), timing: optional(timing) },
    run: async (space, { timing: when, ...input }) => {
      const { schedule, webhook } = await addSchedule(space, { ...input, timing: when && { ...when, day: when.day ?? 1 } });
      return { ...showSchedule(schedule), ...(webhook && { webhook }) };
    },
  }),
  action({
    name: "switch_schedule",
    title: "Turn a schedule on or off",
    description: "Pause a schedule or turn it on again.",
    method: "patch",
    path: "/schedules/:schedule",
    fields: { schedule: scheduleId, active: flag("On or off") },
    run: async (space, { schedule, active }) => showSchedule(await toggleSchedule(space, schedule, active)),
  }),
  action({
    name: "remove_schedule",
    title: "Remove a schedule",
    description: "Remove a schedule. Goals it already started stay.",
    method: "delete",
    path: "/schedules/:schedule",
    fields: { schedule: scheduleId },
    destructive: true,
    run: async (space, { schedule }) => {
      await removeSchedule(space, schedule);
      return { removed: true };
    },
  }),
];

const setupActions = [
  action({
    name: "list_models",
    title: "List models",
    description: "The models agents can use.",
    method: "get",
    path: "/models",
    fields: {},
    run: async (space) => ({ models: (await listModels(space)).map(showModel) }),
  }),
  action({
    name: "list_connections",
    title: "List connections",
    description: "Connected MCP servers, with the rule for each tool.",
    method: "get",
    path: "/connections",
    fields: {},
    run: async (space) => ({ connections: (await listConnections(space, space.workspace)).map(showConnection) }),
  }),
];

const connectionActions = [
  action({
    name: "add_connection",
    title: "Add a connection",
    description: "Connect an MCP server. Every tool asks for approval until you allow it.",
    method: "post",
    path: "/connections",
    fields: { name: text("A short name", { max: 40 }), url: text("The server’s address"), token: optional(text("A token, if it needs one", { max: 4000 })) },
    run: async (space, input) => showConnection(await addConnection(space, input)),
  }),
  action({
    name: "refresh_connection",
    title: "Refresh a connection",
    description: "Load the server’s list of tools again.",
    method: "post",
    path: "/connections/:connection/refresh",
    fields: { connection: connectionId },
    run: async (space, { connection }) => showConnection(await refreshConnection(space, connection)),
  }),
  action({
    name: "set_tool_rule",
    title: "Set a tool’s rule",
    description: "Let agents use a tool freely, ask first, or not at all.",
    method: "patch",
    path: "/connections/:connection/tools/:tool",
    fields: { connection: connectionId, tool: text("The tool’s name"), rule: choice("The rule", ["run", "ask", "off"]) },
    run: async (space, { connection, tool, rule }) => showConnection(await setRule(space, connection, tool, rule)),
  }),
  action({
    name: "remove_connection",
    title: "Remove a connection",
    description: "Disconnect an MCP server and delete its token.",
    method: "delete",
    path: "/connections/:connection",
    fields: { connection: connectionId },
    destructive: true,
    run: async (space, { connection }) => {
      await removeConnection(space, (await getConnection(space, connection)).id);
      return { removed: true };
    },
  }),
];

const getTaskAction = action({
  name: "get_task",
  title: "Get a task",
  description: "A task with its result.",
  method: "get",
  path: "/tasks/:task",
  fields: { task: taskId },
  run: async (space, { task }) => showTask(await getTask(space, task)),
});

export const agentTools = [...goalActions, getTaskAction, ...outsideActions, ...inboxActions, ...agentActions, ...scheduleActions, ...setupActions];

export const apiActions = [...agentTools, answerAction, ...connectionActions];
