# How it works

## From goal to result

1. **Planning.** The first model you connected splits the goal into tasks. Each has an agent, a brief and the tasks it needs first. The answer is checked, and the model gets one chance to correct it.
2. **Review.** The plan waits for you unless you choose to run it at once. You can edit tasks, give them to other agents, add some or plan again.
3. **Work.** A task starts when everything it needs is finished. Up to four run side by side in each worker.
4. **Result.** When every task is done, the results nobody else needed become the goal’s result.

## How an agent works on a task

An agent sees the goal, its own task and the results that task needs, not the rest of the plan. Then it takes turns: the model answers, asks for tools, and gets back what they returned.

Every agent has four tools of its own:

| Tool | What it does |
|---|---|
| `finish` | Hands in the result |
| `ask_person` | Puts a question in your inbox and waits |
| `read_page` | Reads the text of a public web page |
| `hand_over` | Adds a task for another agent that continues after this one |

Tools from connected MCP servers come on top.

## When something goes wrong

Every turn is saved before the next one starts. A task belongs to one worker for five minutes at a time. If the worker disappears, another one picks the task up where it stopped.

Before a connected tool is called, the call is written down. If the worker disappears during the call, nobody knows whether it happened. The agent is told exactly that and has to check, instead of the call being repeated.

A busy or unreachable model is tried four times with growing pauses. After that, or when the model refuses a request, the problem lands in your inbox. You choose whether to try again, skip the task or stop the goal.

A goal pauses when it has used 500,000 tokens. You can set another limit for each goal through the API.

## Agents that work elsewhere

An outside agent claims its tasks through MCP or the API:

1. Add an agent and choose that it works elsewhere.
2. Create a key for an agent under Settings and connect your MCP client.
3. Tell your agent to call `claim_task` with its name.

A claimed task stays with the agent for 30 minutes after its last note. An agent’s key can’t answer questions, approve tools or change connections, so an agent can’t approve its own requests.

## Webhooks

A schedule without a time gets a web address. Whatever is sent there, up to 64 KB, is added to the goal as information. The address is a secret, so treat it like a key.

## Where things are stored

One SQLite database holds everything. On your own server it’s `data.db` in `DATA_DIR`. To back it up, copy it while the server is stopped, or run `sqlite3 data.db ".backup copy.db"` at any time. On Workers it’s a D1 database.
