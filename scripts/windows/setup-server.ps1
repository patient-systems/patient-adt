#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Non-interactive, idempotent, zero-popup Windows setup for patient-adt-server.
    Uses a private isolated PostgreSQL 16 portable cluster in C:\ProgramData\patient-adt\pgdata
    on dedicated port 5439 (never collides with any existing PostgreSQL on port 5432,
    never prompts for a superuser password, and never loses generated secrets).
#>
param(
    [string]$InstallDir = $PSScriptRoot,
    [string]$DataDir = (Join-Path $env:ProgramData "patient-adt"),
    [string]$VcRedistExe = "",
    [string]$PgHost = "127.0.0.1",
    [int]$PgPort = 5439,
    [string]$PgSuperUser = "postgres",
    [string]$DbName = "patient_adt",
    [string]$DbUser = "patient_adt",
    [int]$HttpPort = 8080,
    [int]$DiscoveryPort = 47821,
    [string]$DbServiceName = "patient-adt-postgres",
    [string]$ServiceName = "patient-adt-server"
)

$ErrorActionPreference = "Stop"

foreach ($dirName in @("logs", "backups", "updates")) {
    $p = Join-Path $DataDir $dirName
    if (-not (Test-Path $p)) {
        New-Item -ItemType Directory -Path $p -Force | Out-Null
    }
}

$LogFile = Join-Path $DataDir "logs\setup.log"
function Write-SetupLog([string]$Message) {
    $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $line = "[$ts] $Message"
    Add-Content -Path $LogFile -Value $line -Encoding utf8
}

function New-RandomSecret([int]$Length = 28) {
    $chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    $bytes = New-Object byte[] $Length
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $sb = New-Object System.Text.StringBuilder $Length
    foreach ($b in $bytes) {
        [void]$sb.Append($chars[$b % $chars.Length])
    }
    return $sb.ToString()
}

function Protect-SecretFile([string]$Path) {
    # Use well-known SIDs so ACLs work identically on Arabic, English, and all localized Windows editions.
    # S-1-5-18 = SYSTEM, S-1-5-32-544 = BUILTIN\Administrators
    icacls.exe "$Path" /inheritance:r /grant:r "*S-1-5-18:(F)" "*S-1-5-32-544:(F)" | Out-Null
}

function Get-OrCreateSecret([string]$Path, [int]$Length = 28) {
    if (Test-Path $Path) {
        $existing = (Get-Content -Raw -Path $Path -Encoding ascii).Trim()
        if ($existing.Length -ge 12) {
            return $existing
        }
    }
    $secret = New-RandomSecret -Length $Length
    [System.IO.File]::WriteAllText($Path, $secret, [System.Text.UTF8Encoding]::new($false))
    Protect-SecretFile $Path
    return $secret
}

function Wait-PgReady([string]$PsqlExe, [int]$Port, [string]$User, [string]$Password, [int]$TimeoutSeconds = 35) {
    $env:PGPASSWORD = $Password
    try {
        for ($i = 0; $i -lt $TimeoutSeconds; $i++) {
            & $PsqlExe -h 127.0.0.1 -p $Port -U $User -d postgres -tAc "SELECT 1;" *> $null
            if ($LASTEXITCODE -eq 0) {
                return $true
            }
            Start-Sleep -Seconds 1
        }
        return $false
    } finally {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }
}

