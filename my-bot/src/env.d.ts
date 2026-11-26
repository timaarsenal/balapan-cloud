// Секрет из dash.cloudflare.com (Settings → Variables and Secrets).
// В wrangler.jsonc его нет, поэтому `wrangler types` о нём не знает — описываем сами.
// Знак ? — сразу после первой публикации секрета ещё нет.
interface Env {
  BOT_TOKEN?: string;
}

declare namespace Cloudflare {
  interface Env {
    BOT_TOKEN?: string;
  }
}
