// Worker «weather»: погода И курс валют ОДНОВРЕМЕННО (Promise.all, как в ДЗ 8)
//
// Адреса:
//   GET /      страница из public/index.html (её отдаёт Cloudflare, код ниже не нужен)
//   GET /api   JSON: { city, weather, rates, updatedAt }
//
// Оба API бесплатные и без ключа:
//   погода — Open-Meteo        https://open-meteo.com
//   валюты — ExchangeRate-API  https://open.er-api.com

interface WeatherResponse {
  current: {
    time: string;
    temperature_2m: number;
    wind_speed_10m: number;
    weather_code: number;
  };
}

interface CurrencyResponse {
  result: "success" | "error";
  time_last_update_utc: string;
  rates: Record<string, number>;
}

const CITY = { name: "Астана", latitude: 51.1694, longitude: 71.4491 };
const CURRENCIES = ["USD", "EUR", "RUB", "CNY"];

const WEATHER_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${CITY.latitude}&longitude=${CITY.longitude}` +
  `&current=temperature_2m,wind_speed_10m,weather_code&timezone=auto`;
const CURRENCY_URL = "https://open.er-api.com/v6/latest/USD";

const WEATHER_TEXT: Record<number, string> = {
  0: "ясно",
  1: "почти ясно",
  2: "переменная облачность",
  3: "пасмурно",
  45: "туман",
  48: "изморозь",
  51: "лёгкая морось",
  53: "морось",
  55: "сильная морось",
  61: "небольшой дождь",
  63: "дождь",
  65: "сильный дождь",
  71: "небольшой снег",
  73: "снег",
  75: "сильный снег",
  77: "снежная крупа",
  80: "небольшой ливень",
  81: "ливень",
  82: "сильный ливень",
  85: "снегопад",
  86: "сильный снегопад",
  95: "гроза",
  96: "гроза с градом",
  99: "сильная гроза с градом",
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${new URL(url).hostname} ответил ${response.status}`);
  }
  return (await response.json()) as T;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}

async function getWeatherAndRates(): Promise<unknown> {
  // Promise.all: оба запроса уходят СРАЗУ и идут параллельно.
  // Ждём, пока придут ОБА. Если упадёт хотя бы один — упадёт весь Promise.all.
  const [weather, currency] = await Promise.all([
    getJson<WeatherResponse>(WEATHER_URL),
    getJson<CurrencyResponse>(CURRENCY_URL),
  ]);

  if (currency.result !== "success") {
    throw new Error("API валют вернул ошибку");
  }
  const kztPerUsd = currency.rates["KZT"];
  if (kztPerUsd === undefined) {
    throw new Error("в ответе нет курса тенге (KZT)");
  }

  // Сколько тенге стоит 1 единица каждой валюты
  const rates: Record<string, number> = {};
  for (const code of CURRENCIES) {
    const perUsd = currency.rates[code];
    if (perUsd !== undefined) {
      rates[code] = Math.round((kztPerUsd / perUsd) * 100) / 100;
    }
  }

  const now = weather.current;
  return {
    city: CITY.name,
    weather: {
      time: now.time,
      temperature: now.temperature_2m,
      wind: now.wind_speed_10m,
      description: WEATHER_TEXT[now.weather_code] ?? `код погоды ${now.weather_code}`,
    },
    rates,
    ratesUpdatedAt: currency.time_last_update_utc,
  };
}

export default {
  async fetch(request): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/api") {
      try {
        return json(await getWeatherAndRates());
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return json({ error: `Не получилось получить данные: ${message}` }, 502);
      }
    }

    return json({ error: "Такого адреса нет. Попробуйте / или /api" }, 404);
  },
} satisfies ExportedHandler<Env>;
