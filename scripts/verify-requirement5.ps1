param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$taskVariables = @('DATABASE_URL', 'DATABASE_REPLICA_URL', 'REDIS_URL', 'RABBITMQ_URL', 'WAREHOUSE_URL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS')
$previousValues = @{}
foreach ($key in $taskVariables) { $previousValues[$key] = [Environment]::GetEnvironmentVariable($key, 'Process') }
Push-Location $projectRoot
try {
    $env:SMTP_HOST = 'mailpit'
    $env:SMTP_PORT = '1025'
    $env:SMTP_USER = ''
    $env:SMTP_PASS = ''
    $composeArgs = @('compose', '--env-file', 'deploy/requirement5-test.env', '-f', 'docker-compose.backend.yml')
    $upArgs = $composeArgs + @('up', '-d')
    if (-not $SkipBuild) { $upArgs += '--build' }
    & docker @upArgs
    if ($LASTEXITCODE -ne 0) { throw 'Could not start the isolated test stack' }

    $env:DATABASE_URL = 'postgres://postgres:postgres@localhost:5543/ecommerce'
    $env:DATABASE_REPLICA_URL = 'postgres://postgres:postgres@localhost:5545/ecommerce'
    $env:REDIS_URL = 'redis://localhost:6381'
    $env:RABBITMQ_URL = 'amqp://guest:guest@localhost:5673'
    $env:WAREHOUSE_URL = 'localhost:50053'
    Push-Location backend
    try {
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw 'Backend build failed' }
        & npm run lint
        if ($LASTEXITCODE -ne 0) { throw 'Backend lint failed' }
        & npm run test:e2e
        if ($LASTEXITCODE -ne 0) { throw 'Backend integration tests failed' }
    } finally { Pop-Location }
    & node perf/requirement5-load.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Load/failover proof failed' }
    & node perf/requirement5-infrastructure.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Worker/DNS proof failed' }
    Write-Host 'Requirement 5 checks passed. Evidence: perf/results/requirement5-*.json'
} finally {
    Pop-Location
    foreach ($key in $taskVariables) { [Environment]::SetEnvironmentVariable($key, $previousValues[$key], 'Process') }
}
