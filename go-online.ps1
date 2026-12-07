# Puts the downloader online for everyone: runs the server on this PC, opens a free
# Cloudflare tunnel to it and saves the tunnel address in web/server.json on GitHub,
# so the GitHub Pages website connects to this PC by itself.
# Keep this window open. Close it (or press Ctrl+C) to take the site offline.

$ErrorActionPreference = "Continue"
Set-Location -LiteralPath $PSScriptRoot
$Port = 8000
$Log = Join-Path $env:TEMP "video-downloader-tunnel.log"

function Write-Step($text) { Write-Host ""; Write-Host " $text" -ForegroundColor Green }

function Test-Server {
    try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://localhost:$Port/api/health").StatusCode -eq 200 } catch { $false }
}

function Save-Address($api) {
    Set-Content -LiteralPath "web\server.json" -Value ('{"api": "' + $api + '"}') -Encoding ascii
    git add web/server.json | Out-Null
    git commit -q -m "Update server address" 2>$null | Out-Null
    git pull -q --rebase 2>$null | Out-Null
    git push -q 2>$null
    if ($LASTEXITCODE -ne 0) { Write-Host " Could not push to GitHub (check internet / GitHub login)." -ForegroundColor Red; return $false }
    return $true
}

# 1. cloudflared
$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf) { $cf = @("$env:ProgramFiles\cloudflared\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1 }
if (-not $cf) {
    Write-Step "Installing Cloudflare tunnel (one time)..."
    winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements --silent | Out-Null
    $cf = @("$env:ProgramFiles\cloudflared\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $cf) { Write-Host " cloudflared install failed." -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }
}

# 2. wait for internet (important when this runs at Windows start-up)
Write-Step "Waiting for the internet..."
for ($i = 0; $i -lt 120; $i++) {
    try { Invoke-WebRequest -UseBasicParsing -Method Head -TimeoutSec 5 "https://github.com" | Out-Null; break } catch { Start-Sleep 5 }
}

# 3. latest code
Write-Step "Getting the latest version from GitHub..."
git pull -q --rebase 2>$null | Out-Null

# 4. server
if (-not (Test-Server)) {
    Write-Step "Starting the downloader server (first time takes a few minutes)..."
    $env:NO_BROWSER = "1"
    Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "`"$PSScriptRoot\start.bat`"" -WindowStyle Minimized | Out-Null
    $ok = $false
    for ($i = 0; $i -lt 180; $i++) { Start-Sleep 5; if (Test-Server) { $ok = $true; break } }
    if (-not $ok) { Write-Host " Server did not start. Run start.bat to see the error." -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }
}
Write-Step "Server is running on http://localhost:$Port"

# 5. tunnel (keeps trying until it opens)
function Open-Tunnel {
    while ($true) {
        if (Test-Path $Log) { Remove-Item $Log -Force -ErrorAction SilentlyContinue }
        $p = Start-Process -FilePath $cf -ArgumentList "tunnel", "--no-autoupdate", "--url", "http://localhost:$Port", "--logfile", "`"$Log`"" -WindowStyle Hidden -PassThru
        for ($i = 0; $i -lt 60; $i++) {
            Start-Sleep 2
            if (Test-Path $Log) {
                $m = Select-String -LiteralPath $Log -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
                if ($m) { return @{ Proc = $p; Url = $m.Matches[0].Value } }
            }
        }
        Stop-Process -Id $p.Id -ErrorAction SilentlyContinue
        Write-Host " Tunnel did not open, trying again in 30 seconds..." -ForegroundColor Yellow
        Start-Sleep 30
    }
}
Write-Step "Opening the Cloudflare tunnel..."
$t = Open-Tunnel
$tunnel = $t.Proc
$url = $t.Url

# 6. publish address
Write-Step "Saving the address on GitHub: $url"
$saved = $false
for ($i = 0; $i -lt 10 -and -not $saved; $i++) { $saved = Save-Address $url; if (-not $saved) { Start-Sleep 30 } }
if ($saved) {
    Write-Host ""
    Write-Host " ================================================================" -ForegroundColor Cyan
    Write-Host "  The website is ONLINE (ready in about 1 minute):" -ForegroundColor Cyan
    Write-Host "  https://shahzaibarshad8688-art.github.io/YouTube-Video-Downloader-BY-Shahzaib/" -ForegroundColor Cyan
    Write-Host "  Keep this window open and the PC on. Close it to go offline." -ForegroundColor Cyan
    Write-Host " ================================================================" -ForegroundColor Cyan
}

# 7. stay running; restart tunnel if it dies
try {
    while ($true) {
        Start-Sleep 30
        if ($tunnel.HasExited) {
            Write-Step "Tunnel stopped, opening a new one..."
            $t = Open-Tunnel
            $tunnel = $t.Proc
            $url = $t.Url
            if ($url) { Save-Address $url | Out-Null; Write-Host " New address: $url" }
        }
    }
} finally {
    Stop-Process -Id $tunnel.Id -ErrorAction SilentlyContinue
}
