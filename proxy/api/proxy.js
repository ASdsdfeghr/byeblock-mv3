const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Range, User-Agent",
  "Access-Control-Expose-Headers": "Content-Type, Content-Range, X-ByeBlock-Region"
};

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Strip hop-by-hop and encoding headers since Node's fetch already decompresses the body.
const STRIPPED_RESPONSE_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "upgrade",
  "set-cookie"
]);

function isAllowedTarget(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const allowed =
    host === "soundcloud.com" ||
    host.endsWith(".soundcloud.com") ||
    host === "sndcdn.com" ||
    host.endsWith(".sndcdn.com");

  return allowed ? parsed : null;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-ByeBlock-Region": process.env.VERCEL_REGION || "unknown"
    }
  });
}

async function handleProxy(request) {
  const reqUrl = new URL(request.url);
  const rawTarget = reqUrl.searchParams.get("url");

  if (!rawTarget) {
    return jsonResponse(
      { error: "Missing required 'url' query parameter." },
      400
    );
  }

  const targetUrl = isAllowedTarget(rawTarget);
  if (!targetUrl) {
    return jsonResponse(
      {
        error:
          "Forbidden target URL. Only HTTPS requests to *.soundcloud.com and *.sndcdn.com are allowed."
      },
      403
    );
  }

  // Avoid forwarding location-leaking headers (cookie, client IP, Accept-Language).
  const upstreamHeaders = new Headers();

  const authHeader = request.headers.get("authorization");
  if (authHeader) {
    upstreamHeaders.set("authorization", authHeader);
  }

  upstreamHeaders.set(
    "accept",
    request.headers.get("accept") || "application/json, text/javascript, */*; q=0.01"
  );
  upstreamHeaders.set("user-agent", DEFAULT_USER_AGENT);
  upstreamHeaders.set("accept-encoding", "identity");
  upstreamHeaders.set("origin", "https://soundcloud.com");
  upstreamHeaders.set("referer", "https://soundcloud.com/");

  try {
    const upstreamResponse = await fetch(targetUrl.toString(), {
      method: request.method === "HEAD" ? "HEAD" : "GET",
      headers: upstreamHeaders,
      redirect: "follow"
    });

    const responseHeaders = new Headers();
    upstreamResponse.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (!STRIPPED_RESPONSE_HEADERS.has(lower) && !lower.startsWith("access-control-")) {
        responseHeaders.set(key, value);
      }
    });

    for (const [key, value] of Object.entries(CORS_HEADERS)) {
      responseHeaders.set(key, value);
    }
    responseHeaders.set("Cache-Control", "no-store");
    responseHeaders.set("X-ByeBlock-Region", process.env.VERCEL_REGION || "unknown");

    const bodyBuffer =
      request.method === "HEAD" ? null : await upstreamResponse.arrayBuffer();

    if (!upstreamResponse.ok) {
      const preview = bodyBuffer
        ? new TextDecoder().decode(bodyBuffer.slice(0, 300))
        : "";
      console.error(
        `[byeblock-proxy] Upstream returned ${upstreamResponse.status} for ${targetUrl.pathname}: ${preview}`
      );
    }

    return new Response(bodyBuffer, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders
    });
  } catch (error) {
    console.error("[byeblock-proxy] Upstream request failed:", error);
    return jsonResponse(
      { error: "Failed to fetch upstream SoundCloud resource." },
      502
    );
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS
  });
}

export async function GET(request) {
  return handleProxy(request);
}

export async function HEAD(request) {
  return handleProxy(request);
}
