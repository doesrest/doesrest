import { Hono } from "hono";
import { flag, list, optional, text } from "../platform/fields";
import { Markdown } from "../platform/markdown";
import { goTo, readForm, show } from "../platform/page";
import type { App } from "../platform/space";
import { Button, Card, Composer, Copy, Empty, Head, Icon, IconButton, IconLink, Orb, Segments, Time } from "../platform/ui";
import { listAgents, listTeam } from "../work/agents";
import {
  addGoal, addTask, editTask, getGoal, getTask, listGoals, listRecentTasks, listTasks, needsOf, pauseGoal, removeGoal, removeTask, replanGoal, retryTask, skipTask, startGoal, stopGoal,
} from "../work/goals";
import { listQuestions } from "../work/inbox";
import { listModels } from "../work/models";
import type { Agent, Goal, Step, Task, ToolCall } from "../work/types";
import { QuestionCard } from "./inbox";
import { GoalBadge, GoalDot, TaskBadge, TaskDot, taskTone } from "./status";

const IDEAS = [
  "Compare three project management tools for a team of five and recommend one",
  "Read our pricing page and write a short FAQ from it",
  "Find five recent articles on remote work and summarize each in two sentences",
];

export const goals = new Hono<App>();

const progress = (tasks: Task[]) => `${tasks.filter(({ status }) => status === "done" || status === "skipped").length} of ${tasks.length} tasks done`;

const needsYou = (goal: Goal, tasks: Task[]) => goal.status === "running" && tasks.some(({ status }) => status === "asking" || status === "failed");

const GoalRow = ({ goal, tasks, looks }: { goal: Goal; tasks: Task[]; looks: Map<string, number> }) => {
  const team = [...new Set(tasks.map(({ agent_id }) => agent_id))].slice(0, 4);
  return (
    <li>
      <a href={`/goals/${goal.id}`}>
        <GoalDot status={goal.status} needsYou={needsYou(goal, tasks)} />
        <span class="row-title">{goal.title}</span>
        <span class="team">{team.map((id) => <Orb look={looks.get(id) ?? 0} size={24} />)}</span>
        {tasks.length > 0 && <Segments tones={tasks.map(({ status }) => taskTone(status))} label={progress(tasks)} />}
        <span class="muted small"><Time at={goal.created_at} /></span>
      </a>
    </li>
  );
};

const FILTERS = [
  { label: "All" },
  { status: "running", label: "Running", icon: "loader-circle" },
  { status: "draft", label: "To review", icon: "eye" },
  { status: "done", label: "Done", icon: "check" },
] as const;

const FEW = 5;

goals.get("/goals", async (c) => {
  const space = c.get("space");
  const filter = FILTERS.find((candidate) => "status" in candidate && candidate.status === c.req.query("status"));
  const status = filter && "status" in filter ? filter.status : undefined;
  const [all, models, team] = await Promise.all([listGoals(space, { status }), listModels(space), listTeam(space)]);
  const looks = new Map(team.map(({ id, look }) => [id, look]));
  const tasks = Map.groupBy(await listRecentTasks(space, all), ({ goal_id }) => goal_id);
  return show(
    c,
    "Goals",
    <>
      <header class="hello">
        <h1>What should get done?</h1>
        {models.length > 0 ? (
          <Composer action="/goals" name="brief" placeholder="Describe the goal and what good looks like" button="Make a plan" ideas={all.length < 3 ? IDEAS : []}>
            <label class="switch">
              <input type="checkbox" name="start" />
              <span>Run without review</span>
            </label>
          </Composer>
        ) : (
          <Card title="Connect a model first" icon="brain" action={<a class="button" href="/connections/models/new">Connect a model</a>} />
        )}
      </header>
      {(status || all.length > FEW) && (
        <nav class="chips links" aria-label="Filter">
          {FILTERS.map((option) => {
            const value = "status" in option ? option.status : undefined;
            return <a href={value ? `/goals?status=${value}` : "/goals"} aria-current={value === status ? "true" : undefined}>{"icon" in option && <Icon name={option.icon} size={14} />}{option.label}</a>;
          })}
        </nav>
      )}
      {status && !all.length && <Empty title="No goals here" />}
      {all.length > 0 && (
        <section data-live>
          <ul class="rows">
            {all.map((goal) => <GoalRow goal={goal} tasks={tasks.get(goal.id) ?? []} looks={looks} />)}
          </ul>
        </section>
      )}
    </>,
  );
});

