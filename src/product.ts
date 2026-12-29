import type { NavItem } from "./platform/ui";

export const product = {
  name: "does.rest",
  tagline: "You start it. It does the rest.",
  navigation: [
    { label: "Goals", href: "/goals", icon: "target", also: "/tasks" },
    { label: "Inbox", href: "/inbox", icon: "inbox" },
    { label: "Agents", href: "/agents", icon: "users" },
    { label: "Schedules", href: "/schedules", icon: "calendar-clock" },
    { label: "Connections", href: "/connections", icon: "plug" },
    { label: "Settings", href: "/settings", icon: "settings" },
  ] satisfies NavItem[] as NavItem[],
  agentGuide:
    "does.rest runs goals with a team of agents. Use start_goal to hand over work and get_goal to follow it. If you are an agent on the team, call claim_task with your name, do the task, note progress with add_note and hand in the result with finish_task. When only a person can decide, call ask_person.",
};
