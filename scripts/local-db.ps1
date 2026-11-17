$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$dataPath = Join-Path $projectRoot '.local\postgres'
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
if (-not (Test-Path (Join-Path $pgBin 'initdb.exe'))) { throw 'PostgreSQL 17 not installed. Use docker compose up --build instead.' }
New-Item -ItemType Directory -Force -Path (Join-Path $projectRoot '.local') | Out-Null
if (-not (Test-Path (Join-Path $dataPath 'PG_VERSION'))) {
  & (Join-Path $pgBin 'initdb.exe') -D $dataPath -U wmtb --auth-local=trust --auth-host=trust --encoding=UTF8 --locale=C
  if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
}
& (Join-Path $pgBin 'pg_ctl.exe') -D $dataPath status 2>$null
if ($LASTEXITCODE -ne 0) {
  & (Join-Path $pgBin 'pg_ctl.exe') -D $dataPath -l (Join-Path $projectRoot '.local\postgres.log') -o '-p 55439 -h 127.0.0.1' start
  if ($LASTEXITCODE -ne 0) { throw 'Cannot start isolated PostgreSQL on port 55439' }
}
$exists = & (Join-Path $pgBin 'psql.exe') -h 127.0.0.1 -p 55439 -U wmtb -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='wmtb'"
if ($exists -ne '1') {
  & (Join-Path $pgBin 'createdb.exe') -h 127.0.0.1 -p 55439 -U wmtb wmtb
  if ($LASTEXITCODE -ne 0) { throw 'createdb failed' }
}
Write-Host 'Local PostgreSQL ready at 127.0.0.1:55439/wmtb (loopback-only trust authentication).'