goals.post("/goals", async (c) => {
  const space = c.get("space");
  const { brief, start } = await readForm(c, { brief: text("The goal", { max: 12_000 }), start: flag("Run without review") });
  return goTo(c, `/goals/${await addGoal(space, space.workspace, { brief, start })}`);
});

function toStages(tasks: Task[]): Task[][] {
  const stages: Task[][] = [];
  const placed = new Set<string>();
  let open = tasks;
  while (open.length) {
    const stage = open.filter((task) => needsOf(task).every((id) => placed.has(id)));
    if (!stage.length) return [...stages, open];
    stages.push(stage);
    for (const { id } of stage) placed.add(id);
    open = open.filter(({ id }) => !placed.has(id));
  }
  return stages;
}

const Plan = ({ tasks, agents }: { tasks: Task[]; agents: Map<string, Agent> }) => (
  <ol class="plan">
    {toStages(tasks).map((stage) => (
      <li>
        {stage.map((task) => {
          const agent = agents.get(task.agent_id);
          return (
            <a class="task" href={`/tasks/${task.id}`}>
              <Orb look={agent?.look ?? 0} size={36} />
              <span>
                <span class="row-title">{task.title}</span>
                <span class="muted small">{agent?.name ?? "Removed agent"}</span>
              </span>
              <TaskDot status={task.status} />
            </a>
          );
        })}
      </li>
    ))}
  </ol>
);

const GoalButtons = ({ goal, tasks }: { goal: Goal; tasks: Task[] }) => {
  const path = `/goals/${goal.id}`;
  return (
    <>
      {goal.status === "draft" && tasks.length > 0 && <Button action={`${path}/run`} label="Run this plan" icon="play" />}
      {goal.status === "paused" && <Button action={`${path}/run`} label="Continue" icon="play" />}
      {goal.status === "running" && <Button action={`${path}/pause`} label="Pause" icon="pause" kind="quiet" />}
      {["running", "paused"].includes(goal.status) && <IconButton action={`${path}/stop`} label="Stop" icon="circle-stop" confirm="Stop this goal for good? Finished results stay." />}
      {["done", "stopped", "draft"].includes(goal.status) && <IconButton action={`${path}/delete`} label="Delete" icon="trash-2" tone="bad" confirm="Delete this goal with its tasks and history? This can’t be undone." />}
    </>
  );
};

goals.get("/goals/:id", async (c) => {
  const space = c.get("space");
  const goal = await getGoal(space, c.req.param("id"));
  const [tasks, team, questions] = await Promise.all([listTasks(space.store, goal.id), listTeam(space), listQuestions(space)]);
  const agents = new Map(team.map((agent) => [agent.id, agent]));
  const open = questions.filter((question) => question.goal_id === goal.id);
  return show(
    c,
    goal.title,
    <div data-live={["planning", "running"].includes(goal.status) ? "fast" : ""}>
      <Head title={goal.title} back={{ label: "Goals", href: "/goals" }} lead={<GoalBadge status={goal.status} />}>
        <GoalButtons goal={goal} tasks={tasks} />
      </Head>
      {goal.problem && <p class="notice bad">{goal.problem}</p>}
      {open.map((question) => <QuestionCard question={question} back={c.req.path} />)}
      {goal.result && (
        <Card title="Result" icon="check" tone="good" action={<Copy value={goal.result} />}>
          <Markdown text={goal.result} />
        </Card>
      )}
      <div class="split">
        <section>
          {goal.status === "planning" ? (
            <Empty title="Making a plan" busy />
          ) : tasks.length ? (
            <Plan tasks={tasks} agents={agents} />
          ) : (
            <Empty title="No tasks yet"></Empty>
          )}
          {["draft", "running", "paused"].includes(goal.status) && (
            <a class="button quiet" href={`/goals/${goal.id}/add`}><Icon name="plus" size={16} />Add a task</a>
          )}
        </section>
        <aside class="facts">
          <h2>Goal</h2>
          <p class="brief">{goal.brief}</p>
          {goal.status === "draft" && (
            <form method="post" action={`/goals/${goal.id}/replan`} class="stack">
              <label>
                What should change?
                <textarea name="change" rows={2} maxlength={4000} />
              </label>
              <button class="button quiet">Plan again</button>
            </form>
          )}
          <dl>
            <dt><Icon name="list-checks" size={16} />Progress</dt>
            <dd>{tasks.length ? progress(tasks) : "No tasks yet"}</dd>
            <dt><Icon name="gauge" size={16} />Tokens</dt>
            <dd>{goal.tokens.toLocaleString("en-US")} of {goal.token_limit.toLocaleString("en-US")}</dd>
            <dt><Icon name="calendar" size={16} />Added</dt>
            <dd><Time at={goal.created_at} /></dd>
          </dl>
        </aside>
      </div>
    </div>,
  );
});

