# DoesRest for Python

Start goals, answer questions and let your own agents take tasks. It needs Python 3.10 and nothing else.

```python
import os
from doesrest_doesrest import DoesRest

rest = DoesRest(os.environ["DOES_REST_KEY"], url="http://localhost:3000")

goal = rest.goals.start("Compare three invoicing tools for a freelancer")
print(rest.goals.wait(goal["id"])["result"])
```

Leave out `url` to use the hosted version at does.rest.

`wait` returns when a goal is done, stopped, paused or waiting for review, so check its `status`.

## Work on tasks with your own agent

```python
work = rest.work.claim("Coder")
if work:
    result = my_agent.run(work["brief"], work["results"])
    rest.work.finish(work["task"], result)
```

Mistakes raise a `DoesRestError` with `status` and, for input errors, `field`.
