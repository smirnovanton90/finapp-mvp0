# Локальный запуск Финатика на Windows:
#   - в Docker поднимается только PostgreSQL (docker-compose.yml + docker-compose.override.yml)
#   - backend и frontend запускаются локально в отдельных окнах терминала
#
# Использование:
#   .\start-local.ps1          — поднять БД и открыть терминалы backend/frontend
#   .\start-local.ps1 down     — остановить БД (данные сохраняются)
#   .\start-local.ps1 logs     — логи БД
#   .\start-local.ps1 status   — статус контейнера БД
#   .\start-local.ps1 reset    — удалить volume БД и поднять всё заново
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('up', 'down', 'logs', 'status', 'reset')]
    [string]$Action = 'up'
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location -LiteralPath $root

$backendDir = Join-Path $root 'backend'
$frontendDir = Join-Path $root 'frontend'

function Find-Docker {
    $cmd = Get-Command docker -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidates = @(
        (Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'),
        (Join-Path $env:LOCALAPPDATA 'Docker\Docker\resources\bin\docker.exe')
    )
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) {
            $env:PATH = (Split-Path -Parent $candidate) + ';' + $env:PATH
            return $candidate
        }
    }
    return $null
}

function Test-DockerDaemon {
    param([string]$DockerExe)
    & $DockerExe info *> $null
    return ($LASTEXITCODE -eq 0)
}

function Start-DockerDesktop {
    $candidates = @(
        (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'),
        (Join-Path $env:LOCALAPPDATA 'Docker\Docker\Docker Desktop.exe')
    )
    $exe = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $exe) { return }

    Write-Host 'Docker Engine не запущен — запускаю Docker Desktop...'
    Start-Process -FilePath $exe | Out-Null
}

function Test-PortListening {
    param([int]$Port)
    $conn = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
    return ($null -ne $conn)
}

function Invoke-Compose {
    param([string[]]$ExtraArgs)
    & $script:Docker @($script:ComposeArgs + $ExtraArgs) | Out-Host
    return $LASTEXITCODE
}

function Start-Database {
    $code = Invoke-Compose -ExtraArgs @('up', '-d', 'db')
    if ($code -ne 0) { exit $code }

    Write-Host 'Ожидаю готовность PostgreSQL...'
    for ($i = 0; $i -lt 60; $i++) {
        & $script:Docker exec finapp_db pg_isready -U finapp -d finapp *> $null
        if ($LASTEXITCODE -eq 0) {
            Write-Host 'База данных готова.'
            return
        }
        Start-Sleep -Seconds 1
    }

    Write-Host 'PostgreSQL не стал готов за 60 секунд.' -ForegroundColor Red
    Invoke-Compose -ExtraArgs @('logs', '--tail', '50', 'db') | Out-Null
    exit 1
}

function Start-TerminalWindow {
    param(
        [string]$WorkingDirectory,
        [string]$Command
    )
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Command))
    Start-Process -FilePath $ps `
        -ArgumentList @('-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded) `
        -WorkingDirectory $WorkingDirectory
}

$docker = Find-Docker
if (-not $docker) {
    Write-Host 'Docker не найден. Установите Docker Desktop: https://www.docker.com/products/docker-desktop/' -ForegroundColor Red
    exit 1
}

if (-not (Test-DockerDaemon -DockerExe $docker)) {
    Start-DockerDesktop
    $deadline = (Get-Date).AddSeconds(120)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        $docker = Find-Docker
        if ($docker -and (Test-DockerDaemon -DockerExe $docker)) { break }
    }
    if (-not $docker -or -not (Test-DockerDaemon -DockerExe $docker)) {
        Write-Host 'Docker Desktop недоступен. Откройте его и дождитесь запуска Docker Engine.' -ForegroundColor Red
        exit 1
    }
}

$script:Docker = $docker
$script:ComposeArgs = @(
    'compose',
    '-f', 'docker-compose.yml',
    '-f', 'docker-compose.override.yml'
)

switch ($Action) {
    'down' {
        $code = Invoke-Compose -ExtraArgs @('down')
        if ($code -ne 0) { exit $code }
        Write-Host 'База данных остановлена. Окна backend/frontend можно закрыть вручную.'
        exit 0
    }
    'status' {
        $code = Invoke-Compose -ExtraArgs @('ps')
        if ($code -ne 0) { exit $code }
        $backendState = if (Test-PortListening -Port 8000) { 'запущен' } else { 'не запущен' }
        $frontendState = if (Test-PortListening -Port 3000) { 'запущен' } else { 'не запущен' }
        Write-Host "Backend  (порт 8000): $backendState"
        Write-Host "Frontend (порт 3000): $frontendState"
        exit 0
    }
    'logs' {
        $code = Invoke-Compose -ExtraArgs @('logs', '-f', 'db')
        exit $code
    }
    'reset' {
        Write-Host 'Останавливаю БД и удаляю её volume...'
        $code = Invoke-Compose -ExtraArgs @('down', '-v')
        if ($code -ne 0) { exit $code }
    }
}

# Action = up или reset
Start-Database

$useHttps = $false
$envLocal = Join-Path $frontendDir '.env.local'
if (Test-Path -LiteralPath $envLocal) {
    $useHttps = Select-String -Path $envLocal -Pattern '^\s*NEXTAUTH_URL\s*=\s*https://' -Quiet
}
$certFile = Join-Path $root 'certs\localhost+1.pem'
$keyFile = Join-Path $root 'certs\localhost+1-key.pem'
if ($useHttps -and (Test-Path -LiteralPath $certFile) -and (Test-Path -LiteralPath $keyFile)) {
    $npmScript = 'dev:https'
    $frontendUrl = 'https://localhost:3000'
} else {
    $npmScript = 'dev'
    $frontendUrl = 'http://localhost:3000'
}

$backendCommand = @'
if (-not (Test-Path '.venv\Scripts\python.exe')) {
    python -m venv .venv
    if ($LASTEXITCODE -ne 0) { return }
    & '.\.venv\Scripts\python.exe' -m pip install -r requirements.txt
}
& '.\.venv\Scripts\python.exe' -m alembic upgrade head
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Alembic завершился с ошибкой' -ForegroundColor Red
    return
}
& '.\.venv\Scripts\python.exe' -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
'@

$frontendCommand = @"
if (-not (Test-Path 'node_modules')) {
    npm.cmd ci
    if (`$LASTEXITCODE -ne 0) { return }
}
npm.cmd run $npmScript
"@

if (Test-PortListening -Port 8000) {
    Write-Host 'Backend уже запущен на порту 8000 — пропускаю.'
} else {
    Start-TerminalWindow -WorkingDirectory $backendDir -Command $backendCommand
    Write-Host 'Backend запускается в отдельном окне терминала.'
}

if (Test-PortListening -Port 3000) {
    Write-Host 'Frontend уже запущен на порту 3000 — пропускаю.'
} else {
    Start-TerminalWindow -WorkingDirectory $frontendDir -Command $frontendCommand
    Write-Host 'Frontend запускается в отдельном окне терминала.'
}

Write-Host ''
Write-Host "Приложение: $frontendUrl"
Write-Host 'API docs:   http://localhost:8000/docs'
Write-Host 'Остановить БД: .\start-local.ps1 down'
