import { Hono } from "hono";
import { text } from "../platform/fields";
import type { App } from "../platform/space";
import { Card, Empty, Head, Time } from "../platform/ui";
import { answerQuestion, listQuestions } from "../work/inbox";
import type { Question } from "../work/types";
import { goTo, readForm, show } from "./shared";

export const inbox = new Hono<App>();

const Details = ({ json }: { json: string }) => {
  const entries = Object.entries(JSON.parse(json) as Record<string, unknown>);
  if (!entries.length) return null;
  return (
    <dl class="details">
      {entries.map(([name, value]) => (
        <>
          <dt>{name}</dt>
          <dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
        </>
      ))}
    </dl>
  );
};

export const QuestionCard = ({ question, back }: { question: Question; back: string }) => {
  const options = JSON.parse(question.options) as string[];
  return (
    <section class="card question">
      <h2>{question.title}</h2>
      {question.detail && (question.kind === "approval" ? <Details json={question.detail} /> : <p class="muted">{question.detail}</p>)}
      <form method="post" action={`/inbox/${question.id}`} class="answers">
        <input type="hidden" name="back" value={back} />
        {options.map((option, index) => (
          <button class={index ? "button quiet" : "button"} name="answer" value={option}>{option}</button>
        ))}
      </form>
      {question.kind === "question" && (
        <form method="post" action={`/inbox/${question.id}`} class="inline">
          <input type="hidden" name="back" value={back} />
          <input name="answer" required maxlength={8000} aria-label="Your answer" placeholder={options.length ? "Or write your own answer" : "Your answer"} />
          <button class="button">Send</button>
        </form>
      )}
      {!back.startsWith("/goals/") && <a class="muted small" href={`/goals/${question.goal_id}`}>Open the goal</a>}
    </section>
  );
};

inbox.get("/inbox", async (c) => {
  const space = c.get("space");
  const [open, answered] = await Promise.all([listQuestions(space), listQuestions(space, { answered: true, limit: 20 })]);
  return show(
    c,
    "Inbox",
    <div class="narrow" data-live>
      <Head title="Inbox" lead="Only what needs a person ends up here." />
      {open.length ? open.map((question) => <QuestionCard question={question} back="/inbox" />) : <Empty title="Nothing needs you"><p class="muted">Agents ask here when only you can decide.</p></Empty>}
      {answered.length > 0 && (
        <Card title="Answered">
          <ul class="log">
            {answered.map((question) => (
              <li>
                <a href={`/goals/${question.goal_id}`}>{question.title}</a>
                <span class="muted small">{question.answered_by}: {question.answer}, <Time at={question.answered_at!} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>,
  );
});

inbox.post("/inbox/:id", async (c) => {
  const { answer, back } = await readForm(c, { answer: text("Your answer", { max: 8000 }), back: text("Where to return", { format: /^\/(inbox|goals\/\w+|tasks\/\w+)$/ }) });
  await answerQuestion(c.get("space"), c.req.param("id"), answer);
  return goTo(c, back, "Answer sent");
});
