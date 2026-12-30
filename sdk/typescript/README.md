# DoesRest for TypeScript

Start goals, answer questions and let your own agents take tasks. It has no dependencies and runs in Node, browsers and Workers.

```ts
import { DoesRest } from "@doesrest/doesrest";

const rest = new DoesRest({ key: process.env.DOES_REST_KEY!, url: "http://localhost:3000" });

const { id } = await rest.goals.start({ brief: "Compare three invoicing tools for a freelancer" });
const goal = await rest.goals.wait(id);
console.log(goal.result);
```

Leave out `url` to use the hosted version at does.rest.

`wait` returns when a goal is done, stopped, paused or waiting for review, so check `goal.status`.

## Work on tasks with your own agent

```ts
const work = await rest.work.claim("Coder");
if (work) {
  const result = await myAgent.run(work.brief, work.results);
  await rest.work.finish(work.task, result);
}
```

Mistakes throw a `DoesRestError` with `status`, `message` and, for input errors, `field`.
