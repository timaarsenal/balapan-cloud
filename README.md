# Балапан в облаке (ДЗ: Cloudflare Workers)

Два Worker'а, каждый в своей папке. Cloudflare сам публикует их при каждом push в `main`.

| Папка | Worker | Что делает |
|---|---|---|
| `weather/` | `weather` | `GET /api` — погода и курс валют одновременно (`Promise.all`); `GET /` — страница с «Загружаю…» и обработкой ошибок |
| `my-bot/` | `my-bot` | Telegram-бот Балапан: Telegram сам присылает сообщения на адрес Worker (webhook) |

## Токен бота

Токен **не хранится в репозитории**. Он добавлен секретом `BOT_TOKEN` в
dash.cloudflare.com → Workers & Pages → `my-bot` → Settings → Variables and Secrets.

## Проверка типов

```sh
cd weather   # или my-bot
npm install
npm run check
```
