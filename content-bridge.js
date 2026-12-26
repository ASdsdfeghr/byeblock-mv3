/**
 * ByeBlock ISOLATED-world content script bridge.
 *
 * Syncs chrome.storage.sync settings into the MAIN-world byeblock.js script
 * and relays proxy requests through the MV3 background service worker.
 */
(function () {
    const BRIDGE_SOURCE = "byeblock-bridge";
    const PAGE_SOURCE = "byeblock-page";

    let currentConfig = {
        enabled: true,
        proxyUrl: ""
    };

    function broadcastConfig() {
        window.postMessage(
            {
                source: BRIDGE_SOURCE,
                type: "BYEBLOCK_CONFIG",
                config: currentConfig
            },
            window.location.origin
        );
    }

    chrome.storage.sync.get({ enabled: true, proxyUrl: "" }, (items) => {
        if (chrome.runtime.lastError) {
            return;
        }
        currentConfig = {
            enabled: Boolean(items.enabled),
            proxyUrl: typeof items.proxyUrl === "string" ? items.proxyUrl.trim() : ""
        };
        broadcastConfig();
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "sync") {
            return;
        }
        if (changes.enabled) {
            currentConfig.enabled = Boolean(changes.enabled.newValue);
        }
        if (changes.proxyUrl) {
            currentConfig.proxyUrl =
                typeof changes.proxyUrl.newValue === "string"
                    ? changes.proxyUrl.newValue.trim()
                    : "";
        }
        broadcastConfig();
    });

    window.addEventListener("message", (event) => {
        if (event.source !== window || !event.data || event.data.source !== PAGE_SOURCE) {
            return;
        }

        const { type, requestId, url, headers } = event.data;

        if (type === "BYEBLOCK_REQUEST_CONFIG") {
            broadcastConfig();
            return;
        }

        if (type === "BYEBLOCK_PROXY_FETCH" && requestId && url) {
            chrome.runtime.sendMessage(
                {
                    type: "BYEBLOCK_PROXY_FETCH",
                    url,
                    headers: headers || {}
                },
                (result) => {
                    const lastError = chrome.runtime.lastError;
                    window.postMessage(
                        {
                            source: BRIDGE_SOURCE,
                            type: "BYEBLOCK_PROXY_RESPONSE",
                            requestId,
                            result: lastError
                                ? { ok: false, error: lastError.message }
                                : result || { ok: false, error: "Empty response from background worker." }
                        },
                        window.location.origin
                    );
                }
            );
        }
    });
}());
