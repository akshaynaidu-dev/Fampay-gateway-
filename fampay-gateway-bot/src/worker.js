import { Bot, webhookCallback } from "grammy";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function timingSafeEqual(a = "", b = "") {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function createBot(env) {
  const bot = new Bot(env.TELEGRAM_BOT_TOKEN);

  bot.command("start", async (ctx) => {
    await ctx.reply(
      "FamPay Gateway Worker is online. Send /help or use the merchant setup flow."
    );
  });

  // Wire your existing handlers from ../lib/* here, replacing firebase-admin
  // calls with a Worker-compatible Firestore REST client using env.FIREBASE_SERVICE_ACCOUNT.
  return bot;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return json({ ok: true, service: "fampay-gateway" });
    }

    if (url.pathname === "/api/webhook") {
      if (request.method !== "POST") return json({ ok: false }, 405);

      const secretHeader = request.headers.get("x-telegram-bot-api-secret-token") || "";
      if (env.TELEGRAM_WEBHOOK_SECRET && !timingSafeEqual(secretHeader, env.TELEGRAM_WEBHOOK_SECRET)) {
        return json({ ok: false, error: "unauthorized" }, 401);
      }

      const bot = createBot(env);
      const handleUpdate = webhookCallback(bot, "std/http");
      return handleUpdate(request);
    }

    if (url.pathname === "/api/v1/confirm-webhook") {
      if (request.method !== "POST") return json({ ok: false }, 405);

      const auth = request.headers.get("authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : request.headers.get("x-webhook-secret") || "";
      if (!env.WEBHOOK_SECRET || !timingSafeEqual(token, env.WEBHOOK_SECRET)) {
        return json({ ok: false, error: "unauthorized" }, 401);
      }

      const payload = await request.json().catch(() => null);
      if (!payload) return json({ ok: false, error: "invalid_json" }, 400);

      // TODO: Persist confirmation & mark order paid via Firestore REST client.
      return json({ ok: true, received: true });
    }

    if (url.pathname === "/api/v1/order/status") {
      const orderId = url.searchParams.get("orderId");
      if (!orderId) return json({ ok: false, error: "missing_orderId" }, 400);
      return json({ ok: true, orderId, status: "pending" });
    }

    return json({ ok: false, error: "not_found" }, 404);
  },
};
