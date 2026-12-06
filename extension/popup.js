(async function () {
  const $ = (id) => document.getElementById(id);
  const server = await getServer();
  let pageUrl = "";

  function say(text, err) {
    $("msg").textContent = text || "";
    $("msg").className = "msg" + (err ? " err" : "");
  }

  function fmt(s) {
    if (!s && s !== 0) return "";
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`;
  }

  $("settings").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

  async function lookup(url) {
    pageUrl = url;
    $("result").hidden = true;
    $("go").disabled = true;
    say("Getting video details…");
    try {
      const res = await fetch(server + "/api/info?url=" + encodeURIComponent(url));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Server error (" + res.status + ")");
      show(data);
      say("");
    } catch (err) {
      if (err instanceof TypeError) {
        say("Cannot reach the download server (" + server + "). Start the server or change it in Settings ⚙.", true);
      } else {
        say(err.message, true);
      }
    } finally {
      $("go").disabled = false;
    }
  }

  function show(d) {
    pageUrl = d.url || pageUrl;
    const t = $("thumb");
    t.hidden = !d.thumbnail;
    if (d.thumbnail) t.src = d.thumbnail;
    t.onerror = () => { t.hidden = true; };
    $("site").textContent = d.site || "Video";
    $("title").textContent = d.title || "Video";
    $("meta").textContent = [d.uploader, fmt(d.duration)].filter(Boolean).join(" • ");
    const box = $("options");
    box.innerHTML = "";
    d.options.forEach((o) => {
      const b = document.createElement("button");
      b.className = "opt " + o.kind;
      b.textContent = (o.kind === "audio" ? "♪ " : "⬇ ") + o.label;
      b.addEventListener("click", () => {
        chrome.downloads.download({ url: downloadUrl(server, pageUrl, o.id) });
        b.classList.add("done");
        $("dlmsg").textContent = "Preparing… the download starts by itself in a few seconds.";
      });
      box.appendChild(b);
    });
    $("dlmsg").textContent = "";
    $("result").hidden = false;
  }

  $("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const u = $("url").value.trim();
    if (u) lookup(u);
  });

  // Start with the current tab's address
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && isWebUrl(tab.url)) {
    $("url").value = tab.url;
    lookup(tab.url);
  } else {
    say("Open a video page, or paste a video link above.");
  }
})();
