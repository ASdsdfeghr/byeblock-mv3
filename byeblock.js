/**
 * ByeBlock MAIN-world interceptor for modern SoundCloud (api-v2.soundcloud.com).
 * Original extension by Jari Zwarts (2016); modernized for MV3 + api-v2.
 */
(function () {
    if (window.__byeblockInitialized) {
        return;
    }
    window.__byeblockInitialized = true;

    const BRIDGE_SOURCE = "byeblock-bridge";
    const PAGE_SOURCE = "byeblock-page";
    const API_V2_HOST = "api-v2.soundcloud.com";
    const MEDIA_TRACK_REGEX = /\/media\/soundcloud:tracks:(\d+)\//i;

    const config = {
        enabled: true,
        proxyUrl: ""
    };

    const unblockedTrackIds = new Set();
    const pendingProxyRequests = new Map();
    let requestCounter = 0;

    console.log("--- ByeBlock (MV3) ---");

    window.addEventListener("message", (event) => {
        if (event.source !== window || !event.data || event.data.source !== BRIDGE_SOURCE) {
            return;
        }

        if (event.data.type === "BYEBLOCK_CONFIG" && event.data.config) {
            config.enabled = Boolean(event.data.config.enabled);
            config.proxyUrl =
                typeof event.data.config.proxyUrl === "string"
                    ? event.data.config.proxyUrl.trim()
                    : "";
            return;
        }

        if (event.data.type === "BYEBLOCK_PROXY_RESPONSE" && event.data.requestId) {
            const resolver = pendingProxyRequests.get(event.data.requestId);
            if (resolver) {
                pendingProxyRequests.delete(event.data.requestId);
                resolver(event.data.result);
            }
        }
    });

    window.postMessage(
        {
            source: PAGE_SOURCE,
            type: "BYEBLOCK_REQUEST_CONFIG"
        },
        window.location.origin
    );

    function isProxyReady() {
        return config.enabled && Boolean(config.proxyUrl);
    }

    function parseApiV2Url(rawUrl) {
        try {
            const parsed = new URL(rawUrl, window.location.origin);
            if (parsed.protocol === "https:" && parsed.hostname.toLowerCase() === API_V2_HOST) {
                return parsed;
            }
        } catch {
            // Ignore invalid URLs.
        }
        return null;
    }

    function getMediaTrackId(parsedUrl) {
        const match = parsedUrl.pathname.match(MEDIA_TRACK_REGEX);
        return match ? match[1] : null;
    }

    function normalizeHeaders(headersInit) {
        const result = {};
        if (!headersInit) {
            return result;
        }

        if (headersInit instanceof Headers) {
            headersInit.forEach((value, key) => {
                result[key] = value;
            });
        } else if (Array.isArray(headersInit)) {
            for (const pair of headersInit) {
                if (Array.isArray(pair) && pair.length >= 2) {
                    result[pair[0]] = pair[1];
                }
            }
        } else if (typeof headersInit === "object") {
            for (const [key, value] of Object.entries(headersInit)) {
                if (typeof value === "string") {
                    result[key] = value;
                }
            }
        }

        return result;
    }

    function proxyFetch(url, headers) {
        return new Promise((resolve) => {
            const requestId = `bb_${Date.now()}_${++requestCounter}`;
            const timeoutId = setTimeout(() => {
                if (pendingProxyRequests.has(requestId)) {
                    pendingProxyRequests.delete(requestId);
                    resolve({ ok: false, error: "Proxy request timed out." });
                }
            }, 15000);

            pendingProxyRequests.set(requestId, (result) => {
                clearTimeout(timeoutId);
                resolve(result);
            });

            window.postMessage(
                {
                    source: PAGE_SOURCE,
                    type: "BYEBLOCK_PROXY_FETCH",
                    requestId,
                    url,
                    headers: normalizeHeaders(headers)
                },
                window.location.origin
            );
        });
    }

    function isTrackBlocked(obj) {
        if (!obj || typeof obj !== "object") {
            return false;
        }

        if (obj.policy === "BLOCK") {
            return true;
        }

        if (obj.policy === "SNIP" && obj.blocked === true) {
            return true;
        }

        return false;
    }

    function collectBlockedTrackIds(node, ids = new Set(), depth = 0) {
        if (!node || typeof node !== "object" || depth > 8) {
            return ids;
        }

        if (Array.isArray(node)) {
            for (const item of node) {
                collectBlockedTrackIds(item, ids, depth + 1);
            }
            return ids;
        }

        if (isTrackBlocked(node) && (typeof node.id === "number" || typeof node.id === "string")) {
            ids.add(String(node.id));
        }

        for (const key of ["collection", "tracks", "track", "origin", "items"]) {
            if (node[key] && typeof node[key] === "object") {
                collectBlockedTrackIds(node[key], ids, depth + 1);
            }
        }

        return ids;
    }

    function recordUnblockedTracks(node, previouslyBlockedIds, depth = 0) {
        if (!node || typeof node !== "object" || depth > 8) {
            return;
        }

        if (Array.isArray(node)) {
            for (const item of node) {
                recordUnblockedTracks(item, previouslyBlockedIds, depth + 1);
            }
            return;
        }

        if (
            (typeof node.id === "number" || typeof node.id === "string") &&
            previouslyBlockedIds.has(String(node.id)) &&
            node.policy !== "BLOCK"
        ) {
            unblockedTrackIds.add(String(node.id));
        }

        for (const key of ["collection", "tracks", "track", "origin", "items"]) {
            if (node[key] && typeof node[key] === "object") {
                recordUnblockedTracks(node[key], previouslyBlockedIds, depth + 1);
            }
        }
    }

    function buildFetchResponse(proxied) {
        return new Response(proxied.body, {
            status: proxied.status || 200,
            statusText: proxied.statusText || "OK",
            headers: {
                "Content-Type": proxied.contentType || "application/json; charset=utf-8"
            }
        });
    }

    function warnBadProxyResponse(proxied) {
        const status =
            proxied && typeof proxied.status === "number"
                ? proxied.status
                : "NETWORK_ERROR";
        const bodyPreview =
            proxied && typeof proxied.body === "string" && proxied.body.length > 0
                ? proxied.body.slice(0, 300)
                : String((proxied && proxied.error) || "<empty body>");
        console.warn("[ByeBlock] Proxy returned bad response:", status, bodyPreview);
    }

    function isExpectedSoundCloudShape(parsed, expectedKind, originalPayload) {
        if (!parsed || typeof parsed !== "object") {
            return false;
        }

        // Reject proxy-generated error payloads.
        if (typeof parsed.error === "string" && Object.keys(parsed).length === 1) {
            return false;
        }

        if (expectedKind === "stream") {
            return typeof parsed.url === "string" && parsed.url.length > 0;
        }

        if (Array.isArray(originalPayload)) {
            return Array.isArray(parsed);
        }

        if (Array.isArray(parsed)) {
            return false;
        }

        if (originalPayload && typeof originalPayload === "object") {
            if (Array.isArray(originalPayload.collection) && !Array.isArray(parsed.collection)) {
                return false;
            }
            if (Array.isArray(originalPayload.tracks) && !Array.isArray(parsed.tracks)) {
                return false;
            }
            if (
                (typeof originalPayload.id === "number" || typeof originalPayload.id === "string") &&
                typeof parsed.id !== "number" &&
                typeof parsed.id !== "string"
            ) {
                return false;
            }
        }

        return Object.keys(parsed).length > 0;
    }

    function validateProxiedJson(proxied, expectedKind, originalPayload) {
        if (
            !proxied ||
            !proxied.ok ||
            typeof proxied.status !== "number" ||
            proxied.status < 200 ||
            proxied.status >= 300 ||
            typeof proxied.body !== "string" ||
            proxied.body.trim().length === 0
        ) {
            warnBadProxyResponse(proxied);
            return null;
        }

        let parsed;
        try {
            parsed = JSON.parse(proxied.body);
        } catch {
            warnBadProxyResponse(proxied);
            return null;
        }

        if (!isExpectedSoundCloudShape(parsed, expectedKind, originalPayload)) {
            warnBadProxyResponse(proxied);
            return null;
        }

        return parsed;
    }

    const originalFetch = window.fetch.bind(window);

    async function byeblockFetch(input, init) {
        if (!isProxyReady()) {
            return originalFetch(input, init);
        }

        const isRequestObj = input instanceof Request;
        const method = ((init && init.method) || (isRequestObj ? input.method : "GET")).toUpperCase();
        if (method !== "GET") {
            return originalFetch(input, init);
        }

        const rawUrl = isRequestObj ? input.url : String(input);
        const parsedUrl = parseApiV2Url(rawUrl);
        if (!parsedUrl) {
            return originalFetch(input, init);
        }

        const headers = Object.assign(
            {},
            isRequestObj ? normalizeHeaders(input.headers) : {},
            init && init.headers ? normalizeHeaders(init.headers) : {}
        );

        const mediaTrackId = getMediaTrackId(parsedUrl);

        // Route HLS/progressive stream URL resolution through the US proxy for unblocked tracks.
        if (mediaTrackId) {
            if (unblockedTrackIds.has(mediaTrackId)) {
                const proxied = await proxyFetch(parsedUrl.toString(), headers);
                const validStream = validateProxiedJson(proxied, "stream");
                if (validStream) {
                    console.log("[ByeBlock] Resolved stream URL via proxy for track", mediaTrackId);
                    return buildFetchResponse(proxied);
                }
            }

            const directResponse = await originalFetch(input, init);
            if (directResponse.status === 403 || directResponse.status === 404) {
                const proxied = await proxyFetch(parsedUrl.toString(), headers);
                const validStream = validateProxiedJson(proxied, "stream");
                if (validStream) {
                    unblockedTrackIds.add(mediaTrackId);
                    console.log("[ByeBlock] Recovered stream URL via proxy for track", mediaTrackId);
                    return buildFetchResponse(proxied);
                }
            }
            return directResponse;
        }

        // For track/playlist/resolve metadata, run direct first and only proxy if geoblocked tracks appear.
        const directResponse = await originalFetch(input, init);
        const contentType = directResponse.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
            return directResponse;
        }

        let payload;
        try {
            payload = await directResponse.clone().json();
        } catch {
            return directResponse;
        }

        const blockedIds = collectBlockedTrackIds(payload);
        if (blockedIds.size === 0) {
            return directResponse;
        }

        console.log(
            "[ByeBlock] Detected geoblocked track(s):",
            Array.from(blockedIds).join(", "),
            "— re-fetching via US proxy..."
        );

        const proxied = await proxyFetch(parsedUrl.toString(), headers);
        const proxiedJson = validateProxiedJson(proxied, "metadata", payload);
        if (!proxiedJson) {
            return directResponse;
        }

        recordUnblockedTracks(proxiedJson, blockedIds);
        return buildFetchResponse(proxied);
    }

    window.fetch = byeblockFetch;

    // Also wrap XMLHttpRequest for SoundCloud api-v2 GET requests.
    const OriginalXHR = window.XMLHttpRequest;
    const originalOpen = OriginalXHR.prototype.open;
    const originalSetRequestHeader = OriginalXHR.prototype.setRequestHeader;
    const originalSend = OriginalXHR.prototype.send;
    const originalAbort = OriginalXHR.prototype.abort;

    OriginalXHR.prototype.open = function (method, url, async) {
        this._bbMethod = typeof method === "string" ? method.toUpperCase() : "GET";
        this._bbUrl = typeof url === "string" ? url : String(url);
        this._bbAsync = async !== false;
        this._bbHeaders = {};
        this._bbAbortController = null;
        return originalOpen.apply(this, arguments);
    };

    OriginalXHR.prototype.setRequestHeader = function (name, value) {
        if (this._bbHeaders && typeof name === "string" && typeof value === "string") {
            this._bbHeaders[name] = value;
        }
        return originalSetRequestHeader.apply(this, arguments);
    };

    OriginalXHR.prototype.abort = function () {
        if (this._bbAbortController) {
            this._bbAbortController.abort();
            this._bbAbortController = null;
        }
        return originalAbort.apply(this, arguments);
    };

    OriginalXHR.prototype.send = function () {
        const parsedUrl = this._bbUrl ? parseApiV2Url(this._bbUrl) : null;
        const canIntercept =
            isProxyReady() &&
            this._bbMethod === "GET" &&
            this._bbAsync &&
            parsedUrl &&
            (this.responseType === "" || this.responseType === "text" || this.responseType === "json");

        if (!canIntercept) {
            return originalSend.apply(this, arguments);
        }

        const xhr = this;
        const controller = new AbortController();
        xhr._bbAbortController = controller;

        byeblockFetch(parsedUrl.toString(), {
            method: "GET",
            headers: xhr._bbHeaders,
            credentials: xhr.withCredentials ? "include" : "same-origin",
            signal: controller.signal
        })
            .then(async (response) => {
                const text = await response.text();
                const contentType = response.headers.get("content-type") || "application/json; charset=utf-8";
                let parsedResponse = text;

                if (xhr.responseType === "json") {
                    try {
                        parsedResponse = JSON.parse(text);
                    } catch {
                        parsedResponse = null;
                    }
                }

                Object.defineProperties(xhr, {
                    readyState: { configurable: true, value: 4 },
                    status: { configurable: true, value: response.status },
                    statusText: { configurable: true, value: response.statusText || "OK" },
                    responseURL: { configurable: true, value: parsedUrl.toString() },
                    responseText: { configurable: true, value: text },
                    response: { configurable: true, value: parsedResponse }
                });

                xhr.getResponseHeader = function (headerName) {
                    if (typeof headerName === "string" && headerName.toLowerCase() === "content-type") {
                        return contentType;
                    }
                    return response.headers.get(headerName);
                };

                xhr.getAllResponseHeaders = function () {
                    return `content-type: ${contentType}\r\n`;
                };

                xhr.dispatchEvent(new Event("readystatechange"));
                xhr.dispatchEvent(new ProgressEvent("load"));
                xhr.dispatchEvent(new ProgressEvent("loadend"));
            })
            .catch((error) => {
                if (error && error.name === "AbortError") {
                    xhr.dispatchEvent(new ProgressEvent("abort"));
                    xhr.dispatchEvent(new ProgressEvent("loadend"));
                    return;
                }
                xhr.dispatchEvent(new ProgressEvent("error"));
                xhr.dispatchEvent(new ProgressEvent("loadend"));
            });
    };
}());
