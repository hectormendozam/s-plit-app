param([switch]$Build)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$runtimeDir = Join-Path $projectRoot '.tools/postgres/runtime/bin'
$databaseDir = Join-Path $projectRoot '.tools/postgres/data'
$tempDir = Join-Path $projectRoot 'tmp'
$processFile = Join-Path $tempDir 'split-processes.json'
$nodeCommand = (Get-Command node -ErrorAction Stop).Source
$npmCommand = Join-Path (Split-Path $nodeCommand) 'node_modules/npm/bin/npm-cli.js'
if ((& $nodeCommand --version) -notmatch '^v24\.') { throw 'Instala Node.js 24 LTS.' }
if (-not (Test-Path -LiteralPath $npmCommand)) { throw 'La instalacion de Node debe incluir npm.' }
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'backend/node_modules/@nestjs/core'))) { throw 'Ejecuta npm ci y npm ci --prefix backend antes de iniciar.' }
if (-not (Test-Path -LiteralPath (Join-Path $runtimeDir 'pg_ctl.exe'))) { throw 'PostgreSQL portatil no esta preparado. Usa Docker Compose o sigue README.md.' }
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
Push-Location $projectRoot
try {
    $records = @()
    if (Test-Path -LiteralPath $processFile) {
        foreach ($record in (Get-Content -LiteralPath $processFile -Raw | ConvertFrom-Json)) {
            if (-not $record.id -or -not $record.started) { continue }
            $tracked = Get-Process -Id $record.id -ErrorAction SilentlyContinue
            if ($tracked -and $tracked.StartTime.ToUniversalTime().ToString('o') -eq $record.started) {
                if ($Build -and $record.name -eq 'api') { Stop-Process -Id $tracked.Id }
                else { $records += $record }
            }
        }
    }
    & (Join-Path $runtimeDir 'pg_ctl.exe') -D $databaseDir status *> $null
    if ($LASTEXITCODE -ne 0) {
        & (Join-Path $runtimeDir 'pg_ctl.exe') -D $databaseDir -l (Join-Path $tempDir 'postgres.log') -o '-p 54329 -h 127.0.0.1' -w start
        if ($LASTEXITCODE -ne 0) { throw 'No fue posible iniciar PostgreSQL. Revisa tmp/postgres.log.' }
    }
    if ($Build -or -not (Test-Path -LiteralPath 'backend/dist/main.js')) {
        & $nodeCommand $npmCommand --prefix backend run build
        if ($LASTEXITCODE -ne 0) { throw 'Fallo la compilacion del backend NestJS.' }
        if ($Build) {
            & $nodeCommand $npmCommand run build
            if ($LASTEXITCODE -ne 0) { throw 'Fallo la compilacion de Angular.' }
        }
    }
    $env:DEMO_MODE = 'true'
    $env:PAYMENTS_ENABLED = 'false'
    $env:PAYMENTS_LIVE = 'false'
    $env:SPLIT_PRODUCTION = 'false'
    $env:COOKIE_SECURE = 'false'
    & $nodeCommand backend/dist/database/prepare.js
    if ($LASTEXITCODE -ne 0) { throw 'Fallo la preparacion de PostgreSQL. No se inicio la API.' }
    $apiReady = @($records | Where-Object name -eq 'api').Count -gt 0
    if (-not $apiReady) {
        try {
            $health = Invoke-RestMethod 'http://127.0.0.1:8080/api/health' -TimeoutSec 3
            if ($health.name -eq 'S-plit' -and $health.backend -ne 'NestJS') { throw 'BACKEND_LEGACY' }
            $apiReady = $health.name -eq 'S-plit' -and $health.backend -eq 'NestJS'
        } catch { if ($_.Exception.Message -eq 'BACKEND_LEGACY') { throw 'Deten la API Java anterior antes de iniciar NestJS.' } }
    }
    if (-not $apiReady) {
        $api = Start-Process -FilePath $nodeCommand -ArgumentList @('backend/dist/main.js') -WorkingDirectory $projectRoot -RedirectStandardOutput (Join-Path $tempDir 'api.log') -RedirectStandardError (Join-Path $tempDir 'api-error.log') -WindowStyle Hidden -PassThru
        $records += @{name='api';id=$api.Id;started=$api.StartTime.ToUniversalTime().ToString('o')}
    }
    $webReady = @($records | Where-Object name -eq 'web').Count -gt 0
    if (-not $webReady) {
        try { $web = Invoke-WebRequest 'http://127.0.0.1:4200' -UseBasicParsing -TimeoutSec 3; $webReady = $web.Content.Contains('S-plit') } catch {}
    }
    if (-not $webReady) {
        $web = Start-Process -FilePath $nodeCommand -ArgumentList @('node_modules/@angular/cli/bin/ng.js','serve','--host','0.0.0.0','--port','4200','--proxy-config','proxy.conf.json') -WorkingDirectory $projectRoot -RedirectStandardOutput (Join-Path $tempDir 'web.log') -RedirectStandardError (Join-Path $tempDir 'web-error.log') -WindowStyle Hidden -PassThru
        $records += @{name='web';id=$web.Id;started=$web.StartTime.ToUniversalTime().ToString('o')}
    }
    ConvertTo-Json -InputObject @($records) | Set-Content -LiteralPath $processFile
    $ready = $false
    for ($attempt=0; $attempt -lt 20; $attempt++) {
        try { $health=Invoke-RestMethod 'http://127.0.0.1:8080/api/health' -TimeoutSec 2; if ($health.backend -eq 'NestJS') { $ready=$true; break } } catch {}
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready) { throw 'La API no respondio. Revisa tmp/api-error.log y tmp/api.log.' }
    Write-Output 'S-plit NestJS iniciado. Home: http://127.0.0.1:4200 | Demo: http://127.0.0.1:4200/demo'
    Write-Output 'Cocina: http://127.0.0.1:4200/cocina | API: http://127.0.0.1:8080/api/health'
    Write-Output 'Angular puede tardar unos segundos mas. Registros en tmp/. Pagos simulados.'
} finally { Pop-Location }
