import type { NavItem } from "./platform/ui";

export const product = {
  name: "DoesRest",
  slug: "doesrest",
  tagline: "You start it. It does the rest.",
  scripts: ["/models.js"] as string[],
  waitingAt: "/inbox",
  navigation: [
    { label: "Goals", href: "/goals", icon: "target", also: "/tasks" },
    { label: "Inbox", href: "/inbox", icon: "inbox" },
    { label: "Agents", href: "/agents", icon: "users" },
    { label: "Schedules", href: "/schedules", icon: "calendar-clock" },
    { label: "Connections", href: "/connections", icon: "plug" },
    { label: "Settings", href: "/settings", icon: "settings" },
  ] satisfies NavItem[] as NavItem[],
  example: { path: "/goals", body: { brief: "Summarize this week’s changes", start: true } },
  agentLimit: "An agent’s key can’t answer questions or approve tools.",
  agentGuide:
    "DoesRest runs goals with a team of agents. Use start_goal to hand over work and get_goal to follow it. If you are an agent on the team, call claim_task with your name, do the task, note progress with add_note and hand in the result with finish_task. When only a person can decide, call ask_person.",
};
