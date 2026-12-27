# Shahzaib Video Downloader

Paste a video link and download the video or audio. Works with **YouTube, TikTok, Instagram, Facebook, X (Twitter), Dailymotion, SoundCloud, Reddit, Pinterest, Twitch** and 1000+ other sites, powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp).

- Choose quality: Best, 4K, 1080p, 720p, 480p, 360p… or **audio only (MP3 / M4A)**
- Website + **Chrome / Edge extension** (one click on any video page, or right-click → *Download video*)
- No signup, no ads

🎬 **Install video guide (2 min, Roman Urdu captions):** [watch on the website](https://shahzaibarshad8688-art.github.io/YouTube-Video-Downloader-BY-Shahzaib/#install) · [download MP4](web/tutorial.mp4)

> A static site (GitHub Pages) cannot download videos by itself. The browser is not allowed to fetch the video files from these sites. A small **server** does the downloading. You can run it on your own PC (free, best results) or online (Render, free plan).

## 1. Run on your Windows PC (easiest)

1. Install **Python 3.10+** from [python.org](https://www.python.org/downloads/) and tick **"Add Python to PATH"**.
2. Download this repo (green **Code** button → **Download ZIP**) and unzip it.
3. Double-click **`start.bat`**.
   On the first run it installs everything it needs (yt-dlp, ffmpeg, Deno), then opens **http://localhost:8000**.
4. Paste a link → **Download** → pick a quality.

Keep the black window open while you use it. Other phones/PCs on the same Wi-Fi can open `http://<your-PC-IP>:8000`.

## 2. Make the GitHub website work for everyone (free, from your PC)

Double-click **`go-online.bat`** and keep its window open.
It starts the server, opens a free Cloudflare tunnel (no account needed) and saves the tunnel address in `web/server.json`.
The GitHub Pages website reads that file, so anyone can open
https://shahzaibarshad8688-art.github.io/YouTube-Video-Downloader-BY-Shahzaib/ , paste a link and download. Nothing to install for them.

- The website works only while this PC is on and the window is open.
- The address changes each time you start it. The script updates GitHub by itself, and the site is ready about 1 minute later.
- Very long or 4K videos can time out through the tunnel (about 100 seconds). Short videos and normal quality work best.

## 3. Or put it online on Render (needs a card for verification)

1. Make a free account at [render.com](https://render.com) and connect your GitHub.
2. **New → Blueprint** → choose this repo. Render reads `render.yaml` and builds the `Dockerfile`.
3. After a few minutes you get a link like `https://shahzaib-video-downloader.onrender.com`. That is your downloader website.

Free plan notes: the server sleeps when unused, so the first visit takes ~1 minute. Some sites (YouTube especially) sometimes block cloud servers. Running on your own PC avoids that.

To use the GitHub Pages copy of the site with your online server, put the server address in `web/config.js`:

```js
window.DOWNLOADER_API = "https://shahzaib-video-downloader.onrender.com";
```

## Browser extension

1. Download [`web/extension.zip`](web/extension.zip) and unzip it (or use the `extension` folder from the repo ZIP).
2. Open `chrome://extensions` (or `edge://extensions`) → turn on **Developer mode** → **Load unpacked** → choose the **`extension`** folder.
3. Click the extension icon → ⚙ Settings → set the server address
   (`http://localhost:8000` if you use `start.bat`, or your Render link).
4. Open any video page and click the icon → pick a quality. Or right-click a page/link → **Download video (best quality)**.

The Chrome Web Store does not accept YouTube downloader extensions. Share the `extension` folder (zip) and people install it with **Load unpacked**.

## Settings (environment variables)

| Name | Default | What it does |
|---|---|---|
| `MAX_FILESIZE_MB` | `1024` | Biggest file the server will download |
| `MAX_CONCURRENT_DOWNLOADS` | `3` | Downloads at the same time |
| `COOKIES_FILE` | empty | Path to a `cookies.txt` (Netscape format) for videos that need a login (private Instagram/Facebook, age-restricted YouTube, Vimeo) |
| `FORCE_IPV4` | `1` | Use IPv4 (fixes very slow YouTube on some networks) |
| `ALLOWED_ORIGINS` | `*` | Websites allowed to call the API |

## What works and what doesn't

| Site | Status |
|---|---|
| YouTube (videos, Shorts) | ✅ all qualities + MP3 |
| TikTok | ✅ |
| Facebook (public videos/reels) | ✅ |
| Instagram (public reels/posts) | ✅ but Instagram often limits requests, so sometimes needs `COOKIES_FILE` |
| Dailymotion, SoundCloud | ✅ |
| Vimeo | ⚠️ Vimeo now needs a login, so set `COOKIES_FILE` |
| Private / login-only videos | ⚠️ only with `COOKIES_FILE` |

No downloader works 100% of the time: sites change often. The online server updates yt-dlp on every restart. On your PC, `start.bat` updates it each time you start it.

## Project structure

```
index.html, web/        Website (works on GitHub Pages and from the server)
server/app.py           API: /api/info, /api/download, /api/health  (FastAPI + yt-dlp)
extension/              Chrome / Edge extension (Manifest V3)
start.bat               One-click start on Windows
Dockerfile, render.yaml Online hosting
```

## Legal

Only download videos you own or have permission to use. Downloading may break a website's terms of service, and copyright still applies to downloaded content.

## Author

Built by **Shahzaib Arshad Khagga** — Software Engineer, Full-Stack Web Developer & AI Specialist.
Portfolio: https://shahzaibarshad8688-art.github.io/Shahzaib-Arshad-Khagga/

## YouTube says "confirm you're not a bot"?

YouTube sometimes blocks a home PC's internet. Fix it with a cookies file:

1. In Chrome, sign in to YouTube with a **spare Google account** (not your main one).
2. Install the extension **Get cookies.txt LOCALLY**, open youtube.com, and export the cookies.
3. Put the file (`cookies.txt` or `www.youtube.com_cookies.txt`) in this project folder, next to `start.bat`.

The server picks it up automatically on the next download. The file is in `.gitignore`, so it is never uploaded. Keep it private: it works like a password for that account.
