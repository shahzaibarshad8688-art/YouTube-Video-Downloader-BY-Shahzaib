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
  // 1) Own server (this PC via go-online.bat, address in web/server.json): all sites incl. YouTube, all qualities.
  // 2) When it is off: free public download servers (window.FREE_APIS): TikTok, Instagram, Facebook, X and more.
  const dot = $("status");
  const onPages = /github\.io$/.test(location.hostname);
  let serverOk = false;
  function setStatus(on, text) { dot.className = "status " + (on ? "on" : "off"); dot.querySelector("em").textContent = text; }
  setStatus(false, "Connecting…");
  const ready = (!API && onPages
    ? fetch("web/server.json?t=" + Date.now(), { cache: "no-store" }).then((r) => r.json())
        .then((j) => { API = String((j && j.api) || "").replace(/\/+$/, ""); }).catch(() => {})
    : Promise.resolve()
  ).then(async () => {
    if (onPages && !API) return;
    if (new URLSearchParams(location.search).get("mode") === "free") return;   // test free mode
    for (let i = 0; i < 2 && !serverOk; i++) {
      try {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
        const r = await fetch(API + "/api/health", { signal: ctl.signal }); clearTimeout(t);
        serverOk = r.ok;
      } catch (e) { /* offline */ }
    }
  }).then(() => {
    setStatus(true, serverOk ? "Online" : "Online (free mode)");
    if (!serverOk && onPages && new URLSearchParams(location.search).get("mode") !== "free") recheck();
  });

  // In free mode keep looking for the PC server (it may be starting or have a new address).
  function recheck() {
    setTimeout(async () => {
      try {
        const j = await (await fetch("web/server.json?t=" + Date.now(), { cache: "no-store" })).json();
        const base = String((j && j.api) || "").replace(/\/+$/, "");
        if (base) {
          const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
          const r = await fetch(base + "/api/health", { signal: ctl.signal }); clearTimeout(t);
          if (r.ok) { API = base; serverOk = true; setStatus(true, "Online"); return; }
        }
      } catch (e) { /* still offline */ }
      recheck();
    }, 30000);
  }

  $("paste").addEventListener("click", async () => {
    try { input.value = (await navigator.clipboard.readText()).trim(); input.focus(); }
    catch (e) { say("Press Ctrl+V (or long-press) in the box to paste."); }
  });

  // ---- ?url= quick link
  const pre = new URLSearchParams(location.search).get("url");
  if (pre) { input.value = pre; ready.then(() => form.requestSubmit()); }

  const SITES = { "youtube.com": "YouTube", "youtu.be": "YouTube", "tiktok.com": "TikTok", "instagram.com": "Instagram",
    "facebook.com": "Facebook", "fb.watch": "Facebook", "x.com": "X", "twitter.com": "X", "pinterest.com": "Pinterest", "pin.it": "Pinterest",
    "reddit.com": "Reddit", "soundcloud.com": "SoundCloud", "dailymotion.com": "Dailymotion", "vimeo.com": "Vimeo", "twitch.tv": "Twitch",
    "snapchat.com": "Snapchat", "bilibili.com": "Bilibili", "tumblr.com": "Tumblr", "streamable.com": "Streamable", "loom.com": "Loom" };
  function siteOf(url) {
    let h;
    try { h = new URL(/^https?:\/\//i.test(url) ? url : "https://" + url).hostname.toLowerCase(); } catch (e) { return null; }
    if (!h.includes(".")) return null;
    const key = Object.keys(SITES).find((k) => h === k || h.endsWith("." + k));
    return key ? SITES[key] : h.replace(/^www\./, "");
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    await ready;
    const url = input.value.trim();
    if (!url) return;
    $("result").hidden = true;
    if (!serverOk) { showFree(url); return; }
    go.disabled = true; go.textContent = "Searching…";
    say("Getting video details…");
    try {
      const info = await api("/api/info?url=" + encodeURIComponent(url));
      current = { url: info.url || url, info, free: false };
      show(info);
      say("");
    } catch (err) {
      say(err.message || "Something went wrong.", "err");
    } finally {
      go.disabled = false; go.textContent = "Download";
    }
  });

  // ---- free mode (public servers, no info lookup)
  function showFree(url) {
    const site = siteOf(url);
    if (!site) { say("This does not look like a link. Copy the video link and paste it here.", "err"); return; }
    if (site === "YouTube") {
      say("YouTube on the website needs the main server, which is offline right now. For YouTube use the free Android app (button below) — it works anytime. TikTok, Instagram, Facebook and X links work here now.", "err");
      return;
    }
    say("");
    current = { url, free: true, site };
    show({
      site, title: "Your " + site + " video is ready", uploader: "Free download server", thumbnail: "",
      options: [{ id: "auto", kind: "video", label: "Best quality" }, { id: "mp3", kind: "audio", label: "MP3" }],
    });
  }

  async function freeLink(url, audio) {
    const list = (window.FREE_APIS || []).map((s) => String(s).replace(/\/+$/, ""));
    let lastErr = "";
    for (const base of list) {
      try {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
        const r = await fetch(base + "/", {
          method: "POST", signal: ctl.signal,
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify(audio ? { url, downloadMode: "audio", audioFormat: "mp3" } : { url, videoQuality: "1080" }),
        });
        clearTimeout(t);
        const j = await r.json();
        if (j.status === "tunnel") return { url: j.url };
        if (j.status === "redirect") return { url: j.url, name: j.filename, direct: true };
        if (j.status === "picker" && j.picker && j.picker.length) {
          if (audio && j.audio) return { url: j.audio, name: j.audioFilename, direct: true };
          const v = j.picker.find((p) => p.type === "video") || j.picker[0];
          return { url: v.url, direct: true };
        }
        lastErr = (j.error && j.error.code) || j.status || "";
      } catch (e) { lastErr = lastErr || "network"; }
    }
    if (/tiktok\.com/i.test(url)) {   // extra TikTok fallback
      try {
        const j = await (await fetch("https://www.tikwm.com/api/?hd=1&url=" + encodeURIComponent(url))).json();
        if (j && j.code === 0 && j.data) {
          const u = audio ? j.data.music : (j.data.hdplay || j.data.play);
          if (u) return { url: /^https?:/.test(u) ? u : "https://www.tikwm.com" + u, name: "tiktok." + (audio ? "mp3" : "mp4"), direct: true };
        }
      } catch (e) { /* ignore */ }
    }
    if (/login|private|age/.test(lastErr)) throw new Error("This video is private or needs a login, so it can't be downloaded.");
    if (/empty|unsupported|link/.test(lastErr)) throw new Error("No video found at this link. Check that the post has a video and is public.");
    throw new Error("The free download server could not be reached. If you use an ad-blocker, pause it for this site, then try again in a minute.");
  }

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

  function clickLink(href) {
    const a = document.createElement("a");
    a.href = href; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }

  // Files served straight from a site's CDN would open in a new page, so fetch them and save as a file.
  async function saveBlob(url, name) {
    try {
      const r = await fetch(url);
      if (!r.ok) return false;
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return true;
    } catch (e) { return false; }
  }

  async function startDownload(opt, btn) {
    btn.classList.add("done"); btn.textContent = "Preparing…"; btn.disabled = true;
    const done = () => setTimeout(() => { btn.textContent = "Download"; btn.disabled = false; }, 6000);
    if (!current.free) {
      // The server prepares the file in the background; we check progress, then download it.
      const msg = $("dlmsg");
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      try {
        let job = await api("/api/prepare?url=" + encodeURIComponent(current.url) + "&q=" + encodeURIComponent(opt.id));
        let fails = 0;
        while (job.state !== "done") {
          if (job.state === "error") throw new Error(job.error || "Download failed.");
          const pct = typeof job.progress === "number" ? " " + job.progress + "%" : "";
          msg.textContent = job.state === "queued" ? "Waiting in line… other downloads are running."
            : job.state === "processing" ? "Almost ready… joining video and audio."
            : "Preparing your file…" + pct + " (long or HD videos take a few minutes). Keep this page open.";
          btn.textContent = job.state === "downloading" && pct ? pct.trim() : "Preparing…";
          await sleep(2000);
          try { job = await api("/api/job/" + job.id); fails = 0; }
          catch (e) { if (++fails > 5) throw e; }
        }
        clickLink(API + job.file);
        msg.textContent = "Download started: " + job.filename + (job.size ? " (" + (job.size / 1048576).toFixed(1) + " MB)" : "");
      } catch (err) {
        msg.textContent = "";
        say(err.message || "Download failed.", "err");
      }
      btn.textContent = "Download"; btn.disabled = false;
      return;
    }
    $("dlmsg").textContent = "Getting the file from the free server…";
    try {
      const f = await freeLink(current.url, opt.kind === "audio");
      if (f.direct && await saveBlob(f.url, f.name || (current.site.toLowerCase() + (opt.kind === "audio" ? ".mp3" : ".mp4")))) { /* saved */ }
      else clickLink(f.url);
      $("dlmsg").textContent = "Download started. If the video opens in a new page instead, right-click (or long-press) it and choose Save video.";
    } catch (err) {
      $("dlmsg").textContent = "";
      say(err.message, "err");
    }
    done();
  }
})();
