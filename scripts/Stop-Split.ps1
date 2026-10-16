$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$processFile = Join-Path $projectRoot 'tmp\split-processes.json'
if (Test-Path -LiteralPath $processFile) {
    $records = Get-Content -LiteralPath $processFile -Raw | ConvertFrom-Json
    foreach ($record in $records) {
        if (-not $record.id -or -not $record.started) { continue }
        $process = Get-Process -Id $record.id -ErrorAction SilentlyContinue
        if ($process -and $process.StartTime.ToUniversalTime().ToString('o') -eq $record.started) {
            Stop-Process -Id $process.Id
            Write-Output ('Servicio detenido: ' + $record.name)
        }
    }
    '[]' | Set-Content -LiteralPath $processFile
}
$databaseDir = Join-Path $projectRoot '.tools\postgres\data'
$runtimeDir = Join-Path $projectRoot '.tools\postgres\runtime\bin'
if ((Test-Path -LiteralPath $databaseDir) -and (Test-Path -LiteralPath (Join-Path $runtimeDir 'pg_ctl.exe'))) {
    & (Join-Path $runtimeDir 'pg_ctl.exe') -D $databaseDir -m fast -w stop
}
Write-Output 'Los datos permanecen guardados. Ejecuta Start-Split.ps1 para continuar.'
