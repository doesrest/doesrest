import { newId } from "../platform/crypto";
import { Problem } from "../platform/fields";
import type { Services, Space } from "../platform/space";
import { DEFAULT_TOKEN_LIMIT, retryTask, skipTask, startGoal, stopGoal } from "./goals";
import type { Question, QuestionKind } from "./types";

export const APPROVE = "Approve";
export const DECLINE = "Decline";
const RETRY = "Try again";
const SKIP = "Skip this task";
const STOP = "Stop the goal";
const CONTINUE = "Continue";

export const showQuestion = (question: Question) => ({
  id: question.id,
  goal: question.goal_id,
  task: question.task_id,
  kind: question.kind,
  title: question.title,
  detail: question.detail,
  options: JSON.parse(question.options) as string[],
  answer: question.answer,
  answeredBy: question.answered_by,
  createdAt: question.created_at,
  answeredAt: question.answered_at,
});

const OPTIONS: Record<QuestionKind, string[]> = {
  question: [],
  approval: [APPROVE, DECLINE],
  failure: [RETRY, SKIP, STOP],
  limit: [CONTINUE, STOP],
};

interface NewQuestion {
  workspace: string;
  goal: string;
  task?: string;
  call?: string;
  kind: QuestionKind;
  title: string;
  detail?: string;
  options?: string[];
}

export async function ask({ store, tell }: Services, question: NewQuestion): Promise<string> {
  const id = newId("ask");
  const options = question.options ?? OPTIONS[question.kind];
  await store.run(
    "INSERT INTO questions (id, workspace, goal_id, task_id, call_id, kind, title, detail, options, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, question.workspace, question.goal, question.task ?? null, question.call ?? null, question.kind, question.title, question.detail ?? null,
    JSON.stringify(options), Date.now(),
  );
  await tell(question.workspace, { type: `question.${question.kind}`, title: question.title, detail: question.detail, path: "/inbox", needsPerson: true, subject: id, options });
  return id;
}

export const listQuestions = ({ store, workspace }: Space, { answered = false, limit = 50 } = {}) =>
  store.all<Question>(
    `SELECT * FROM questions WHERE workspace = ? AND answered_at IS ${answered ? "NOT NULL" : "NULL"} ORDER BY ${answered ? "answered_at DESC" : "created_at"} LIMIT ?`,
    workspace, limit,
  );

export async function countOpen({ store, workspace }: Space): Promise<number> {
  return (await store.first<{ total: number }>("SELECT count(*) AS total FROM questions WHERE workspace = ? AND answered_at IS NULL", workspace))!.total;
}

export async function getQuestion({ store, workspace }: Space, id: string): Promise<Question> {
  const question = await store.first<Question>("SELECT * FROM questions WHERE id = ? AND workspace = ?", id, workspace);
  if (!question) throw new Problem(404, "This question doesn’t exist.");
  return question;
}

export async function answerQuestion(space: Space, id: string, answer: string): Promise<Question> {
  const question = await getQuestion(space, id);
  if (question.kind !== "question" && !OPTIONS[question.kind].includes(answer)) throw new Problem(400, `Choose one of: ${OPTIONS[question.kind].join(", ")}.`, "answer");

  const claimed = await space.store.run("UPDATE questions SET answer = ?, answered_by = ?, answered_at = ? WHERE id = ? AND answered_at IS NULL", answer, space.actor, Date.now(), id);
  if (!claimed) throw new Problem(409, "Someone already answered this.");

  const task = question.task_id;
  if (answer === STOP && question.kind !== "question") await stopGoal(space, question.goal_id);
  else if (question.kind === "failure" && task) await (answer === RETRY ? retryTask : skipTask)(space, task);
  else if (question.kind === "limit") {
    await space.store.run("UPDATE goals SET token_limit = max(token_limit, tokens) + ? WHERE id = ?", DEFAULT_TOKEN_LIMIT, question.goal_id);
    await startGoal(space, question.goal_id);
  } else {
    await space.store.run("UPDATE tasks SET status = 'ready', ready_at = 0 WHERE id = ? AND status = 'asking'", task);
    await space.wake();
  }
  return getQuestion(space, id);
}
