"""
Shahzaib Video Downloader - server

Paste a video link from YouTube, TikTok, Instagram, Facebook, X/Twitter and
1000+ other sites (everything yt-dlp supports) and get the video or audio file.

Run:  python -m uvicorn server.app:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import ipaddress
import html
import os
import re
import shutil
import socket
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

import yt_dlp
from fastapi import FastAPI, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.background import BackgroundTask

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"

# ---- Settings (environment variables) ----
MAX_FILESIZE_MB = int(os.getenv("MAX_FILESIZE_MB", "1024"))
MAX_CONCURRENT = int(os.getenv("MAX_CONCURRENT_DOWNLOADS", "3"))
COOKIES_FILE = os.getenv("COOKIES_FILE", "").strip()
# Drop a YouTube cookies file in the project folder and it is used automatically
# (helps when YouTube says "confirm you're not a bot"). Never commit it.
COOKIE_NAMES = ("cookies.txt", "www.youtube.com_cookies.txt", "youtube.com_cookies.txt")


def _cookie_file():
    if COOKIES_FILE and Path(COOKIES_FILE).is_file():
        return COOKIES_FILE
    for n in COOKIE_NAMES:
        if (ROOT / n).is_file():
            return str(ROOT / n)
    return None
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
FORCE_IPV4 = os.getenv("FORCE_IPV4", "1") != "0"   # many networks hang on IPv6
HAS_FFMPEG = shutil.which("ffmpeg") is not None
# YouTube needs a JavaScript runtime for its player checks: use whichever is installed.
JS_RUNTIMES = {name: {} for name in ("deno", "node", "bun") if shutil.which(name)}

_slots = threading.BoundedSemaphore(MAX_CONCURRENT)

app = FastAPI(title="Shahzaib Video Downloader", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


# ---------------------------------------------------------------- helpers
def _check_url(url: str) -> str:
    """Allow only public http(s) links (blocks localhost / private network addresses)."""
    url = (url or "").strip()
    if not url:
        raise HTTPException(400, "Please paste a video link.")
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    parsed = urlparse(url)
    host = parsed.hostname
    if parsed.scheme not in ("http", "https") or not host:
        raise HTTPException(400, "This does not look like a valid link.")
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        raise HTTPException(400, "Could not reach this website. Check the link.")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global:
            raise HTTPException(400, "This link is not allowed.")
    return url


def _base_opts() -> dict:
    opts = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        "playlist_items": "1",
        "socket_timeout": 30,
        "retries": 3,
        "geo_bypass": True,
        "http_headers": {"Accept-Language": "en-US,en;q=0.9"},
    }
    if FORCE_IPV4:
        opts["source_address"] = "0.0.0.0"
    if JS_RUNTIMES:
        opts["js_runtimes"] = JS_RUNTIMES
    cf = _cookie_file()
    if cf:
        opts["cookiefile"] = cf
    return opts


_TRANSIENT = ("timed out", "connection", "ssl", "curl:", "reset by peer", "temporarily", "502", "503", "504",
              "not a bot", "incomplete data")


def _with_retry(fn, attempts: int = 3):
    """Run fn(); try again when the failure looks like a short network problem."""
    for i in range(attempts):
        try:
            return fn()
        except yt_dlp.utils.DownloadError as e:
            low = str(e).lower()
            if i == attempts - 1 or not any(t in low for t in _TRANSIENT):
                raise
            time.sleep(2 * (i + 1))


def _friendly_error(err: Exception) -> str:
    msg = re.sub(r"\x1b\[[0-9;]*m", "", str(err))
    low = msg.lower()
    if "unsupported url" in low:
        return "This website or link is not supported."
    if "not a bot" in low or "confirm you" in low:
        return ("YouTube is busy on the website right now. Use the free Android app for YouTube: "
                "it downloads on your own phone and works anytime.")
    if "private" in low or "login" in low or "sign in" in low or "cookies" in low:
        return "This video is private or age-restricted, so it can't be downloaded here. Try the Android app."
    if "ip address is blocked" in low or "blocked in your country" in low or "geo restrict" in low or "geo-restrict" in low:
        return "This video is blocked for the server's location. Try another video or run the server in your own country."
    if ("not available" in low or "unavailable" in low or "removed" in low
            or "not found" in low or "404" in low):
        return "This video is not available (removed, private or blocked in this country)."
    if "max-filesize" in low or "larger than max" in low or "file is larger" in low:
        return f"This file is bigger than the {MAX_FILESIZE_MB} MB limit."
    if "429" in low or "too many requests" in low or "rate" in low:
        return "The website is limiting requests right now. Please try again in a few minutes."
    return "Could not get this video. The link may be wrong, or the website blocked the request."


def _unwrap(info: dict) -> dict:
    """If yt-dlp returned a playlist/carousel, use its first entry."""
    if info.get("_type") in ("playlist", "multi_video") and info.get("entries"):
        for entry in info["entries"]:
            if entry:
                return entry
    return info


def _options_for(info: dict) -> list[dict]:
    formats = info.get("formats") or [info]
    heights_any: set[int] = set()
    heights_progressive: set[int] = set()
    has_audio = False
    for f in formats:
        v = f.get("vcodec")
        a = f.get("acodec")
        # quality = the shorter side, so a vertical 1080x1920 TikTok counts as 1080p
        w, h = f.get("width"), f.get("height")
        if w and h:
            h = min(int(w), int(h))
        if a and a != "none":
            has_audio = True
        if v and v != "none" and h:
            heights_any.add(int(h))
            if a and a != "none":
                heights_progressive.add(int(h))
    heights = heights_any if HAS_FFMPEG else heights_progressive
    nice = [2160, 1440, 1080, 720, 480, 360, 240, 144]
    picked = []
    for target in nice:
        cand = [h for h in heights if h <= target and h > target * 0.6]
        if cand:
            picked.append(target)
    options = [{"id": "best", "label": "Best quality", "kind": "video"}]
    for h in picked:
        label = {2160: "4K (2160p)", 1440: "2K (1440p)"}.get(h, f"{h}p")
        options.append({"id": f"v{h}", "label": label, "kind": "video"})
    if has_audio or not heights_any:
        if HAS_FFMPEG:
            options.append({"id": "mp3", "label": "Audio MP3", "kind": "audio"})
        options.append({"id": "m4a", "label": "Audio M4A", "kind": "audio"})
    return options


def _format_for(q: str) -> tuple[dict, str]:
    """yt-dlp options for a quality choice, plus the expected file kind."""
    if q == "mp3":
        if not HAS_FFMPEG:
            raise HTTPException(400, "MP3 needs ffmpeg on the server. Choose M4A instead.")
        return ({"format": "ba/b",
                 "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3",
                                     "preferredquality": "192"}]}, "audio")
    if q == "m4a":
        return ({"format": "ba[ext=m4a]/ba/b"}, "audio")
    m = re.fullmatch(r"v(\d{3,4})", q or "")
    # "res" in yt-dlp is the shorter side; "res:720" picks the best quality up to 720p
    res = f"res:{int(m.group(1))}" if m else "res"
    # Prefer H.264 + AAC in MP4 so the file plays on every phone, TV and old PC.
    sort = [res, "vcodec:h264", "acodec:aac", "ext:mp4:m4a"]
    if HAS_FFMPEG:
        return ({"format": "bv*+ba/b", "merge_output_format": "mp4", "format_sort": sort}, "video")
    return ({"format": "b", "format_sort": sort}, "video")


def _clean_title(title: str) -> str:
    """Remove counters like '119 reactions · 1.4K shares | ' that Facebook/Instagram put in titles."""
    title = (title or "").strip()
    title = re.sub(r"^(?:[\d.,]+[KkMmBb]?\s+(?:views?|reactions?|likes?|comments?|shares?)\s*[·•,]?\s*)+\|\s*", "", title)
    return title or "video"


def _safe_name(title: str, ext: str) -> str:
    title = re.sub(r'[\\/:*?"<>|\r\n\t]+', " ", _clean_title(title)).strip(" .") or "video"
    return f"{title[:90].strip()}.{ext}"


# ---------------------------------------------------------------- API
@app.get("/api/health")
def health():
    return {"ok": True, "ffmpeg": HAS_FFMPEG, "js_runtimes": list(JS_RUNTIMES),
            "yt_dlp": yt_dlp.version.__version__}


@app.get("/api/info")
async def info(url: str = Query(..., max_length=2048)):
    url = await run_in_threadpool(_check_url, url)

    def work():
        with yt_dlp.YoutubeDL(_base_opts()) as ydl:
            return ydl.extract_info(url, download=False)

    try:
        data = _unwrap(await run_in_threadpool(_with_retry, work))
    except yt_dlp.utils.DownloadError as e:
        raise HTTPException(422, _friendly_error(e))
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(500, _friendly_error(e))

    thumb = data.get("thumbnail")
    if not thumb and data.get("thumbnails"):
        thumb = data["thumbnails"][-1].get("url")
    return {
        "title": _clean_title(data.get("title")) if data.get("title") else "Video",
        "thumbnail": thumb,
        "duration": data.get("duration"),
        "uploader": data.get("uploader") or data.get("channel") or "",
        "site": data.get("extractor_key") or data.get("extractor") or "",
        "url": data.get("webpage_url") or url,
        "options": _options_for(data),
    }


@app.get("/api/download")
async def download(url: str = Query(..., max_length=2048), q: str = Query("best", max_length=10)):
    url = await run_in_threadpool(_check_url, url)
    fmt_opts, _kind = _format_for(q)

    if not _slots.acquire(blocking=False):
        raise HTTPException(429, "The server is busy with other downloads. Please try again in a minute.")

    tmp = tempfile.mkdtemp(prefix="vd_")

    def cleanup():
        shutil.rmtree(tmp, ignore_errors=True)

    def work():
        opts = _base_opts()
        opts.update(fmt_opts)
        opts.update({
            "outtmpl": os.path.join(tmp, "%(id)s.%(ext)s"),
            "max_filesize": MAX_FILESIZE_MB * 1024 * 1024,
            "concurrent_fragment_downloads": 4,
        })
        with yt_dlp.YoutubeDL(opts) as ydl:
            data = _unwrap(ydl.extract_info(url, download=True))
        files = [p for p in Path(tmp).iterdir() if p.is_file() and not p.name.endswith((".part", ".ytdl"))]
        if not files:
            raise yt_dlp.utils.DownloadError("file is larger than max-filesize or nothing was downloaded")
        best = max(files, key=lambda p: p.stat().st_size)
        return data, best

    try:
        data, path = await run_in_threadpool(_with_retry, work)
    except yt_dlp.utils.DownloadError as e:
        cleanup()
        raise HTTPException(422, _friendly_error(e))
    except HTTPException:
        cleanup()
        raise
    except Exception as e:  # noqa: BLE001
        cleanup()
        raise HTTPException(500, _friendly_error(e))
    finally:
        _slots.release()

    ext = path.suffix.lstrip(".") or "mp4"
    return FileResponse(
        path,
        filename=_safe_name(data.get("title"), ext),
        media_type="application/octet-stream",
        background=BackgroundTask(cleanup),
    )


# ---------------------------------------------------------------- background jobs
# Big or long videos take minutes to prepare. Tunnels and proxies (Cloudflare) cut a request
# that gives no answer for ~100 s, so the website starts a job, checks its progress, and
# downloads the finished file with a separate, instant request.
JOB_TTL = 30 * 60          # finished files are kept 30 minutes
MAX_JOBS = 50
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


def _sweep_jobs() -> None:
    now = time.time()
    with _jobs_lock:
        for jid, job in list(_jobs.items()):
            if job["state"] in ("done", "error") and now - job["updated"] > JOB_TTL:
                shutil.rmtree(job["tmp"], ignore_errors=True)
                _jobs.pop(jid, None)


def _run_job(job: dict) -> None:
    fmt_opts, _kind = _format_for(job["q"])

    def hook(d):
        if d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            done = d.get("downloaded_bytes") or 0
            job["state"] = "downloading"
            # several parts (video + audio) are downloaded one after another
            job["progress"] = int(done * 100 / total) if total else None
            job["updated"] = time.time()
        elif d.get("status") == "finished":
            job["state"] = "processing"
            job["updated"] = time.time()

    def work():
        opts = _base_opts()
        opts.update(fmt_opts)
        opts.update({
            "outtmpl": os.path.join(job["tmp"], "%(id)s.%(ext)s"),
            "max_filesize": MAX_FILESIZE_MB * 1024 * 1024,
            "concurrent_fragment_downloads": 4,
            "progress_hooks": [hook],
            "postprocessor_hooks": [lambda d: job.update(state="processing", updated=time.time())],
        })
        with yt_dlp.YoutubeDL(opts) as ydl:
            data = _unwrap(ydl.extract_info(job["url"], download=True))
        files = [p for p in Path(job["tmp"]).iterdir() if p.is_file() and not p.name.endswith((".part", ".ytdl"))]
        if not files:
            raise yt_dlp.utils.DownloadError("file is larger than max-filesize or nothing was downloaded")
        return data, max(files, key=lambda p: p.stat().st_size)

    with _slots:   # waits in line when other downloads are running
        job["state"] = "starting"
        job["updated"] = time.time()
        try:
            data, path = _with_retry(work)
            ext = path.suffix.lstrip(".") or "mp4"
            job.update(state="done", path=str(path), filename=_safe_name(data.get("title"), ext),
                       size=path.stat().st_size, progress=100, updated=time.time())
        except Exception as e:  # noqa: BLE001
            shutil.rmtree(job["tmp"], ignore_errors=True)
            job.update(state="error", error=_friendly_error(e), updated=time.time())


def _job_view(jid: str, job: dict) -> dict:
    out = {"id": jid, "state": job["state"], "progress": job.get("progress")}
    if job["state"] == "done":
        out.update(filename=job["filename"], size=job["size"], file=f"/api/file/{jid}")
    if job["state"] == "error":
        out["error"] = job["error"]
    return out


@app.get("/api/prepare")
async def prepare(url: str = Query(..., max_length=2048), q: str = Query("best", max_length=10)):
    url = await run_in_threadpool(_check_url, url)
    _format_for(q)  # validates q
    _sweep_jobs()
    with _jobs_lock:
        for jid, job in _jobs.items():   # same video + quality already running or ready
            if job["url"] == url and job["q"] == q and job["state"] != "error":
                return _job_view(jid, job)
        if sum(1 for j in _jobs.values() if j["state"] not in ("done", "error")) >= MAX_JOBS:
            raise HTTPException(429, "The server is very busy. Please try again in a few minutes.")
        jid = os.urandom(9).hex()
        job = {"url": url, "q": q, "state": "queued", "progress": None,
               "tmp": tempfile.mkdtemp(prefix="vd_"), "updated": time.time()}
        _jobs[jid] = job
    threading.Thread(target=_run_job, args=(job,), daemon=True).start()
    return _job_view(jid, job)


@app.get("/api/job/{jid}")
async def job_status(jid: str):
    job = _jobs.get(jid)
    if not job:
        raise HTTPException(404, "This download has expired. Please start it again.")
    return _job_view(jid, job)


@app.get("/api/file/{jid}")
async def job_file(jid: str):
    job = _jobs.get(jid)
    if not job or job["state"] != "done" or not Path(job.get("path", "")).is_file():
        raise HTTPException(404, "This download has expired. Please start it again.")
    job["updated"] = time.time()
    return FileResponse(job["path"], filename=job["filename"], media_type="application/octet-stream")


@app.exception_handler(HTTPException)
async def http_error(request, exc: HTTPException):
    # A download link opened in the browser shows a readable page instead of JSON.
    if request.url.path.startswith(("/api/download", "/api/file")) and "text/html" in request.headers.get("accept", ""):
        msg = html.escape(str(exc.detail))
        page = (
            '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            "<title>Download failed</title></head>"
            '<body style="font:16px/1.5 system-ui,sans-serif;background:#f7f8f7;color:#1f2937;display:grid;place-items:center;min-height:90vh;margin:0">'
            '<div style="max-width:520px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px;text-align:center">'
            '<h2 style="margin:0 0 8px;color:#dc2626">Download failed</h2>'
            f"<p>{msg}</p><p>Please go back and try again, or pick another quality.</p>"
            '<a href="javascript:history.back()" style="display:inline-block;background:#22c55e;color:#fff;font-weight:700;'
            'text-decoration:none;padding:10px 20px;border-radius:6px">&larr; Go back</a></div></body></html>'
        )
        return HTMLResponse(page, status_code=exc.status_code)
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


# ---------------------------------------------------------------- website
@app.get("/", include_in_schema=False)
def home():
    return FileResponse(ROOT / "index.html")


app.mount("/web", StaticFiles(directory=WEB_DIR), name="web")
