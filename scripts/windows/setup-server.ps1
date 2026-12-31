#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Automated, idempotent, offline-capable setup for patient-adt-server on Windows 10/11.
    - Detects an existing PostgreSQL installation (or runs an offline postgresql-*.exe placed in the same folder).
    - Creates the dedicated `patient_adt` database role and database (no manual SQL needed).
    - Generates strong random credentials and writes .env (never overwrites an existing .env).
    - Runs patient-adt-seed.exe (idempotent).
    - Registers the auto-restarting Windows Service and Private/Domain Firewall rules via install-server-service.ps1.
    - Verifies GET /api/v1/health.
#>
param(
    [string]$InstallDir = $PSScriptRoot,
    [string]$PgHost = "127.0.0.1",
    [int]$PgPort = 5432,
    [string]$PgSuperUser = "postgres",
    [string]$DbName = "patient_adt",
    [string]$DbUser = "patient_adt",
    [int]$HttpPort = 8080,
    [int]$DiscoveryPort = 47821,
    [string]$ServiceName = "patient-adt-server",
    [switch]$PauseAtEnd
)

$ErrorActionPreference = "Stop"

foreach ($ident in @($DbName, $DbUser)) {
    if ($ident -notmatch '^[a-zA-Z_][a-zA-Z0-9_]*$') {
        throw "Invalid PostgreSQL identifier '$ident'. Use ASCII letters, digits, and underscores only."
    }
}

function New-RandomSecret([int]$Length = 24) {
    # URL-safe alphanumeric secret so it never breaks DATABASE_URL parsing.
    $chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    $bytes = New-Object byte[] $Length
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $sb = New-Object System.Text.StringBuilder $Length
    foreach ($b in $bytes) {
        [void]$sb.Append($chars[$b % $chars.Length])
    }
    return $sb.ToString()
}

function Find-PgBinDir {
    $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
    if ($cmd) {
        return Split-Path -Path $cmd.Source -Parent
    }
    foreach ($root in @("C:\Program Files\PostgreSQL", "C:\Program Files (x86)\PostgreSQL")) {
        if (Test-Path $root) {
            $dirs = Get-ChildItem -Path $root -Directory |
                Where-Object { Test-Path (Join-Path $_.FullName "bin\psql.exe") } |
                Sort-Object { $_.Name } -Descending
            if ($dirs -and $dirs.Count -gt 0) {
                return (Join-Path $dirs[0].FullName "bin")
            }
        }
    }
    return $null
}

$ServerExe = Join-Path $InstallDir "patient-adt-server.exe"
$SeedExe = Join-Path $InstallDir "patient-adt-seed.exe"
$ServiceScript = Join-Path $InstallDir "install-server-service.ps1"
$EnvFile = Join-Path $InstallDir ".env"

foreach ($required in @($ServerExe, $SeedExe, $ServiceScript)) {
    if (-not (Test-Path $required)) {
        throw "Missing required file: $required. Keep all server release files in the same folder."
    }
}

foreach ($dirName in @("logs", "backups", "updates")) {
    $p = Join-Path $InstallDir $dirName
    if (-not (Test-Path $p)) {
        New-Item -ItemType Directory -Path $p -Force | Out-Null
    }
}

# 1. Locate PostgreSQL (or install silently from bundled offline installer)
$PgBinDir = Find-PgBinDir
$PgSuperPlain = $null

if (-not $PgBinDir) {
    $OfflineInstaller = Get-ChildItem -Path $InstallDir -Filter "postgresql-*.exe" -File -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        Select-Object -First 1

    if ($OfflineInstaller) {
        Write-Host "Found offline PostgreSQL installer: $($OfflineInstaller.Name)"
        $PgSuperPlain = New-RandomSecret -Length 24
        Write-Host "Installing PostgreSQL silently (this may take 1-3 minutes, no internet required)..."
        $pgArgs = @(
            "--mode", "unattended",
            "--unattendedmodeui", "none",
            "--superpassword", $PgSuperPlain,
            "--serverport", "$PgPort"
        )
        $proc = Start-Process -FilePath $OfflineInstaller.FullName -ArgumentList $pgArgs -Wait -PassThru
        if ($proc.ExitCode -ne 0) {
            throw "PostgreSQL unattended installation failed with exit code $($proc.ExitCode)."
        }
        $PgBinDir = Find-PgBinDir
        if (-not $PgBinDir) {
            throw "PostgreSQL installed, but psql.exe could not be located."
        }
    } else {
        throw @"
PostgreSQL was not found on this computer.
Choose one of the following:
  1) All-in-one offline install: run patient-adt-server-setup.exe.
  2) Manual offline install: place postgresql-*.exe in '$InstallDir' and re-run this script.
  3) Existing PostgreSQL: install PostgreSQL 16+ first, then re-run this script.
"@
    }
}

$PsqlExe = Join-Path $PgBinDir "psql.exe"
$PgDumpExe = Join-Path $PgBinDir "pg_dump.exe"
Write-Host "Using PostgreSQL tools from: $PgBinDir"

$GeneratedAdminPassword = $null

