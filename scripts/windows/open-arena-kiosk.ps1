# Abre /arena em modo kiosk (Edge ou Chrome) quando o Windows inicia.
# Uso:
#   .\open-arena-kiosk.ps1
#   .\open-arena-kiosk.ps1 -ArenaUrl "http://192.168.0.220:3000/arena"
#
# Colocar na Inicialização:
#   Win+R -> shell:startup
#   Criar atalho para:
#   powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\caminho\open-arena-kiosk.ps1"

param(
  [string]$ArenaUrl = "http://192.168.0.220:3000/arena?kiosk=1",
  [int]$MaxWaitSeconds = 180,
  [int]$RetrySeconds = 3
)

$ErrorActionPreference = "SilentlyContinue"

function Test-ArenaUp([string]$Url) {
  try {
    $uri = [Uri]$Url
    $health = "{0}://{1}:{2}/api/health" -f $uri.Scheme, $uri.Host, $uri.Port
    $r = Invoke-WebRequest -Uri $health -UseBasicParsing -TimeoutSec 3
    return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 500)
  } catch {
    return $false
  }
}

Write-Host "Aguardando servidor Arena em $ArenaUrl ..."
$deadline = (Get-Date).AddSeconds($MaxWaitSeconds)
while ((Get-Date) -lt $deadline) {
  if (Test-ArenaUp $ArenaUrl) { break }
  Start-Sleep -Seconds $RetrySeconds
}

if (-not (Test-ArenaUp $ArenaUrl)) {
  Write-Host "AVISO: /api/health nao respondeu a tempo. Abrindo mesmo assim."
}

function Find-Browser {
  $candidates = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
  )
  foreach ($p in $candidates) {
    if (Test-Path $p) { return $p }
  }
  return $null
}

$browser = Find-Browser
if (-not $browser) {
  # Fallback: protocolo padrão
  Start-Process $ArenaUrl
  exit 0
}

$isEdge = $browser -match "msedge\.exe$"
$userData = Join-Path $env:LOCALAPPDATA "ArenaControlKioskProfile"

# Fecha instancias anteriores deste perfil kiosk (evita varias janelas no boot)
Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine -like "*ArenaControlKioskProfile*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

$args = @(
  "--kiosk",
  $ArenaUrl,
  "--user-data-dir=$userData",
  "--no-first-run",
  "--disable-session-crashed-bubble",
  "--autoplay-policy=no-user-gesture-required",
  "--check-for-update-interval=31536000"
)

if ($isEdge) {
  $args += "--edge-kiosk-type=fullscreen"
}

Start-Process -FilePath $browser -ArgumentList $args
Write-Host "Arena aberta em kiosk: $ArenaUrl"
