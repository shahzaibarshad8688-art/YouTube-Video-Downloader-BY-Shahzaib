(async function () {
  const input = document.getElementById("server");
  const status = document.getElementById("status");
  input.value = await getServer();

  document.getElementById("save").addEventListener("click", async () => {
    const value = input.value.trim().replace(/\/+$/, "") || DEFAULT_SERVER;
    if (!isWebUrl(value)) { status.textContent = "Address must start with http:// or https://"; status.className = "err"; return; }
    await chrome.storage.sync.set({ server: value });
    status.textContent = "Saved. Testing…"; status.className = "";
    try {
      const res = await fetch(value + "/api/health");
      if (!res.ok) throw new Error();
      status.textContent = "✓ Server is online"; status.className = "ok";
    } catch (e) {
      status.textContent = "Saved, but the server is not reachable right now."; status.className = "err";
    }
  });
})();
