import { html, raw } from "hono/html";
import type { Child, PropsWithChildren } from "hono/jsx";
import { product } from "../product";
import { ICONS, type IconName } from "./icons";

export interface NavItem {
  label: string;
  href: string;
  icon: IconName;
  also?: string;
}

export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{raw(ICONS[name])}</svg>
);

export const Wordmark = () => (
  <a class="wordmark" href="/">
    <img src="/wordmark.svg" alt={product.name} height="24" />
  </a>
);

type PageProps = PropsWithChildren<{ title: string; shell?: "app" | "plain" | "welcome"; path?: string; waiting?: number }>;

export const Page = ({ title, shell = "app", path = "", waiting = 0, children }: PageProps) => html`<!doctype html>${(
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <title>{`${title} | ${product.name}`}</title>
      <meta name="robots" content="noindex" />
      <meta name="theme-color" content="#fdfcfc" />
      <link rel="icon" href="/icon.svg" type="image/svg+xml" />
      <link rel="apple-touch-icon" href="/icon-180.png" />
      <link rel="preload" href="/fonts/manrope.woff2" as="font" type="font/woff2" crossorigin="" />
      <link rel="stylesheet" href="/app.css" />
      <script src="/app.js" type="module" />
    </head>
    <body class={shell}>
      <a class="skip" href="#content">Skip to content</a>
      {shell === "app" && <Sidebar path={path} waiting={waiting} />}
      <main id="content">{children}</main>
      <div class="toasts" role="status" aria-live="polite" />
    </body>
  </html>
)}`;

const Sidebar = ({ path, waiting }: { path: string; waiting: number }) => (
  <aside class="sidebar">
    <Wordmark />
    <nav aria-label="Main">
      {product.navigation.map(({ label, href, icon, also = href }) => (
        <a href={href} aria-current={path.startsWith(href) || path.startsWith(also) ? "page" : undefined}>
          <Icon name={icon} size={20} />
          <span>{label}</span>
          {href === "/inbox" && waiting > 0 && <b class="count">{waiting}</b>}
        </a>
      ))}
    </nav>
    <form method="post" action="/logout">
      <button class="text-button">
        <Icon name="log-out" />
        Sign out
      </button>
    </form>
  </aside>
);

export const Head = ({ title, lead, back, children }: PropsWithChildren<{ title: Child; lead?: Child; back?: { label: string; href: string } }>) => (
  <header class="head">
    <div>
      {back && (
        <a class="back" href={back.href}>
          <Icon name="arrow-left" size={16} />
          {back.label}
        </a>
      )}
      <h1>{title}</h1>
      {lead && <p class="lead">{lead}</p>}
    </div>
    {children && <div class="buttons">{children}</div>}
  </header>
);

export const Card = ({ title, lead, action, children }: PropsWithChildren<{ title?: Child; lead?: Child; action?: Child }>) => (
  <section class="card">
    {title && (
      <header>
        <div>
          <h2>{title}</h2>
          {lead && <p class="muted">{lead}</p>}
        </div>
        {action}
      </header>
    )}
    {children}
  </section>
);

export const Empty = ({ title, children }: PropsWithChildren<{ title: string }>) => (
  <section class="empty">
    <img src="/orbs/1.webp" alt="" width="72" height="72" />
    <h2>{title}</h2>
    {children}
  </section>
);

export const Orb = ({ look, size = 32 }: { look: number; size?: number }) => <img class="orb" src={`/orbs/${look + 1}.webp`} alt="" width={size} height={size} />;

export type Tone = "calm" | "active" | "waiting" | "good" | "bad";

export const Badge = ({ tone, children }: PropsWithChildren<{ tone: Tone }>) => <span class={`badge ${tone}`}>{children}</span>;

export const Segments = ({ tones, label }: { tones: Tone[]; label: string }) => (
  <span class="segments" role="img" aria-label={label}>
    {tones.map((tone) => <i class={tone} />)}
  </span>
);

export const Button = ({ action, label, icon, kind = "", confirm, values = {} }: { action: string; label: string; icon?: IconName; kind?: string; confirm?: string; values?: Record<string, string> }) => (
  <form method="post" action={action} data-confirm={confirm}>
    {Object.entries(values).map(([name, value]) => <input type="hidden" name={name} value={value} />)}
    <button class={`button ${kind}`}>
      {icon && <Icon name={icon} size={16} />}
      {label}
    </button>
  </form>
);

export const Composer = ({ action, name, placeholder, ideas = [], button, children }: PropsWithChildren<{ action: string; name: string; placeholder: string; ideas?: string[]; button: string }>) => (
  <form method="post" action={action} class="composer" data-draft={action}>
    <div class="box">
      <textarea name={name} rows={3} required maxlength={12_000} aria-label={placeholder} placeholder={placeholder} />
      <div class="bar">
        {children}
        <button class="send" aria-label={button} title={button}>
          <Icon name="arrow-up" size={20} />
        </button>
      </div>
    </div>
    {ideas.length > 0 && (
      <ul class="ideas">
        {ideas.map((idea) => (
          <li>
            <button type="button" data-idea>{idea}</button>
          </li>
        ))}
      </ul>
    )}
  </form>
);

export const Copy = ({ value, label = "Copy" }: { value: string; label?: string }) => (
  <button type="button" class="button quiet small" data-copy={value}>
    <Icon name="copy" size={16} />
    {label}
  </button>
);

export const Snippet = ({ title, value }: { title: string; value: string }) => (
  <figure class="snippet">
    <figcaption>
      {title}
      <Copy value={value} />
    </figcaption>
    <pre tabindex={0}>{value}</pre>
  </figure>
);

export const Time = ({ at }: { at: number }) => {
  const iso = new Date(at).toISOString();
  return <time datetime={iso}>{iso.slice(0, 16).replace("T", " ")}</time>;
};
