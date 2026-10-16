param([switch]$Build)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$runtimeDir = Join-Path $projectRoot '.tools\postgres\runtime\bin'
$databaseDir = Join-Path $projectRoot '.tools\postgres\data'
$tempDir = Join-Path $projectRoot 'tmp'
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
if (-not (Test-Path -LiteralPath (Join-Path $runtimeDir 'pg_ctl.exe'))) {
    throw 'PostgreSQL portátil no está preparado. Usa docker compose up --build o consulta README.md.'
}
Push-Location $projectRoot
try {
    & (Join-Path $runtimeDir 'pg_ctl.exe') -D $databaseDir status *> $null
    if ($LASTEXITCODE -ne 0) {
        & (Join-Path $runtimeDir 'pg_ctl.exe') -D $databaseDir -l (Join-Path $tempDir 'postgres.log') -o '-p 54329 -h 127.0.0.1' -w start
        if ($LASTEXITCODE -ne 0) { throw 'No fue posible iniciar PostgreSQL. Revisa tmp/postgres.log.' }
    }
    $jarPath = Join-Path $projectRoot 'backend\build\libs\s-plit-api-0.1.0.jar'
    if ($Build -or -not (Test-Path -LiteralPath $jarPath)) {
        if ($Build) {
            $recordFile = Join-Path $tempDir 'split-processes.json'
            if (Test-Path -LiteralPath $recordFile) {
                $savedRecords = Get-Content -LiteralPath $recordFile -Raw | ConvertFrom-Json
                foreach ($savedRecord in $savedRecords) {
                    if ($savedRecord.name -eq 'api') {
                        $savedProcess = Get-Process -Id $savedRecord.id -ErrorAction SilentlyContinue
                        if ($savedProcess -and $savedProcess.StartTime.ToUniversalTime().ToString('o') -eq $savedRecord.started) { Stop-Process -Id $savedProcess.Id }
                    }
                }
            }
        }
        & (Join-Path $projectRoot 'backend\gradlew.bat') --no-daemon --gradle-user-home (Join-Path $tempDir 'gradle-home') -p backend test bootJar
        if ($LASTEXITCODE -ne 0) { throw 'La compilación de la API falló.' }
    }
    $processRecords = @()
    $processFile = Join-Path $tempDir 'split-processes.json'
    if (Test-Path -LiteralPath $processFile) {
        $parsedRecords = Get-Content -LiteralPath $processFile -Raw | ConvertFrom-Json
        foreach ($record in $parsedRecords) {
            if (-not $record.id -or -not $record.started) { continue }
            $trackedProcess = Get-Process -Id $record.id -ErrorAction SilentlyContinue
            if ($trackedProcess -and $trackedProcess.StartTime.ToUniversalTime().ToString('o') -eq $record.started) { $processRecords += $record }
        }
    }
    $apiReady = @($processRecords | Where-Object name -eq 'api').Count -gt 0
    if (-not $apiReady) { try { $health = Invoke-RestMethod 'http://127.0.0.1:8080/api/health' -TimeoutSec 5; $apiReady = $health.name -eq 'S-plit' } catch {} }
    if (-not $apiReady) {
        if (-not $env:JAVA_HOME) { throw 'Define JAVA_HOME con la ruta de tu JDK 21 antes de iniciar la API.' }
        $javaCommand = Join-Path $env:JAVA_HOME 'bin\java.exe'
        if (-not (Test-Path -LiteralPath $javaCommand)) { throw 'JAVA_HOME no contiene bin/java.exe.' }
        $env:DEMO_MODE = 'true'
        $apiProcess = Start-Process -FilePath $javaCommand -ArgumentList @('-jar','backend/build/libs/s-plit-api-0.1.0.jar') -WorkingDirectory $projectRoot -RedirectStandardOutput (Join-Path $tempDir 'api.log') -RedirectStandardError (Join-Path $tempDir 'api-error.log') -WindowStyle Hidden -PassThru
        $processRecords += @{name='api'; id=$apiProcess.Id; started=$apiProcess.StartTime.ToUniversalTime().ToString('o')}
    }
    $webReady = @($processRecords | Where-Object name -eq 'web').Count -gt 0
    if (-not $webReady) { try { $web = Invoke-WebRequest 'http://127.0.0.1:4200' -UseBasicParsing -TimeoutSec 5; $webReady = $web.Content.Contains('S-plit') } catch {} }
    if (-not $webReady) {
        $nodeCommand = (Get-Command node -ErrorAction Stop).Source
        $webProcess = Start-Process -FilePath $nodeCommand -ArgumentList @('node_modules/@angular/cli/bin/ng.js','serve','--host','0.0.0.0','--port','4200','--proxy-config','proxy.conf.json') -WorkingDirectory $projectRoot -RedirectStandardOutput (Join-Path $tempDir 'web.log') -RedirectStandardError (Join-Path $tempDir 'web-error.log') -WindowStyle Hidden -PassThru
        $processRecords += @{name='web'; id=$webProcess.Id; started=$webProcess.StartTime.ToUniversalTime().ToString('o')}
    }
    ConvertTo-Json -InputObject @($processRecords) | Set-Content -LiteralPath $processFile
    Write-Output 'S-plit iniciado. Home: http://127.0.0.1:4200 · Demo: http://127.0.0.1:4200/demo · Cocina: http://127.0.0.1:4200/cocina'
    Write-Output 'La primera carga puede tardar unos segundos. Registros disponibles en tmp/.'
} finally { Pop-Location }
