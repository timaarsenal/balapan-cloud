// Worker «my-bot»: Балапан-бот на webhook.
//
// Раньше бот жил на компьютере и сам спрашивал Telegram «есть новые сообщения?» (getUpdates).
// Теперь наоборот: Telegram САМ присылает каждое сообщение на адрес этого Worker (webhook).
//
// Адреса:
//   GET  /         проверка: Worker жив, секрет BOT_TOKEN добавлен?
//   GET  /setup    один раз подключает webhook: «присылай сообщения на мой адрес /webhook»
//   POST /webhook  сюда Telegram присылает сообщения
//
// Токена в коде нет: секрет BOT_TOKEN добавляется в dash.cloudflare.com.

import { DurableObject } from "cloudflare:workers";
import { callTelegram, configure, errorText, handleUpdate, type ChatState, type Timer, type TgUpdate, type TgUser } from "./bot.ts";

// ===== Хранилище одного чата (Durable Object) =====
// На каждый чат — свой объект: возраст, прогресс, квиз и будильник таймера.

export class ChatStore extends DurableObject<Env> {
  load(): Promise<ChatState | undefined> {
    return this.ctx.storage.get<ChatState>("state");
  }

  async save(state: ChatState): Promise<void> {
    await this.ctx.storage.put("state", state);
  }

  async startTimer(timer: Timer): Promise<void> {
    await this.ctx.storage.put("timer", timer);
    await this.ctx.storage.setAlarm(Date.now() + timer.minutes * 60_000);
  }

  // Cloudflare сам вызовет этот метод, когда сработает будильник
  async alarm(): Promise<void> {
    const timer = await this.ctx.storage.get<Timer>("timer");
    const token = this.env.BOT_TOKEN?.trim();
    if (!timer || !token) {
      return;
    }
    await this.ctx.storage.delete("timer");
    await callTelegram(token, "sendMessage", {
      chat_id: timer.chatId,
      text: `⏰ ${timer.minutes} мин прошло! Как прошло «${timer.title}»?`,
      reply_markup: { inline_keyboard: [[{ text: "✅ Сделали", callback_data: `done:${timer.activityId}` }]] },
    });
  }
}

// ===== Защита webhook =====
// Telegram присылает пароль в заголовке X-Telegram-Bot-Api-Secret-Token.
// Пароль вычисляется из токена (SHA-256), поэтому второй секрет не нужен, а по паролю токен не узнать.

async function webhookSecret(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`my-bot webhook:${token}`));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function isFromTelegram(request: Request, token: string): Promise<boolean> {
  const received = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
  if (!received) {
    return false;
  }
  const encoder = new TextEncoder();
  const expected = encoder.encode(await webhookSecret(token));
  const actual = encoder.encode(received);
  return actual.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(actual, expected);
}

// Адрес webhook берётся из адреса самого Worker, поэтому повторный /setup безвреден
async function setup(token: string, origin: string): Promise<Response> {
  const url = `${origin}/webhook`;
  try {
    await callTelegram(token, "setWebhook", {
      url,
      secret_token: await webhookSecret(token),
      allowed_updates: ["message", "callback_query"],
    });
    const me = await callTelegram<TgUser>(token, "getMe");
    return text(`Webhook подключён: ${url}\nНапишите боту @${me.username ?? me.first_name} команду /start`);
  } catch (error) {
    // В тексте ошибки нет токена: callTelegram показывает только описание от Telegram
    return text(`Не получилось подключить webhook: ${errorText(error)}. Проверьте секрет BOT_TOKEN.`, 502);
  }
}

function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname, origin } = new URL(request.url);
    const token = env.BOT_TOKEN?.trim(); // trim — на случай пробела, скопированного вместе с токеном

    if (request.method === "GET" && pathname === "/") {
      return text(token ? "my-bot работает. Секрет BOT_TOKEN добавлен." : "my-bot работает. Секрет BOT_TOKEN ещё не добавлен.");
    }

    const isSetup = request.method === "GET" && pathname === "/setup";
    const isWebhook = request.method === "POST" && pathname === "/webhook";
    if (!isSetup && !isWebhook) {
      return text("Not found", 404);
    }
    if (!token) {
      return text("Секрет BOT_TOKEN ещё не добавлен в dash.cloudflare.com.", 503);
    }
    if (isSetup) {
      return setup(token, origin);
    }

    if (!(await isFromTelegram(request, token))) {
      return text("Unauthorized", 401);
    }

    const update = await request.json<TgUpdate>();
    configure(token, env.CHATS);
    // Отвечаем Telegram «ok» сразу, а сообщение обрабатываем после ответа (waitUntil).
    // Иначе Telegram ждал бы, пока бот сходит за погодой и занятиями.
    ctx.waitUntil(
      handleUpdate(update).catch((error: unknown) => {
        console.error("Ошибка обработки:", errorText(error));
      }),
    );
    return text("ok");
  },
} satisfies ExportedHandler<Env>;