if (Test-Path $EnvFile) {
    Write-Host "Existing .env detected at '$EnvFile' — preserving database settings."
} else {
    if (-not $PgSuperPlain) {
        $sec = Read-Host -Prompt "Enter password for existing PostgreSQL superuser '$PgSuperUser'" -AsSecureString
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
        try {
            $PgSuperPlain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
        } finally {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    }

    $DbPassword = New-RandomSecret -Length 28
    $GeneratedAdminPassword = New-RandomSecret -Length 16

    Write-Host "Waiting for PostgreSQL to accept connections..."
    $env:PGPASSWORD = $PgSuperPlain
    try {
        $ready = $false
        for ($i = 0; $i -lt 30; $i++) {
            & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -tAc "SELECT 1;" *> $null
            if ($LASTEXITCODE -eq 0) {
                $ready = $true
                break
            }
            Start-Sleep -Seconds 1
        }
        if (-not $ready) {
            throw "Could not connect to PostgreSQL as '$PgSuperUser' on ${PgHost}:${PgPort}. Verify the password and that the PostgreSQL service is running."
        }

        Write-Host "Configuring PostgreSQL role '$DbUser' and database '$DbName'..."
        $roleExists = & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname = '$DbUser';"
        if (($roleExists | Out-String).Trim() -eq "1") {
            & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c "ALTER ROLE $DbUser WITH LOGIN PASSWORD '$DbPassword';" | Out-Null
        } else {
            & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE ROLE $DbUser WITH LOGIN PASSWORD '$DbPassword';" | Out-Null
        }
        if ($LASTEXITCODE -ne 0) { throw "Failed to create or update PostgreSQL role '$DbUser'." }

        $dbExists = & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$DbName';"
        if (($dbExists | Out-String).Trim() -ne "1") {
            & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DbName OWNER $DbUser;" | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "Failed to create PostgreSQL database '$DbName'." }
        }
    } finally {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }

    $DatabaseUrl = "postgres://${DbUser}:${DbPassword}@${PgHost}:${PgPort}/${DbName}"
    $LogsDir = Join-Path $InstallDir "logs"
    $BackupDir = Join-Path $InstallDir "backups"
    $UpdatesDir = Join-Path $InstallDir "updates"

    $envLines = @(
        "DATABASE_URL=$DatabaseUrl",
        "BIND_ADDR=0.0.0.0",
        "PORT=$HttpPort",
        "DISCOVERY_ENABLED=true",
        "DISCOVERY_PORT=$DiscoveryPort",
        "MIN_SUPPORTED_CLIENT_VERSION=0.1.0",
        "SESSION_TTL_HOURS=16",
        "LOGS_DIR=$LogsDir",
        "RUST_LOG=patient_adt_server=info,tower_http=info",
        "UPDATES_DIR=$UpdatesDir",
        "BACKUP_ENABLED=true",
        "BACKUP_DIR=$BackupDir",
        "BACKUP_RETENTION_DAYS=30",
        "BACKUP_DAILY_HOUR_UTC=2",
        "PG_DUMP_PATH=$PgDumpExe"
    )
    [System.IO.File]::WriteAllLines($EnvFile, $envLines, [System.Text.UTF8Encoding]::new($false))
    Write-Host "Created '$EnvFile'."
}

# 2. Run idempotent migrations & initial seed (safe to re-run on upgrades)
Write-Host "Running patient-adt-seed.exe..."
Push-Location $InstallDir
try {
    if ($GeneratedAdminPassword) {
        $env:SEED_ADMIN_PASSWORD = $GeneratedAdminPassword
    }
    & $SeedExe
    if ($LASTEXITCODE -ne 0) {
        throw "patient-adt-seed.exe failed with exit code $LASTEXITCODE."
    }
} finally {
    Remove-Item Env:\SEED_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    Pop-Location
}

# 3. Register auto-restarting Windows Service and Firewall rules
& $ServiceScript -ServerExe $ServerExe -ServiceName $ServiceName -HttpPort $HttpPort -DiscoveryPort $DiscoveryPort

# 4. Verify health endpoint
Write-Host "Checking server health..."
$healthy = $false
for ($i = 0; $i -lt 20; $i++) {
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$HttpPort/api/v1/health" -TimeoutSec 2
        if ($resp.db_connected -eq $true) {
            $healthy = $true
            break
        }
    } catch {
        Start-Sleep -Milliseconds 500
    }
}

Write-Host ""
Write-Host "============================================================"
if ($healthy) {
    Write-Host "patient-adt-server is running and connected to PostgreSQL." -ForegroundColor Green
} else {
    Write-Warning "Service installed, but /api/v1/health did not confirm DB connectivity yet. Check logs in '$InstallDir\logs'."
}
$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
    Select-Object -ExpandProperty IPAddress
Write-Host "Local URL:  http://127.0.0.1:$HttpPort"
if ($ips) {
    Write-Host "LAN URL(s): $(($ips | ForEach-Object { "http://${_}:$HttpPort" }) -join ', ')"
}
Write-Host "Logs:       $(Join-Path $InstallDir 'logs')"
Write-Host "Backups:    $(Join-Path $InstallDir 'backups')"
Write-Host "Updates:    $(Join-Path $InstallDir 'updates')"
if ($GeneratedAdminPassword) {
    Write-Host ""
    Write-Host "INITIAL ADMIN ACCOUNT (save this now — you MUST change it on first login):" -ForegroundColor Yellow
    Write-Host "  Username: admin"
    Write-Host "  Password: $GeneratedAdminPassword"
}
Write-Host "============================================================"

if ($PauseAtEnd) {
    Write-Host ""
    [void](Read-Host -Prompt "Press Enter to close this window")
}
