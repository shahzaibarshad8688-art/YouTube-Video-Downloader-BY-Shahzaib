FROM python:3.12-slim

# ffmpeg: joins HD video + audio and makes MP3.  deno: needed by yt-dlp for YouTube.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno

WORKDIR /app
COPY server/requirements.txt server/requirements.txt
RUN pip install --no-cache-dir -r server/requirements.txt

COPY server server
COPY web web
COPY index.html index.html

ENV PORT=8000
EXPOSE 8000
# Update yt-dlp on every start: websites change often and new versions fix them.
CMD pip install --no-cache-dir -q -U "yt-dlp[default,curl-cffi]" ; \
    uvicorn server.app:app --host 0.0.0.0 --port ${PORT}