goals.post("/goals/:id/run", async (c) => {
  await startGoal(c.get("space"), c.req.param("id"));
  return goTo(c, `/goals/${c.req.param("id")}`);
});

goals.post("/goals/:id/pause", async (c) => {
  await pauseGoal(c.get("space"), c.req.param("id"));
  return goTo(c, `/goals/${c.req.param("id")}`, "Paused. Agents finish the step they’re on.");
});

goals.post("/goals/:id/stop", async (c) => {
  await stopGoal(c.get("space"), c.req.param("id"));
  return goTo(c, `/goals/${c.req.param("id")}`, "Goal stopped");
});

goals.post("/goals/:id/delete", async (c) => {
  await removeGoal(c.get("space"), c.req.param("id"));
  return goTo(c, "/goals", "Goal deleted");
});

goals.post("/goals/:id/replan", async (c) => {
  const space = c.get("space");
  const { change } = await readForm(c, { change: optional(text("What should change", { max: 4000 })) });
  const goal = await getGoal(space, c.req.param("id"));
  await replanGoal(space, goal.id, change ? `${goal.brief}\n\n${change}` : undefined);
  return goTo(c, `/goals/${goal.id}`);
});

const TASK_FIELDS = {
  title: text("Title", { max: 120 }),
  brief: text("Brief", { max: 8000 }),
  agent: text("Agent"),
  needs: list("Tasks to wait for", text("Task")),
};

const TaskForm = ({ action, task, others, agents }: { action: string; task?: Task; others: Task[]; agents: Agent[] }) => {
  const needs = new Set(task ? needsOf(task) : []);
  return (
    <form method="post" action={action} class="card stack">
      <label>
        Task
        <input name="title" required maxlength={120} value={task?.title} placeholder="Compare the prices" />
      </label>
      <label>
        What to do and what to return
        <textarea name="brief" rows={6} required maxlength={8000}>{task?.brief}</textarea>
      </label>
      <label>
        Agent
        <select name="agent">{agents.map(({ id, name }) => <option value={id} selected={id === task?.agent_id}>{name}</option>)}</select>
      </label>
      {others.length > 0 && (
        <fieldset>
          <legend>Starts after</legend>
          {others.map(({ id, title }) => (
            <label class="switch">
              <input type="checkbox" name="needs" value={id} checked={needs.has(id)} />
              <span>{title}</span>
            </label>
          ))}
        </fieldset>
      )}
      <button class="button">{task ? "Save" : "Add task"}</button>
    </form>
  );
};

goals.get("/goals/:id/add", async (c) => {
  const space = c.get("space");
  const goal = await getGoal(space, c.req.param("id"));
  const [tasks, agents] = await Promise.all([listTasks(space.store, goal.id), listAgents(space)]);
  return show(
    c,
    "Add a task",
    <div class="narrow">
      <Head title="Add a task" back={{ label: goal.title, href: `/goals/${goal.id}` }} />
      <TaskForm action={`/goals/${goal.id}/add`} others={tasks} agents={agents} />
    </div>,
  );
});

goals.post("/goals/:id/add", async (c) => {
  await addTask(c.get("space"), c.req.param("id"), await readForm(c, TASK_FIELDS));
  return goTo(c, `/goals/${c.req.param("id")}`, "Task added");
});

const callName = (name: string) => name.replace(/^.*__/, "").replaceAll("_", " ");

const callText = ({ name, input }: ToolCall) => {
  const value = input.url ?? input.question ?? input.title ?? input.query;
  return typeof value === "string" ? `${callName(name)}: ${value}` : callName(name);
};

