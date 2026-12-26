/**
 * ByeBlock Manifest V3 Service Worker.
 *
 * Manages extension settings in chrome.storage.sync and relays SoundCloud
 * api-v2/media requests through the user's configured US Vercel proxy so
 * requests are not blocked by SoundCloud's page Content-Security-Policy.
 */

const DEFAULT_SETTINGS = {
    enabled: true,
    proxyUrl: ""
};

function normalizeProxyEndpoint(rawProxyUrl) {
    if (typeof rawProxyUrl !== "string") {
        return null;
    }

    const trimmed = rawProxyUrl.trim().replace(/\/+$/, "");
    if (!trimmed) {
        return null;
    }

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }

    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return null;
    }

    if (parsed.pathname.endsWith("/api/proxy")) {
        return parsed.toString();
    }

    parsed.pathname = `${parsed.pathname.replace(/\/+$/, "")}/api/proxy`;
    return parsed.toString();
}

function isAllowedSoundCloudUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== "https:") {
            return false;
        }
        const host = parsed.hostname.toLowerCase();
        return (
            host === "soundcloud.com" ||
            host.endsWith(".soundcloud.com") ||
            host === "sndcdn.com" ||
            host.endsWith(".sndcdn.com")
        );
    } catch {
        return false;
    }
}

chrome.runtime.onInstalled.addListener(async () => {
    const existing = await chrome.storage.sync.get(["enabled", "proxyUrl"]);
    const updates = {};

    if (typeof existing.enabled !== "boolean") {
        updates.enabled = DEFAULT_SETTINGS.enabled;
    }
    if (typeof existing.proxyUrl !== "string") {
        updates.proxyUrl = DEFAULT_SETTINGS.proxyUrl;
    }

    if (Object.keys(updates).length > 0) {
        await chrome.storage.sync.set(updates);
    }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "BYEBLOCK_PROXY_FETCH") {
        return false;
    }

    (async () => {
        try {
            const { enabled, proxyUrl } = await chrome.storage.sync.get({
                enabled: DEFAULT_SETTINGS.enabled,
                proxyUrl: DEFAULT_SETTINGS.proxyUrl
            });

            if (!enabled) {
                sendResponse({ ok: false, error: "ByeBlock is disabled." });
                return;
            }

            const proxyEndpoint = normalizeProxyEndpoint(proxyUrl);
            if (!proxyEndpoint) {
                sendResponse({ ok: false, error: "Proxy URL is not configured." });
                return;
            }

            if (!isAllowedSoundCloudUrl(message.url)) {
                sendResponse({ ok: false, error: "Target URL is not an allowed SoundCloud domain." });
                return;
            }

            const requestUrl = `${proxyEndpoint}?url=${encodeURIComponent(message.url)}`;
            const forwardHeaders = new Headers();
            const allowedHeaders = ["authorization", "accept", "accept-language"];

            if (message.headers && typeof message.headers === "object") {
                for (const [key, value] of Object.entries(message.headers)) {
                    if (allowedHeaders.includes(key.toLowerCase()) && typeof value === "string") {
                        forwardHeaders.set(key, value);
                    }
                }
            }

            const response = await fetch(requestUrl, {
                method: "GET",
                headers: forwardHeaders
            });

            const body = await response.text();
            sendResponse({
                ok: response.ok,
                status: response.status,
                statusText: response.statusText,
                contentType: response.headers.get("content-type") || "application/json; charset=utf-8",
                body
            });
        } catch (error) {
            console.error("[ByeBlock] Proxy fetch failed:", error);
            sendResponse({
                ok: false,
                error: error instanceof Error ? error.message : "Proxy fetch failed."
            });
        }
    })();

    return true;
});
