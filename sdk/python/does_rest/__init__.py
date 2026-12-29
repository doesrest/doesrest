from __future__ import annotations

import json
import time
from typing import Any
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

__all__ = ["DoesRest", "DoesRestError"]

FINISHED = {"done", "stopped", "paused", "draft"}


class DoesRestError(Exception):
    def __init__(self, status: int, message: str, field: str | None = None):
        super().__init__(message)
        self.status = status
        self.field = field


class DoesRest:
    def __init__(self, key: str, url: str = "https://does.rest", timeout: float = 60):
        self._key = key
        self._url = url.rstrip("/")
        self._timeout = timeout
        self.goals = Goals(self)
        self.questions = Questions(self)
        self.agents = Agents(self)
        self.work = Work(self)

    def request(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        request = Request(
            f"{self._url}/v1{path}",
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self._key}", "Content-Type": "application/json"},
        )
        try:
            with urlopen(request, timeout=self._timeout) as response:
                return json.load(response)
        except HTTPError as error:
            raise _to_error(error) from None


def _to_error(error: HTTPError) -> DoesRestError:
    try:
        details = json.load(error)["error"]
    except (ValueError, KeyError):
        details = {}
    message = details.get("message", f"The server answered with status {error.code}.")
    return DoesRestError(error.code, message, details.get("field"))


class _Part:
    def __init__(self, client: DoesRest):
        self._request = client.request


class Goals(_Part):
    def start(self, brief: str, *, start: bool = True, token_limit: int | None = None) -> dict[str, Any]:
        body: dict[str, Any] = {"brief": brief, "start": start}
        if token_limit is not None:
            body["tokenLimit"] = token_limit
        return self._request("POST", "/goals", body)

    def get(self, goal: str) -> dict[str, Any]:
        return self._request("GET", f"/goals/{goal}")

    def list(self, *, status: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        query = {"limit": limit, **({"status": status} if status else {})}
        return self._request("GET", f"/goals?{urlencode(query)}")["goals"]

    def run(self, goal: str) -> dict[str, Any]:
        return self._request("POST", f"/goals/{goal}/run")

    def pause(self, goal: str) -> dict[str, Any]:
        return self._request("POST", f"/goals/{goal}/pause")

    def stop(self, goal: str) -> dict[str, Any]:
        return self._request("POST", f"/goals/{goal}/stop")

    def delete(self, goal: str) -> None:
        self._request("DELETE", f"/goals/{goal}")

    def add_task(self, goal: str, *, title: str, brief: str, agent: str, needs: list[str] | None = None) -> dict[str, Any]:
        return self._request("POST", f"/goals/{goal}/tasks", {"title": title, "brief": brief, "agent": agent, "needs": needs or []})

    def wait(self, goal: str, *, every: float = 2, timeout: float = 1800) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        while True:
            current = self.get(goal)
            if current["status"] in FINISHED:
                return current
            if time.monotonic() + every > deadline:
                raise DoesRestError(408, "The goal didn’t finish in time. It keeps running.")
            time.sleep(every)


class Questions(_Part):
    def list(self) -> list[dict[str, Any]]:
        return self._request("GET", "/questions")["questions"]

    def answer(self, question: str, answer: str) -> dict[str, Any]:
        return self._request("POST", f"/questions/{question}/answer", {"answer": answer})


class Agents(_Part):
    def list(self) -> list[dict[str, Any]]:
        return self._request("GET", "/agents")["agents"]

    def add(self, *, name: str, instructions: str, runner: str = "hosted") -> dict[str, Any]:
        return self._request("POST", "/agents", {"name": name, "instructions": instructions, "runner": runner})

    def remove(self, agent: str) -> None:
        self._request("DELETE", f"/agents/{agent}")


class Work(_Part):
    def claim(self, agent: str) -> dict[str, Any] | None:
        work = self._request("POST", "/work/claim", {"agent": agent})
        return work if work["task"] else None

    def note(self, task: str, note: str) -> None:
        self._request("POST", f"/work/{task}/notes", {"note": note})

    def finish(self, task: str, result: str) -> None:
        self._request("POST", f"/work/{task}/finish", {"result": result})

    def fail(self, task: str, reason: str) -> None:
        self._request("POST", f"/work/{task}/fail", {"reason": reason})

    def ask(self, task: str, question: str, options: list[str] | None = None) -> str:
        return self._request("POST", f"/work/{task}/ask", {"question": question, "options": options or []})["question"]