const StepRow = ({ step }: { step: Step }) => {
  if (step.kind === "started") return null;
  if (step.kind === "note") return <li><p>{step.body}</p></li>;
  if (step.kind === "outcome") {
    return (
      <li>
        <details>
          <summary>Got {step.body.length.toLocaleString("en-US")} characters back</summary>
          <pre>{step.body}</pre>
        </details>
      </li>
    );
  }
  const { text: said, calls } = JSON.parse(step.body) as { text: string; calls: ToolCall[] };
  const used = calls.filter(({ name }) => name !== "finish");
  if (!said && !used.length) return null;
  return (
    <li>
      {said && <Markdown text={said} />}
      {used.map((call) => <p class="call"><Icon name="corner-down-right" size={16} />{callText(call)}</p>)}
    </li>
  );
};

goals.get("/tasks/:id", async (c) => {
  const space = c.get("space");
  const task = await getTask(space, c.req.param("id"));
  const [goal, steps, agent, questions] = await Promise.all([
    getGoal(space, task.goal_id),
    space.store.all<Step>("SELECT * FROM steps WHERE task_id = ? ORDER BY id", task.id),
    space.store.first<Agent>("SELECT * FROM agents WHERE id = ?", task.agent_id),
    listQuestions(space),
  ]);
  const isOpen = ["waiting", "ready", "asking", "failed"].includes(task.status) && goal.status !== "stopped";
  const isFinished = ["done", "failed", "skipped"].includes(task.status) && goal.status !== "stopped";
  const path = `/tasks/${task.id}`;
  return show(
    c,
    task.title,
    <div class="narrow" data-live={task.status === "working" || task.status === "ready" ? "fast" : ""}>
      <Head title={task.title} back={{ label: goal.title, href: `/goals/${goal.id}` }} lead={<><TaskBadge status={task.status} /><span class="who"><Orb look={agent!.look} size={20} />{agent!.name}</span></>}>
        {isOpen && <IconLink href={`${path}/edit`} label="Edit" icon="pencil" />}
        {isFinished && <Button action={`${path}/retry`} label="Run again" icon="rotate-ccw" kind="quiet" />}
        {goal.status !== "draft" && isOpen && <IconButton action={`${path}/skip`} label="Skip" icon="skip-forward" />}
        {goal.status === "draft" && <IconButton action={`${path}/remove`} label="Remove" icon="trash-2" tone="bad" />}
      </Head>
      {task.problem && task.status !== "done" && <p class="notice bad">{task.problem}</p>}
      {questions.filter((question) => question.task_id === task.id).map((question) => <QuestionCard question={question} back={path} />)}
      {task.result && <Card title="Result" icon="check" tone="good" action={<Copy value={task.result} />}><Markdown text={task.result} /></Card>}
      <Card title="Brief" icon="file-text"><p class="brief">{task.brief}</p></Card>
      {steps.length > 0 && <Card title="Steps" icon="route"><ol class="steps">{steps.map((step) => <StepRow step={step} />)}</ol></Card>}
    </div>,
  );
});

goals.get("/tasks/:id/edit", async (c) => {
  const space = c.get("space");
  const task = await getTask(space, c.req.param("id"));
  const [tasks, agents] = await Promise.all([listTasks(space.store, task.goal_id), listAgents(space)]);
  return show(
    c,
    "Edit task",
    <div class="narrow">
      <Head title="Edit task" back={{ label: task.title, href: `/tasks/${task.id}` }} />
      <TaskForm action={`/tasks/${task.id}/edit`} task={task} others={tasks.filter(({ id }) => id !== task.id)} agents={agents} />
    </div>,
  );
});

goals.post("/tasks/:id/edit", async (c) => {
  await editTask(c.get("space"), c.req.param("id"), await readForm(c, TASK_FIELDS));
  return goTo(c, `/tasks/${c.req.param("id")}`, "Saved");
});

goals.post("/tasks/:id/retry", async (c) => {
  await retryTask(c.get("space"), c.req.param("id"));
  return goTo(c, `/tasks/${c.req.param("id")}`);
});

goals.post("/tasks/:id/skip", async (c) => {
  await skipTask(c.get("space"), c.req.param("id"));
  return goTo(c, `/tasks/${c.req.param("id")}`, "Skipped");
});

goals.post("/tasks/:id/remove", async (c) => {
  const space = c.get("space");
  const { goal_id } = await getTask(space, c.req.param("id"));
  await removeTask(space, c.req.param("id"));
  return goTo(c, `/goals/${goal_id}`, "Task removed");
});
