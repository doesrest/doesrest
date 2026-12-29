import { Hono } from "hono";
import { text } from "../platform/fields";
import { goTo, readForm, show } from "../platform/page";
import type { App } from "../platform/space";
import type { IconName } from "../platform/icons";
import { Card, Dot, Empty, Head, Icon, IconLink, Time, type Tone } from "../platform/ui";
import { answerQuestion, listQuestions } from "../work/inbox";
import type { Question, QuestionKind } from "../work/types";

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

const KINDS: Record<QuestionKind, { icon: IconName; tone: Tone }> = {
  question: { icon: "message-circle-question-mark", tone: "active" },
  approval: { icon: "hand", tone: "waiting" },
  failure: { icon: "triangle-alert", tone: "bad" },
  limit: { icon: "gauge", tone: "waiting" },
};

const ANSWERS: Record<string, { icon: IconName; kind: string }> = {
  Approve: { icon: "check", kind: "good" },
  Decline: { icon: "x", kind: "quiet bad" },
  Continue: { icon: "play", kind: "" },
  "Try again": { icon: "rotate-ccw", kind: "" },
  "Skip this task": { icon: "skip-forward", kind: "quiet" },
  "Stop the goal": { icon: "circle-stop", kind: "quiet bad" },
};

const Answer = ({ value, look }: { value: string; look?: { icon: IconName; kind: string } }) => (
  <button class={`button ${look?.kind ?? "quiet"}`} name="answer" value={value}>
    {look && <Icon name={look.icon} size={16} />}
    {value}
  </button>
);

export const QuestionCard = ({ question, back }: { question: Question; back: string }) => {
  const options = JSON.parse(question.options) as string[];
  return (
    <section class="card question">
      <header>
        <Dot {...KINDS[question.kind]} label="" />
        <div><h2>{question.title}</h2></div>
        {!back.startsWith("/goals/") && <IconLink href={`/goals/${question.goal_id}`} label="Open the goal" icon="arrow-up-right" />}
      </header>
      {question.detail && (question.kind === "approval" ? <Details json={question.detail} /> : <p class="muted">{question.detail}</p>)}
      <form method="post" action={`/inbox/${question.id}`} class="answers">
        <input type="hidden" name="back" value={back} />
        {options.map((option) => <Answer value={option} look={question.kind === "question" ? undefined : ANSWERS[option]} />)}
      </form>
      {question.kind === "question" && (
        <form method="post" action={`/inbox/${question.id}`} class="inline">
          <input type="hidden" name="back" value={back} />
          <input name="answer" required maxlength={8000} aria-label="Your answer" placeholder={options.length ? "Or write your own answer" : "Your answer"} />
          <button class="send" aria-label="Send" title="Send"><Icon name="arrow-up" size={20} /></button>
        </form>
      )}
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
      <Head title="Inbox" />
      {open.length ? open.map((question) => <QuestionCard question={question} back="/inbox" />) : <Empty title="Nothing needs you" />}
      {answered.length > 0 && (
        <Card title="Answered" icon="history">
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