try {
    Write-SetupLog "=== Starting patient-adt-server automated setup ==="
    Write-SetupLog "InstallDir=$InstallDir | DataDir=$DataDir | PgPort=$PgPort | HttpPort=$HttpPort"

    foreach ($ident in @($DbName, $DbUser)) {
        if ($ident -notmatch '^[a-zA-Z_][a-zA-Z0-9_]*$') {
            throw "Invalid PostgreSQL identifier '$ident'."
        }
    }

    $ServerExe = Join-Path $InstallDir "patient-adt-server.exe"
    $ServiceScript = Join-Path $InstallDir "install-server-service.ps1"
    $PgDir = Join-Path $InstallDir "pgsql"
    $PgBinDir = Join-Path $PgDir "bin"
    $PgDataDir = Join-Path $DataDir "pgdata"
    $EnvFile = Join-Path $DataDir ".env"
    $SuperSecretFile = Join-Path $DataDir ".pgpass-super"
    $AppSecretFile = Join-Path $DataDir ".pgpass-app"

    if (-not (Test-Path $ServerExe)) { throw "Missing $ServerExe" }
    if (-not (Test-Path $ServiceScript)) { throw "Missing $ServiceScript" }

    # 1. Install VC++ 2015-2022 Redistributable x64 silently only if runtime DLL is missing.
    $VcDll = Join-Path $env:SystemRoot "System32\vcruntime140_1.dll"
    if (-not (Test-Path $VcDll)) {
        if ($VcRedistExe -and (Test-Path $VcRedistExe)) {
            Write-SetupLog "Installing Microsoft VC++ Redistributable x64 silently..."
            $vcProc = Start-Process -FilePath $VcRedistExe -ArgumentList "/install", "/quiet", "/norestart" -Wait -PassThru -WindowStyle Hidden
            if ($vcProc.ExitCode -notin @(0, 1638, 3010)) {
                throw "VC++ Redistributable exited with code $($vcProc.ExitCode)."
            }
            Write-SetupLog "VC++ Redistributable completed (code=$($vcProc.ExitCode))."
        } else {
            Write-SetupLog "WARNING: vcruntime140_1.dll missing and no vc_redist.x64.exe supplied."
        }
    }

    # 2. Validate bundled portable PostgreSQL 16 binaries.
    $InitDbExe = Join-Path $PgBinDir "initdb.exe"
    $PgCtlExe = Join-Path $PgBinDir "pg_ctl.exe"
    $PsqlExe = Join-Path $PgBinDir "psql.exe"
    $PgDumpExe = Join-Path $PgBinDir "pg_dump.exe"
    foreach ($bin in @($InitDbExe, $PgCtlExe, $PsqlExe, $PgDumpExe)) {
        if (-not (Test-Path $bin)) {
            throw "Bundled PostgreSQL binary missing: $bin"
        }
    }

    # Persist cluster secrets BEFORE initdb so re-runs never lose or ask for passwords.
    $PgSuperPlain = Get-OrCreateSecret -Path $SuperSecretFile -Length 28
    $DbPassword = Get-OrCreateSecret -Path $AppSecretFile -Length 28

    # 3. Initialize private PostgreSQL cluster if not already initialized.
    $PgVersionFile = Join-Path $PgDataDir "PG_VERSION"
    if (-not (Test-Path $PgVersionFile)) {
        Write-SetupLog "Initializing private PostgreSQL cluster at $PgDataDir..."
        if (-not (Test-Path $PgDataDir)) {
            New-Item -ItemType Directory -Path $PgDataDir -Force | Out-Null
        }

        $PwFile = Join-Path $DataDir ".initdb-pw.tmp"
        [System.IO.File]::WriteAllText($PwFile, $PgSuperPlain, [System.Text.UTF8Encoding]::new($false))
        Protect-SecretFile $PwFile
        try {
            & $InitDbExe -D "$PgDataDir" -U $PgSuperUser -A scram-sha-256 --pwfile="$PwFile" --encoding=UTF8 --locale=C | Out-File -FilePath $LogFile -Append -Encoding utf8
            if ($LASTEXITCODE -ne 0) {
                throw "initdb.exe failed with exit code $LASTEXITCODE."
            }
        } finally {
            Remove-Item -Path $PwFile -Force -ErrorAction SilentlyContinue
        }

        # Configure isolated localhost-only listener on dedicated port 5439 + UTC timezone.
        $ConfPath = Join-Path $PgDataDir "postgresql.conf"
        $confExtras = @"

# --- Managed by patient-adt setup ---
listen_addresses = '127.0.0.1'
port = $PgPort
timezone = 'UTC'
log_timezone = 'UTC'
logging_collector = on
log_directory = 'log'
log_filename = 'postgresql-%Y-%m-%d.log'
log_rotation_age = 1d
log_truncate_on_rotation = on
"@
        Add-Content -Path $ConfPath -Value $confExtras -Encoding ascii
        Write-SetupLog "Private PostgreSQL cluster initialized cleanly."
    } else {
        Write-SetupLog "Existing private PostgreSQL cluster detected at $PgDataDir — preserving data."
    }

    # Grant NETWORK SERVICE (S-1-5-20) full control on pgdata and read/exec on pgsql binaries.
    icacls.exe "$PgDataDir" /grant "*S-1-5-20:(OI)(CI)F" /T | Out-Null
    icacls.exe "$PgDir" /grant "*S-1-5-20:(OI)(CI)RX" /T | Out-Null

    # 4. Register (or refresh) the dedicated PostgreSQL Windows Service.
    $ExistingDbSvc = Get-Service -Name $DbServiceName -ErrorAction SilentlyContinue
    if ($ExistingDbSvc) {
        if ($ExistingDbSvc.Status -eq "Running") {
            Write-SetupLog "Stopping existing $DbServiceName service before refresh..."
            Stop-Service -Name $DbServiceName -Force
            Start-Sleep -Seconds 2
        }
        & $PgCtlExe unregister -N $DbServiceName | Out-Null
        Start-Sleep -Seconds 1
    }

    Write-SetupLog "Registering Windows Service '$DbServiceName'..."
    & $PgCtlExe register -N $DbServiceName -U "NT AUTHORITY\NETWORK SERVICE" -D "$PgDataDir" -S auto -o "-p $PgPort" | Out-File -FilePath $LogFile -Append -Encoding utf8
    if ($LASTEXITCODE -ne 0) {
        throw "pg_ctl register failed with exit code $LASTEXITCODE."
    }
    sc.exe description $DbServiceName "Private PostgreSQL 16 database engine for patient-adt" | Out-Null
    sc.exe failure $DbServiceName reset= 86400 actions= restart/5000/restart/5000/restart/5000 | Out-Null
    sc.exe failureflag $DbServiceName 1 | Out-Null

    Start-Service -Name $DbServiceName
    Write-SetupLog "Waiting for PostgreSQL service '$DbServiceName' on port $PgPort..."
    if (-not (Wait-PgReady -PsqlExe $PsqlExe -Port $PgPort -User $PgSuperUser -Password $PgSuperPlain -TimeoutSeconds 40)) {
        throw "PostgreSQL service did not become ready on 127.0.0.1:$PgPort."
    }

    # 5. Ensure dedicated app role and database exist.
    $env:PGPASSWORD = $PgSuperPlain
    try {
        $roleExists = (& $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname = '$DbUser';" | Out-String).Trim()
        if ($roleExists -eq "1") {
            & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c "ALTER ROLE $DbUser WITH LOGIN PASSWORD '$DbPassword';" | Out-Null
        } else {
            & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE ROLE $DbUser WITH LOGIN PASSWORD '$DbPassword';" | Out-Null
        }
        if ($LASTEXITCODE -ne 0) { throw "Failed to configure role '$DbUser'." }

        $dbExists = (& $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$DbName';" | Out-String).Trim()
        if ($dbExists -ne "1") {
            & $PsqlExe -h $PgHost -p $PgPort -U $PgSuperUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DbName OWNER $DbUser;" | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "Failed to create database '$DbName'." }
        }
    } finally {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }
    Write-SetupLog "Database '$DbName' and role '$DbUser' ready."

    # 6. Write .env in ProgramData\patient-adt (preserve existing settings on upgrade).
    if (-not (Test-Path $EnvFile)) {
        $DatabaseUrl = "postgres://${DbUser}:${DbPassword}@${PgHost}:${PgPort}/${DbName}"
        $LogsDir = Join-Path $DataDir "logs"
        $BackupDir = Join-Path $DataDir "backups"
        $UpdatesDir = Join-Path $DataDir "updates"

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
        Protect-SecretFile $EnvFile
        Write-SetupLog "Created configuration file at $EnvFile."
    } else {
        Write-SetupLog "Preserved existing configuration file at $EnvFile."
    }

    # 7. Register auto-restarting patient-adt-server Windows Service (dependent on DB service) + LocalSubnet Firewall.
    & $ServiceScript `
        -ServerExe $ServerExe `
        -EnvFile $EnvFile `
        -ServiceName $ServiceName `
        -DependOnService $DbServiceName `
        -HttpPort $HttpPort `
        -DiscoveryPort $DiscoveryPort | Out-File -FilePath $LogFile -Append -Encoding utf8

    # 8. Verify GET /api/v1/health responds cleanly.
    $healthy = $false
    for ($i = 0; $i -lt 25; $i++) {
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

    if (-not $healthy) {
        throw "Service '$ServiceName' started, but /api/v1/health did not confirm DB connectivity."
    }

    Write-SetupLog "SUCCESS: patient-adt-server is healthy and listening on port $HttpPort (UDP discovery $DiscoveryPort)."
    exit 0
} catch {
    Write-SetupLog "ERROR: $($_.Exception.Message)"
    Write-SetupLog $_.ScriptStackTrace
    exit 1
}
