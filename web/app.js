(function () {
  const API = String(window.DOWNLOADER_API || "").replace(/\/+$/, "");
  const $ = (id) => document.getElementById(id);
  const form = $("form"), input = $("url"), go = $("go"), msg = $("msg");
  let current = null;

  function say(text, type) {
    msg.textContent = text || "";
    msg.className = "msg" + (type ? " " + type : "");
  }

  function fmtDuration(s) {
    if (!s && s !== 0) return "";
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  }

  async function api(path) {
    const res = await fetch(API + path);
    let data = null;
    try { data = await res.json(); } catch (e) { /* not json */ }
    if (!res.ok) throw new Error((data && data.error) || "Server error (" + res.status + ")");
    return data;
  }

  // Server status dot
  const dot = $("status");
  const onPagesWithoutServer = !API && /github\.io$/.test(location.hostname);
  if (onPagesWithoutServer) {
    dot.className = "status off";
    dot.title = "Server not connected";
    $("offline").hidden = false;
  } else {
    api("/api/health").then(() => { dot.className = "status on"; dot.title = "Server online"; })
      .catch(() => { dot.className = "status off"; dot.title = "Server offline"; });
  }

  $("paste").addEventListener("click", async () => {
    try { input.value = (await navigator.clipboard.readText()).trim(); input.focus(); }
    catch (e) { say("Press Ctrl+V (or long-press) in the box to paste.", ""); }
  });

  // Pre-fill from ?url= (used by the browser extension and share links)
  const pre = new URLSearchParams(location.search).get("url");
  if (pre) { input.value = pre; setTimeout(() => form.requestSubmit(), 50); }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = input.value.trim();
    if (!url) return;
    if (onPagesWithoutServer) {
      say("This page has no download server yet. Install the app on your PC (video below) — it is free.", "err");
      document.getElementById("install").scrollIntoView({ behavior: "smooth" });
      return;
    }
    $("result").hidden = true;
    go.disabled = true; go.textContent = "Fetching…";
    say("Getting video details…");
    try {
      const info = await api("/api/info?url=" + encodeURIComponent(url));
      current = { url: info.url || url, info };
      show(info);
      say("");
    } catch (err) {
      say(err.message || "Something went wrong.", "err");
    } finally {
      go.disabled = false; go.textContent = "Download";
    }
  });

  function show(info) {
    const thumb = $("thumb");
    if (info.thumbnail) { thumb.src = info.thumbnail; thumb.hidden = false; }
    else { thumb.hidden = true; }
    thumb.onerror = () => { thumb.hidden = true; };
    $("site").textContent = info.site || "Video";
    $("title").textContent = info.title || "Video";
    $("meta").textContent = [info.uploader, fmtDuration(info.duration)].filter(Boolean).join(" • ");
    const box = $("options");
    box.innerHTML = "";
    info.options.forEach((o) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "opt " + o.kind;
      b.textContent = (o.kind === "audio" ? "♪ " : "⬇ ") + o.label;
      b.addEventListener("click", () => startDownload(o, b));
      box.appendChild(b);
    });
    $("dlmsg").textContent = "";
    $("result").hidden = false;
    $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function startDownload(opt, btn) {
    const link = API + "/api/download?url=" + encodeURIComponent(current.url) + "&q=" + encodeURIComponent(opt.id);
    const a = document.createElement("a");
    a.href = link;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    btn.classList.add("done");
    $("dlmsg").textContent = "Preparing your file… the download starts by itself in a few seconds (long or HD videos take longer). Keep this page open.";
  }
})();
