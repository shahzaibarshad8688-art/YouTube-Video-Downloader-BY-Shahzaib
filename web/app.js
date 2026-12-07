(function () {
  let API = String(window.DOWNLOADER_API || "").replace(/\/+$/, "");
  const $ = (id) => document.getElementById(id);
  const form = $("form"), input = $("url"), go = $("go");
  let current = null;

  // ---- Tools (each one only changes the heading, hint and which format is highlighted)
  const TOOLS = [
    { id: "", name: "All websites", ic: "ALL", color: "#16a34a", h1: "Online Video Downloader", hint: "Paste the video link here" },
    { id: "youtube", name: "YouTube", ic: "YT", color: "#ef4444", h1: "YouTube Video Downloader", hint: "Paste the YouTube link (youtube.com/watch… or youtu.be/…)" },
    { id: "youtube-mp4", name: "YouTube MP4", ic: "MP4", color: "#dc2626", h1: "YouTube to MP4 Downloader", hint: "Paste the YouTube link", prefer: "video" },
    { id: "youtube-shorts", name: "YouTube Shorts", ic: "SH", color: "#f43f5e", h1: "YouTube Shorts Downloader", hint: "Paste the Shorts link (youtube.com/shorts/…)" },
    { id: "youtube-mp3", name: "YouTube MP3", ic: "MP3", color: "#7c3aed", h1: "YouTube to MP3 Converter", hint: "Paste the YouTube link to save the audio", prefer: "mp3" },
    { id: "tiktok", name: "TikTok", ic: "TT", color: "#111827", h1: "TikTok Video Downloader", hint: "Paste the TikTok link" },
    { id: "instagram", name: "Instagram", ic: "IG", color: "#db2777", h1: "Instagram Reels & Video Downloader", hint: "Paste the Instagram reel or post link" },
    { id: "facebook", name: "Facebook", ic: "FB", color: "#2563eb", h1: "Facebook Video Downloader", hint: "Paste the Facebook video or reel link" },
    { id: "twitter", name: "X / Twitter", ic: "X", color: "#0f172a", h1: "X (Twitter) Video Downloader", hint: "Paste the post link (x.com/…/status/…)" },
    { id: "pinterest", name: "Pinterest", ic: "PIN", color: "#e11d48", h1: "Pinterest Video Downloader", hint: "Paste the Pinterest pin link" },
    { id: "dailymotion", name: "Dailymotion", ic: "DM", color: "#0ea5e9", h1: "Dailymotion Video Downloader", hint: "Paste the Dailymotion link" },
    { id: "soundcloud", name: "SoundCloud MP3", ic: "SC", color: "#f97316", h1: "SoundCloud to MP3 Downloader", hint: "Paste the SoundCloud track link", prefer: "mp3" },
  ];
  let tool = TOOLS[0];

  const list = $("toolList");
  TOOLS.forEach((t) => {
    const a = document.createElement("a");
    a.className = "tool";
    a.href = "#" + (t.id || "tools");
    a.dataset.id = t.id;
    a.innerHTML = `<span class="ic" style="background:${t.color}">${t.ic}</span><span></span>`;
    a.lastChild.textContent = t.name;
    a.addEventListener("click", (e) => { e.preventDefault(); setTool(t.id, true); });
    list.appendChild(a);
  });

  function setTool(id, scroll) {
    tool = TOOLS.find((t) => t.id === id) || TOOLS[0];
    $("h1").textContent = tool.h1;
    $("crumb").textContent = tool.h1;
    input.placeholder = tool.hint;
    document.title = tool.h1 + " — Free, HD & MP3 | Shahzaib Downloader";
    list.querySelectorAll(".tool").forEach((el) => el.classList.toggle("active", el.dataset.id === tool.id));
    if (tool.id) history.replaceState(null, "", "#" + tool.id);
    else if (/^#[a-z-]+$/.test(location.hash) && TOOLS.some((t) => "#" + t.id === location.hash)) history.replaceState(null, "", location.pathname + location.search);
    if (current) show(current.info);
    if (scroll) { window.scrollTo({ top: 0, behavior: "smooth" }); input.focus({ preventScroll: true }); }
  }
  const fromHash = location.hash.slice(1);
  if (TOOLS.some((t) => t.id && t.id === fromHash)) setTool(fromHash, false);

  // ---- helpers
  function say(text, type) { const m = $("msg"); m.textContent = text || ""; m.className = "msg" + (type ? " " + type : ""); }
  function fmtDuration(s) {
    if (!s && s !== 0) return "";
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60, p = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
  }
  async function api(path) {
    const res = await fetch(API + path);
    let data = null;
    try { data = await res.json(); } catch (e) { /* not json */ }
    if (!res.ok) throw new Error((data && data.error) || "Server error (" + res.status + ")");
    return data;
  }

  // ---- server status
  const dot = $("status");
  // On GitHub Pages the server address is read from web/server.json (written by go-online.bat)
  const onPages = /github\.io$/.test(location.hostname);
  let onPagesWithoutServer = false;
  function setStatus(on, text) { dot.className = "status " + (on ? "on" : "off"); dot.querySelector("em").textContent = text; }
  function checkServer(tries) {
    api("/api/health").then(() => { setStatus(true, "Online"); $("offline").hidden = true; })
      .catch(() => {
        setStatus(false, tries > 0 ? "Connecting…" : "Server offline");
        if (tries > 0) setTimeout(() => checkServer(tries - 1), 5000); else $("offline").hidden = false;
      });
  }
  const ready = (!API && onPages
    ? fetch("web/server.json?t=" + Date.now(), { cache: "no-store" }).then((r) => r.json())
        .then((j) => { API = String((j && j.api) || "").replace(/\/+$/, ""); }).catch(() => {})
    : Promise.resolve()
  ).then(() => {
    if (onPages && !API) { onPagesWithoutServer = true; setStatus(false, "Server offline"); $("offline").hidden = false; }
    else checkServer(6);
  });

  $("paste").addEventListener("click", async () => {
    try { input.value = (await navigator.clipboard.readText()).trim(); input.focus(); }
    catch (e) { say("Press Ctrl+V (or long-press) in the box to paste."); }
  });

  // ---- ?url= quick link
  const pre = new URLSearchParams(location.search).get("url");
  if (pre) { input.value = pre; ready.then(() => form.requestSubmit()); }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    await ready;
    const url = input.value.trim();
    if (!url) return;
    if (onPagesWithoutServer) {
      say("The download server is offline right now. Please try again a bit later.", "err");
      return;
    }
    $("result").hidden = true;
    go.disabled = true; go.textContent = "Searching…";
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
    if (info.thumbnail) { thumb.src = info.thumbnail; thumb.hidden = false; } else thumb.hidden = true;
    thumb.onerror = () => { thumb.hidden = true; };
    $("site").textContent = info.site || "Video";
    $("title").textContent = info.title || "Video";
    $("meta").textContent = [info.uploader, fmtDuration(info.duration)].filter(Boolean).join(" • ");

    const rows = $("rows");
    rows.innerHTML = "";
    const preferred = tool.prefer === "mp3" ? "mp3" : (info.options.find((o) => o.kind === "video") || {}).id;
    let opts = info.options.slice();
    if (tool.prefer === "mp3") opts.sort((a, b) => (a.kind === "audio" ? -1 : 0) - (b.kind === "audio" ? -1 : 0));
    opts.forEach((o) => {
      const tr = document.createElement("tr");
      if (o.id === preferred) tr.className = "hl";
      const type = o.kind === "audio" ? (o.id === "mp3" ? "MP3" : "M4A") : "MP4";
      tr.innerHTML = `<td class="type ${o.kind}"></td><td></td><td><button class="dl" type="button">Download</button></td>`;
      tr.children[0].textContent = type;
      tr.children[1].textContent = o.kind === "audio" ? o.label.replace(/^Audio\s*/, "") + " audio" : o.label;
      tr.querySelector("button").addEventListener("click", (ev) => startDownload(o, ev.currentTarget));
      rows.appendChild(tr);
    });
    $("dlmsg").textContent = "";
    $("result").hidden = false;
    $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function startDownload(opt, btn) {
    const link = API + "/api/download?url=" + encodeURIComponent(current.url) + "&q=" + encodeURIComponent(opt.id);
    const a = document.createElement("a");
    a.href = link; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    btn.classList.add("done"); btn.textContent = "Preparing…";
    setTimeout(() => { btn.textContent = "Download"; }, 8000);
    $("dlmsg").textContent = "Preparing your file… the download starts by itself in a few seconds (long or HD videos take longer). Keep this page open.";
  }
})();
