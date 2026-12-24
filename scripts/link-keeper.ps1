# Keeps Traction's public link alive.
#
# The link is a free Cloudflare quick tunnel. Cloudflare may drop one at any time, and a dropped
# tunnel never comes back by itself: the program keeps running and keeps being refused. This runs
# every few minutes, checks that the link really answers from the internet, and starts a new
# tunnel when it does not. A new tunnel has a new address, so the current one is always written
# to "Traction link.txt" on the Desktop.
#
# It only ever stops the cloudflared that lives in this folder's .tools.

$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root '.tools\cloudflared.exe'
$log = Join-Path $root '.tools\tunnel.log'
$note = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Traction link.txt'
$keep = Join-Path $root '.tools\link-keeper.log'

function Say($m) { Add-Content -Path $keep -Value ("{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) -Encoding utf8 }
function Mine { Get-Process cloudflared | Where-Object { $_.Path -eq $exe } }
function LinkNow {
  if (-not (Test-Path $log)) { return $null }
  $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -Last 1
  if ($m) { $m.Matches[0].Value } else { $null }
}
function Answers($url, $tries) {
  foreach ($i in 1..$tries) {
    try { if ((Invoke-WebRequest "$url/api/auth" -UseBasicParsing -TimeoutSec 20).StatusCode -eq 200) { return $true } } catch {}
    Start-Sleep 5
  }
  return $false
}
function WriteNote($url) {
  $text = @(
    'Traction online link',
    '',
    $url,
    '',
    ("Checked working: {0}" -f (Get-Date -Format 'dd MMM yyyy, h:mm tt')),
    '',
    'This link is temporary. If it stops working, open this file again:',
    'the laptop replaces a dead link by itself within about five minutes',
    'and writes the new one here. The laptop must be on and online.'
  )
  Set-Content -Path $note -Value $text -Encoding utf8
}

if (-not (Test-Path $exe)) { Say 'cloudflared.exe is missing'; exit 1 }

# Nothing to publish while Traction itself is down; its own task brings it back.
try { $null = Invoke-WebRequest 'http://127.0.0.1:3210/api/auth' -UseBasicParsing -TimeoutSec 10 } catch { Say 'Traction is not answering on this computer; left the link alone'; exit 0 }

$url = LinkNow
if ((Mine) -and $url -and (Answers $url 3)) {
  if (-not (Test-Path $note) -or -not (Select-String -Path $note -SimpleMatch $url -Quiet)) { WriteNote $url; Say "link noted: $url" }
  exit 0
}

# No internet at all: a new tunnel could not start either, so wait for the next run.
try { $null = Invoke-WebRequest 'https://www.cloudflare.com/cdn-cgi/trace' -UseBasicParsing -TimeoutSec 15 } catch { Say 'no internet; will try again next run'; exit 0 }

Mine | ForEach-Object { Stop-Process -Id $_.Id -Force -Confirm:$false }
Start-Sleep 2
Remove-Item $log -Force
Start-Process $exe -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:3210', '--logfile', "`"$log`"" -WindowStyle Hidden

$url = $null
foreach ($i in 1..30) { Start-Sleep 2; $url = LinkNow; if ($url) { break } }
if (-not $url) { Say 'started a tunnel but got no link'; exit 1 }
Start-Sleep 8
if (Answers $url 6) { WriteNote $url; Say "new link: $url" } else { Say "new link does not answer yet: $url" }
