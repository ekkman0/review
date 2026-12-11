// chess-review-proxy — narrow CORS proxy for review.ekkman.xyz
// Only fetches a single Chess.com game by id from Chess.com's callback
// endpoint and returns the move list + PGN headers as JSON.
// It is NOT an open proxy: no arbitrary URLs, game ids are validated,
// and CORS is locked to https://review.ekkman.xyz.

const ALLOWED_ORIGIN = "https://review.ekkman.xyz";

function corsHeaders(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin === ALLOWED_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = ALLOWED_ORIGIN;
  }
  return headers;
}

function json(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? "public, max-age=60" : "no-store",
      ...corsHeaders(request),
    },
  });
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== ALLOWED_ORIGIN) {
      return json(request, { error: "Origin not allowed" }, 403);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (request.method !== "GET") {
      return json(request, { error: "Method not allowed" }, 405);
    }

    const url = new URL(request.url);
    if (url.pathname === "/") {
      return json(request, { ok: true, service: "chess-review-proxy" });
    }

    const match = url.pathname.match(/^\/game\/(live|daily)\/(\d{6,15})$/);
    if (!match) {
      return json(request, { error: "Not found. Use /game/live/<id> or /game/daily/<id>." }, 404);
    }
    const [, type, id] = match;
    const typesToTry = type === "live" ? ["live", "daily"] : ["daily", "live"];

    for (const t of typesToTry) {
      let res;
      try {
        res = await fetch(`https://www.chess.com/callback/${t}/game/${id}`, {
          headers: {
            "Accept": "application/json",
            "User-Agent": "Mozilla/5.0 (compatible; review.ekkman.xyz chess coach)",
          },
          cf: { cacheTtl: 60, cacheEverything: true },
        });
      } catch (e) {
        continue;
      }
      if (!res.ok) continue;
      let data;
      try {
        data = await res.json();
      } catch (e) {
        continue;
      }
      const game = data && data.game;
      if (!game || typeof game.moveList !== "string" || !game.moveList) continue;
      return json(request, {
        id,
        type: t,
        moveList: game.moveList,
        pgnHeaders: game.pgnHeaders || {},
        isFinished: !!game.isFinished,
        resultMessage: game.resultMessage || "",
      });
    }

    return json(request, { error: "Game not found on Chess.com. Check the link and try again." }, 404);
  },
};
