const enabledToggle = document.getElementById("enabledToggle");
const proxyUrlInput = document.getElementById("proxyUrlInput");
const settingsForm = document.getElementById("settingsForm");
const statusBadge = document.getElementById("statusBadge");
const feedback = document.getElementById("feedback");

function setFeedback(message, isError = false) {
    feedback.textContent = message;
    feedback.className = isError ? "feedback feedback-error" : "feedback feedback-ok";
}

function updateBadge(enabled, proxyUrl) {
    if (!enabled) {
        statusBadge.textContent = "Disabled";
        statusBadge.className = "badge badge-muted";
    } else if (!proxyUrl) {
        statusBadge.textContent = "Set Proxy";
        statusBadge.className = "badge badge-warn";
    } else {
        statusBadge.textContent = "Active";
        statusBadge.className = "badge badge-active";
    }
}

function normalizeBaseProxyUrl(rawValue) {
    const trimmed = rawValue.trim().replace(/\/+$/, "");
    if (!trimmed) {
        return "";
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

    parsed.pathname = parsed.pathname.replace(/\/api\/proxy\/?$/, "").replace(/\/+$/, "");
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/+$/, "");
}

chrome.storage.sync.get({ enabled: true, proxyUrl: "" }, (items) => {
    const enabled = Boolean(items.enabled);
    const proxyUrl = typeof items.proxyUrl === "string" ? items.proxyUrl : "";
    enabledToggle.checked = enabled;
    proxyUrlInput.value = proxyUrl;
    updateBadge(enabled, proxyUrl);
});

enabledToggle.addEventListener("change", () => {
    const enabled = enabledToggle.checked;
    chrome.storage.sync.set({ enabled }, () => {
        updateBadge(enabled, proxyUrlInput.value.trim());
        setFeedback(enabled ? "ByeBlock enabled." : "ByeBlock disabled.");
    });
});

settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const normalized = normalizeBaseProxyUrl(proxyUrlInput.value);

    if (normalized === null) {
        setFeedback("Enter a valid https:// Vercel proxy URL.", true);
        return;
    }

    const enabled = enabledToggle.checked;
    proxyUrlInput.value = normalized;

    chrome.storage.sync.set({ enabled, proxyUrl: normalized }, () => {
        updateBadge(enabled, normalized);
        setFeedback(normalized ? "Proxy URL saved." : "Proxy URL cleared.");
    });
});
