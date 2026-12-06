// Shared helpers for the popup, options page and background worker.
const DEFAULT_SERVER = "http://localhost:8000";

async function getServer() {
  const { server } = await chrome.storage.sync.get({ server: DEFAULT_SERVER });
  return String(server || DEFAULT_SERVER).trim().replace(/\/+$/, "");
}

function downloadUrl(server, pageUrl, quality) {
  return server + "/api/download?url=" + encodeURIComponent(pageUrl) + "&q=" + encodeURIComponent(quality || "best");
}

function isWebUrl(u) {
  return /^https?:\/\//i.test(u || "");
}
