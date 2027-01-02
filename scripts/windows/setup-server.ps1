#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Non-interactive, idempotent, hidden Windows setup for patient-adt-server.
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

$InstallDir = $InstallDir.TrimEnd('\')
$DataDir = $DataDir.TrimEnd('\')
$ErrorActionPreference = "Stop"

foreach ($dirName in @("logs", "backups", "updates")) {
    $p = Join-Path $DataDir $dirName
    if (-not (Test-Path $p)) {
        New-Item -ItemType Directory -Path $p -Force | Out-Null
    }
}

$LogFile = Join-Path $DataDir "logs\setup.log"
$OkFlagFile = Join-Path $DataDir "logs\setup-ok.flag"

# Always clear any prior success marker at the start so upgrades never report stale success.
Remove-Item -Path $OkFlagFile -Force -ErrorAction SilentlyContinue

function Append-SetupLogLines([string[]]$Lines) {
    if ($null -eq $Lines -or $Lines.Count -eq 0) { return }
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    for ($attempt = 0; $attempt -lt 5; $attempt++) {
        try {
            [System.IO.File]::AppendAllLines($LogFile, $Lines, $utf8NoBom)
            return
        } catch [System.IO.IOException] {
            if ($attempt -eq 4) { throw }
            Start-Sleep -Milliseconds 100
        }
    }
}

function Write-SetupLog([string]$Message) {
    $ts = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    Append-SetupLogLines @("[$ts] $Message")
}

function Invoke-NativeLogged {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @(),
        [int[]]$AllowedExitCodes = @(0),
        [string]$Label = ""
    )
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $output = & $FilePath @Arguments 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }

    if ($null -ne $output) {
        $lines = New-Object System.Collections.Generic.List[string]
        foreach ($entry in @($output)) {
            $text = $entry.ToString()
            if ($text.Length -gt 0) {
                $lines.Add($text)
            }
        }
        if ($lines.Count -gt 0) {
            Append-SetupLogLines $lines.ToArray()
        }
    }

    if ($code -notin $AllowedExitCodes) {
        $desc = if ($Label) { $Label } else { [System.IO.Path]::GetFileName($FilePath) }
        throw "$desc failed with exit code $code."
    }
    return $code
}

function Invoke-Psql {
    param(
        [Parameter(Mandatory = $true)][string]$PsqlExe,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [Parameter(Mandatory = $true)][string]$Password,
        [switch]$QuietFailure
    )
    $prevPgPw = $env:PGPASSWORD
    $prevPref = $ErrorActionPreference
    $env:PGPASSWORD = $Password
    $ErrorActionPreference = "Continue"
    $stdoutLines = New-Object System.Collections.Generic.List[string]
    $stderrLines = New-Object System.Collections.Generic.List[string]
    try {
        $raw = & $PsqlExe @Arguments 2>&1
        $code = $LASTEXITCODE
        if ($null -ne $raw) {
            foreach ($entry in @($raw)) {
                if ($entry -is [System.Management.Automation.ErrorRecord]) {
                    $stderrLines.Add($entry.ToString())
                } else {
                    $stdoutLines.Add($entry.ToString())
                }
            }
        }
    } finally {
        $ErrorActionPreference = $prevPref
        if ($null -eq $prevPgPw) {
            Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
        } else {
            $env:PGPASSWORD = $prevPgPw
        }
    }

    if ($code -ne 0 -and -not $QuietFailure) {
        foreach ($err in $stderrLines) {
            if ($err.Length -gt 0) {
                Write-SetupLog "psql stderr: $err"
            }
        }
    }

    return [PSCustomObject]@{
        ExitCode = $code
        StdOut   = ($stdoutLines -join "`n").Trim()
        StdErr   = ($stderrLines -join "`n").Trim()
    }
}

function Wait-ServiceStopped([string]$Name, [int]$TimeoutSeconds = 20) {
    $svc = Get-Service -Name $Name -ErrorAction SilentlyContinue
    if (-not $svc) { return }
    if ($svc.Status -eq "Stopped") { return }

    Write-SetupLog "Stopping service '$Name'..."
    Stop-Service -Name $Name -Force -ErrorAction SilentlyContinue
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $svc.Refresh()
        if ($svc.Status -eq "Stopped") {
            return
        }
        Start-Sleep -Milliseconds 400
    }
    Write-SetupLog "WARNING: service '$Name' did not reach Stopped within ${TimeoutSeconds}s (state=$($svc.Status))."
}

function New-RandomSecret([int]$Length = 28) {
    $chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    $bytes = New-Object byte[] $Length
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }
    $sb = New-Object System.Text.StringBuilder $Length
    foreach ($b in $bytes) {
        [void]$sb.Append($chars[$b % $chars.Length])
    }
    return $sb.ToString()
}

# Well-known SIDs work identically on Arabic, English, and all localized Windows editions.
$SystemSid = "S-1-5-18"       # NT AUTHORITY\SYSTEM
$AdminSid = "S-1-5-32-544"    # BUILTIN\Administrators
$NetSvcSid = "S-1-5-20"       # NT AUTHORITY\NETWORK SERVICE
$CurrentUserSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value

function Protect-SecretFile([string]$Path) {
    [void](Invoke-NativeLogged -FilePath "icacls.exe" -Arguments @(
        $Path, "/inheritance:r", "/grant:r",
        "*${SystemSid}:(F)", "*${AdminSid}:(F)"
    ) -Label "icacls protect secret")
}

function Format-DotEnvValue([string]$Value) {
    # Single quotes preserve Windows backslashes, spaces, and '$' verbatim in dotenvy.
    if (-not $Value.Contains("'")) {
        return "'$Value'"
    }
    $escaped = $Value.Replace('\', '\\').Replace('"', '\"').Replace('$', '\$')
    return "`"$escaped`""
}

function Repair-ExistingEnvQuoting([string]$Path) {
    # Earlier installers wrote unquoted Windows paths (C:\...), which dotenvy rejects.
    # Rewrite only unquoted Windows path values while preserving every other setting verbatim.
    $rawLines = Get-Content -Path $Path -Encoding utf8
    $changed = $false
    $updated = New-Object System.Collections.Generic.List[string]
    foreach ($line in $rawLines) {
        if ($line -match '^([A-Za-z_][A-Za-z0-9_]*)=(.+)$') {
            $k = $Matches[1]
            $v = $Matches[2]
            $alreadyQuoted = ($v.StartsWith("'") -and $v.EndsWith("'")) -or ($v.StartsWith('"') -and $v.EndsWith('"'))
            if (-not $alreadyQuoted -and $v -match '^[A-Za-z]:\\') {
                $updated.Add("$k=$(Format-DotEnvValue $v)")
                $changed = $true
                continue
            }
        }
        $updated.Add($line)
    }
    if ($changed) {
        [System.IO.File]::WriteAllLines($Path, $updated.ToArray(), [System.Text.UTF8Encoding]::new($false))
        Protect-SecretFile $Path
        Write-SetupLog "Quoted legacy unquoted Windows paths in $Path."
    }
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

function Wait-PgReady([string]$PsqlExe, [int]$Port, [string]$User, [string]$Password, [int]$TimeoutSeconds = 45) {
    for ($i = 0; $i -lt $TimeoutSeconds; $i++) {
        $svc = Get-Service -Name $DbServiceName -ErrorAction SilentlyContinue
        if (-not $svc -or $svc.Status -ne "Running") {
            $state = if ($svc) { $svc.Status } else { "missing" }
            throw "PostgreSQL service '$DbServiceName' stopped unexpectedly (state=$state)."
        }
        $res = Invoke-Psql -PsqlExe $PsqlExe -Arguments @(
            "-h", "127.0.0.1", "-p", "$Port", "-U", $User, "-d", "postgres", "-tAc", "SELECT 1;"
        ) -Password $Password -QuietFailure
        if ($res.ExitCode -eq 0) {
            return $true
        }
        Start-Sleep -Seconds 1
    }
    return $false
}

$PgDataDir = Join-Path $DataDir "pgdata"
try {
    Write-SetupLog "=== Starting patient-adt-server automated setup ==="
    Write-SetupLog "InstallDir=$InstallDir | DataDir=$DataDir | PgPort=$PgPort | HttpPort=$HttpPort | UserSid=$CurrentUserSid"

    foreach ($ident in @($DbName, $DbUser)) {
        if ($ident -notmatch '^[a-zA-Z_][a-zA-Z0-9_]*$') {
            throw "Invalid PostgreSQL identifier '$ident'."
        }
    }

    $ServerExe = Join-Path $InstallDir "patient-adt-server.exe"
    $ServiceScript = Join-Path $InstallDir "install-server-service.ps1"
    $PgDir = Join-Path $InstallDir "pgsql"
    $PgBinDir = Join-Path $PgDir "bin"
    $EnvFile = Join-Path $DataDir ".env"
    $SuperSecretFile = Join-Path $DataDir ".pgpass-super"
    $AppSecretFile = Join-Path $DataDir ".pgpass-app"

    if (-not (Test-Path $ServerExe)) { throw "Missing $ServerExe" }
    if (-not (Test-Path $ServiceScript)) { throw "Missing $ServiceScript" }

    # Ensure existing services are stopped cleanly before adjusting ACLs or refreshing binaries.
    Wait-ServiceStopped -Name $ServiceName -TimeoutSeconds 20
    Wait-ServiceStopped -Name $DbServiceName -TimeoutSeconds 20

    # 1. Install VC++ 2015-2022 Redistributable x64 silently only if runtime DLL is missing.
    $VcDll = Join-Path $env:SystemRoot "System32\vcruntime140_1.dll"
    if (-not (Test-Path $VcDll)) {
        if ($VcRedistExe -and (Test-Path $VcRedistExe)) {
            Write-SetupLog "Installing Microsoft VC++ Redistributable x64 silently..."
            $vcProc = Start-Process -FilePath $VcRedistExe -ArgumentList "/install", "/quiet", "/norestart" -PassThru -WindowStyle Hidden
            if (-not $vcProc.WaitForExit(180000)) {
                & taskkill.exe /F /T /PID $vcProc.Id 2>$null | Out-Null
                throw "VC++ Redistributable timed out after 180 seconds."
            }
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

    # Allow folder-only traverse (no inheritance to secret files) for NETWORK SERVICE
    # and the current user (required when initdb.exe drops BUILTIN\Administrators via CreateRestrictedToken).
    Write-SetupLog "Applying DataDir and pgsql runtime ACLs..."
    $traverseArgs = @($DataDir, "/grant", "*${NetSvcSid}:(X)")
    if ($CurrentUserSid -notin @($SystemSid, $NetSvcSid)) {
        $traverseArgs += "*${CurrentUserSid}:(RX)"
    }
    [void](Invoke-NativeLogged -FilePath "icacls.exe" -Arguments $traverseArgs -Label "icacls DataDir traverse")

    # Ensure portable PostgreSQL binaries/lib/share are readable by NETWORK SERVICE and restricted initdb token.
    $pgBinAclArgs = @($PgDir, "/grant", "*${NetSvcSid}:(OI)(CI)RX")
    if ($CurrentUserSid -notin @($SystemSid, $NetSvcSid)) {
        $pgBinAclArgs += "*${CurrentUserSid}:(OI)(CI)RX"
    }
    $pgBinAclArgs += @("/T", "/Q")
    [void](Invoke-NativeLogged -FilePath "icacls.exe" -Arguments $pgBinAclArgs -Label "icacls pgsql RX")

    # Persist cluster secrets BEFORE initdb so re-runs never lose or ask for passwords.
    $PgSuperPlain = Get-OrCreateSecret -Path $SuperSecretFile -Length 28
    $DbPassword = Get-OrCreateSecret -Path $AppSecretFile -Length 28

    # 3. Initialize private PostgreSQL cluster if not already initialized.
    $PgVersionFile = Join-Path $PgDataDir "PG_VERSION"
    if (-not (Test-Path $PgVersionFile)) {
        # Remove partial/corrupted cluster directory from any prior failed attempt so initdb starts clean.
        if (Test-Path $PgDataDir) {
            Write-SetupLog "Removing incomplete pgdata directory (missing PG_VERSION) before fresh initdb..."
            Remove-Item -Path $PgDataDir -Recurse -Force
        }
        New-Item -ItemType Directory -Path $PgDataDir -Force | Out-Null

        # CRITICAL: Grant CurrentUserSid explicitly on pgdata (NOT just Administrators/SYSTEM),
        # because PostgreSQL's initdb.exe calls CreateRestrictedToken() and strips BUILTIN\Administrators
        # when launched elevated (including WDAGUtilityAccount in Windows Sandbox and CI admin runners).
        $pgDataGrant = @(
            $PgDataDir, "/inheritance:r", "/grant:r",
            "*${SystemSid}:(OI)(CI)F",
            "*${AdminSid}:(OI)(CI)F",
            "*${NetSvcSid}:(OI)(CI)F"
        )
        if ($CurrentUserSid -notin @($SystemSid, $NetSvcSid)) {
            $pgDataGrant += "*${CurrentUserSid}:(OI)(CI)F"
        }
        [void](Invoke-NativeLogged -FilePath "icacls.exe" -Arguments $pgDataGrant -Label "icacls pgdata pre-initdb")

        $PwDir = Join-Path ([System.IO.Path]::GetTempPath()) ("patient-adt-init-" + [guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Path $PwDir -Force | Out-Null
        $PwFile = Join-Path $PwDir "pg.pw"
        try {
            $pwDirGrant = @(
                $PwDir, "/inheritance:r", "/grant:r",
                "*${SystemSid}:(OI)(CI)F",
                "*${AdminSid}:(OI)(CI)F"
            )
            if ($CurrentUserSid -ne $SystemSid) {
                $pwDirGrant += "*${CurrentUserSid}:(OI)(CI)F"
            }
            [void](Invoke-NativeLogged -FilePath "icacls.exe" -Arguments $pwDirGrant -Label "icacls pwdir")

            [System.IO.File]::WriteAllText($PwFile, $PgSuperPlain, [System.Text.UTF8Encoding]::new($false))
            $pwFileGrant = @(
                $PwFile, "/inheritance:r", "/grant:r",
                "*${SystemSid}:(F)",
                "*${AdminSid}:(F)"
            )
            if ($CurrentUserSid -ne $SystemSid) {
                $pwFileGrant += "*${CurrentUserSid}:(R)"
            }
            [void](Invoke-NativeLogged -FilePath "icacls.exe" -Arguments $pwFileGrant -Label "icacls pwfile")

            Write-SetupLog "Initializing private PostgreSQL cluster at $PgDataDir..."
            [void](Invoke-NativeLogged -FilePath $InitDbExe -Arguments @(
                "-D", $PgDataDir,
                "-U", $PgSuperUser,
                "-A", "scram-sha-256",
                "--pwfile=$PwFile",
                "--encoding=UTF8",
                "--locale=C"
            ) -Label "initdb.exe")
        } finally {
            Remove-Item -Path $PwDir -Recurse -Force -ErrorAction SilentlyContinue
        }

        $PgLogDir = Join-Path $PgDataDir "log"
        if (-not (Test-Path $PgLogDir)) {
            New-Item -ItemType Directory -Path $PgLogDir -Force | Out-Null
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
log_filename = 'postgresql-%a.log'
log_rotation_age = 1d
log_truncate_on_rotation = on
"@
        Add-Content -Path $ConfPath -Value $confExtras -Encoding ascii
        Write-SetupLog "Private PostgreSQL cluster initialized cleanly."
    } else {
        Write-SetupLog "Existing private PostgreSQL cluster detected at $PgDataDir — preserving data."
        $PgLogDir = Join-Path $PgDataDir "log"
        if (-not (Test-Path $PgLogDir)) {
            New-Item -ItemType Directory -Path $PgLogDir -Force | Out-Null
        }
    }

    # Ensure NETWORK SERVICE (S-1-5-20) has full control over every file in pgdata after initdb/upgrade.
    Write-SetupLog "Granting NETWORK SERVICE access to pgdata..."
    [void](Invoke-NativeLogged -FilePath "icacls.exe" -Arguments @(
        $PgDataDir, "/grant", "*${NetSvcSid}:(OI)(CI)F", "/T", "/Q"
    ) -Label "icacls pgdata NETWORK SERVICE")

    # 4. Register (or refresh) the dedicated PostgreSQL Windows Service.
    $ExistingDbSvc = Get-Service -Name $DbServiceName -ErrorAction SilentlyContinue
    if ($ExistingDbSvc) {
        Wait-ServiceStopped -Name $DbServiceName -TimeoutSeconds 20
        [void](Invoke-NativeLogged -FilePath $PgCtlExe -Arguments @("unregister", "-N", $DbServiceName) -Label "pg_ctl unregister")
        Start-Sleep -Seconds 1
    }

    Write-SetupLog "Registering Windows Service '$DbServiceName'..."
    [void](Invoke-NativeLogged -FilePath $PgCtlExe -Arguments @(
        "register",
        "-N", $DbServiceName,
        "-U", "NT AUTHORITY\NETWORK SERVICE",
        "-D", $PgDataDir,
        "-S", "auto",
        "-o", "-p $PgPort"
    ) -Label "pg_ctl register")
    [void](Invoke-NativeLogged -FilePath "sc.exe" -Arguments @("description", $DbServiceName, "Private PostgreSQL 16 database engine for patient-adt") -Label "sc description db")
    [void](Invoke-NativeLogged -FilePath "sc.exe" -Arguments @("failure", $DbServiceName, "reset=", "86400", "actions=", "restart/5000/restart/5000/restart/5000") -Label "sc failure db")
    [void](Invoke-NativeLogged -FilePath "sc.exe" -Arguments @("failureflag", $DbServiceName, "1") -Label "sc failureflag db")

    Start-Service -Name $DbServiceName
    Write-SetupLog "Waiting for PostgreSQL service '$DbServiceName' on port $PgPort..."
    if (-not (Wait-PgReady -PsqlExe $PsqlExe -Port $PgPort -User $PgSuperUser -Password $PgSuperPlain -TimeoutSeconds 45)) {
        throw "PostgreSQL service did not become ready on 127.0.0.1:$PgPort."
    }

    # 5. Ensure dedicated app role and database exist.
    $roleRes = Invoke-Psql -PsqlExe $PsqlExe -Arguments @(
        "-h", $PgHost, "-p", "$PgPort", "-U", $PgSuperUser, "-d", "postgres",
        "-tAc", "SELECT 1 FROM pg_roles WHERE rolname = '$DbUser';"
    ) -Password $PgSuperPlain
    if ($roleRes.ExitCode -ne 0) { throw "Failed to query pg_roles (exit $($roleRes.ExitCode))." }

    if ($roleRes.StdOut -eq "1") {
        $sqlRes = Invoke-Psql -PsqlExe $PsqlExe -Arguments @(
            "-h", $PgHost, "-p", "$PgPort", "-U", $PgSuperUser, "-d", "postgres",
            "-v", "ON_ERROR_STOP=1", "-c", "ALTER ROLE $DbUser WITH LOGIN PASSWORD '$DbPassword';"
        ) -Password $PgSuperPlain
    } else {
        $sqlRes = Invoke-Psql -PsqlExe $PsqlExe -Arguments @(
            "-h", $PgHost, "-p", "$PgPort", "-U", $PgSuperUser, "-d", "postgres",
            "-v", "ON_ERROR_STOP=1", "-c", "CREATE ROLE $DbUser WITH LOGIN PASSWORD '$DbPassword';"
        ) -Password $PgSuperPlain
    }
    if ($sqlRes.ExitCode -ne 0) { throw "Failed to configure role '$DbUser' (exit $($sqlRes.ExitCode))." }

    $dbRes = Invoke-Psql -PsqlExe $PsqlExe -Arguments @(
        "-h", $PgHost, "-p", "$PgPort", "-U", $PgSuperUser, "-d", "postgres",
        "-tAc", "SELECT 1 FROM pg_database WHERE datname = '$DbName';"
    ) -Password $PgSuperPlain
    if ($dbRes.ExitCode -ne 0) { throw "Failed to query pg_database (exit $($dbRes.ExitCode))." }

    if ($dbRes.StdOut -ne "1") {
        $createDbRes = Invoke-Psql -PsqlExe $PsqlExe -Arguments @(
            "-h", $PgHost, "-p", "$PgPort", "-U", $PgSuperUser, "-d", "postgres",
            "-v", "ON_ERROR_STOP=1", "-c", "CREATE DATABASE $DbName OWNER $DbUser;"
        ) -Password $PgSuperPlain
        if ($createDbRes.ExitCode -ne 0) { throw "Failed to create database '$DbName' (exit $($createDbRes.ExitCode))." }
    }
    Write-SetupLog "Database '$DbName' and role '$DbUser' ready."

    # 6. Write .env in ProgramData\patient-adt (preserve existing settings on upgrade).
    if (-not (Test-Path $EnvFile)) {
        $DatabaseUrl = "postgres://${DbUser}:${DbPassword}@${PgHost}:${PgPort}/${DbName}"
        $LogsDir = Join-Path $DataDir "logs"
        $BackupDir = Join-Path $DataDir "backups"
        $UpdatesDir = Join-Path $DataDir "updates"

        $envLines = @(
            "DATABASE_URL=$(Format-DotEnvValue $DatabaseUrl)",
            "BIND_ADDR=0.0.0.0",
            "PORT=$HttpPort",
            "DISCOVERY_ENABLED=true",
            "DISCOVERY_PORT=$DiscoveryPort",
            "MIN_SUPPORTED_CLIENT_VERSION=0.1.0",
            "SESSION_TTL_HOURS=16",
            "LOGS_DIR=$(Format-DotEnvValue $LogsDir)",
            "RUST_LOG=patient_adt_server=info,tower_http=info",
            "UPDATES_DIR=$(Format-DotEnvValue $UpdatesDir)",
            "BACKUP_ENABLED=true",
            "BACKUP_DIR=$(Format-DotEnvValue $BackupDir)",
            "BACKUP_RETENTION_DAYS=30",
            "BACKUP_DAILY_HOUR_UTC=2",
            "PG_DUMP_PATH=$(Format-DotEnvValue $PgDumpExe)"
        )
        [System.IO.File]::WriteAllLines($EnvFile, $envLines, [System.Text.UTF8Encoding]::new($false))
        Protect-SecretFile $EnvFile
        Write-SetupLog "Created configuration file at $EnvFile."
    } else {
        Repair-ExistingEnvQuoting -Path $EnvFile
        Write-SetupLog "Preserved existing configuration file at $EnvFile."
    }

    # 7. Register auto-restarting patient-adt-server Windows Service (dependent on DB service) + LocalSubnet Firewall.
    Write-SetupLog "Installing Windows Service '$ServiceName' and LocalSubnet firewall rules..."
    [void](Invoke-NativeLogged -FilePath "powershell.exe" -Arguments @(
        "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
        "-File", $ServiceScript,
        "-ServerExe", $ServerExe,
        "-EnvFile", $EnvFile,
        "-ServiceName", $ServiceName,
        "-DependOnService", $DbServiceName,
        "-HttpPort", "$HttpPort",
        "-DiscoveryPort", "$DiscoveryPort"
    ) -Label "install-server-service.ps1")

    # 8. Verify GET /api/v1/health responds cleanly with DB connected.
    Write-SetupLog "Checking /api/v1/health on 127.0.0.1:$HttpPort..."
    $healthy = $false
    $lastHealthErr = ""
    for ($i = 0; $i -lt 30; $i++) {
        try {
            $resp = Invoke-RestMethod -Uri "http://127.0.0.1:$HttpPort/api/v1/health" -TimeoutSec 2
            if ($resp.db_connected -eq $true) {
                $healthy = $true
                break
            }
            $lastHealthErr = "status=$($resp.status), db_connected=$($resp.db_connected)"
            Start-Sleep -Milliseconds 500
        } catch {
            $lastHealthErr = $_.Exception.Message
            Start-Sleep -Milliseconds 500
        }
    }

    if (-not $healthy) {
        throw "Service '$ServiceName' started, but /api/v1/health did not confirm DB connectivity (last error: $lastHealthErr)."
    }

    $okStamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    [System.IO.File]::WriteAllText($OkFlagFile, "OK $okStamp`n", [System.Text.UTF8Encoding]::new($false))
    Write-SetupLog "SUCCESS: patient-adt-server is healthy and listening on port $HttpPort (UDP discovery $DiscoveryPort)."
    exit 0
} catch {
    Write-SetupLog "ERROR: $($_.Exception.Message)"
    Write-SetupLog $_.ScriptStackTrace
    if (Test-Path $PgDataDir) {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $aclDump = & icacls.exe $PgDataDir 2>&1
            $aclLines = @($aclDump | ForEach-Object { "ACL: $($_.ToString())" })
            Append-SetupLogLines $aclLines
        } catch {
            Write-SetupLog "WARNING: failed to dump pgdata ACL: $($_.Exception.Message)"
        } finally {
            $ErrorActionPreference = $prevPref
        }
        $pgLogDir = Join-Path $PgDataDir "log"
        if (Test-Path $pgLogDir) {
            try {
                $latestPgLog = Get-ChildItem -Path $pgLogDir -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
                if ($latestPgLog) {
                    $tail = @("--- Tail of $($latestPgLog.Name) ---") + @(Get-Content -Path $latestPgLog.FullName -Tail 30)
                    Append-SetupLogLines $tail
                }
            } catch {
                Write-SetupLog "WARNING: failed to tail PostgreSQL log: $($_.Exception.Message)"
            }
        }
    }
    $srvLogDir = Join-Path $DataDir "logs"
    $startupErrLog = Join-Path $srvLogDir "startup-error.log"
    if (Test-Path $startupErrLog) {
        try {
            $tail = @("--- Tail of startup-error.log ---") + @(Get-Content -Path $startupErrLog -Tail 20)
            Append-SetupLogLines $tail
        } catch {
            Write-SetupLog "WARNING: failed to tail startup-error.log: $($_.Exception.Message)"
        }
    }
    try {
        $latestSrvLog = Get-ChildItem -Path $srvLogDir -Filter "patient-adt-server.log*" -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($latestSrvLog) {
            $tail = @("--- Tail of $($latestSrvLog.Name) ---") + @(Get-Content -Path $latestSrvLog.FullName -Tail 30)
            Append-SetupLogLines $tail
        }
    } catch {
        Write-SetupLog "WARNING: failed to tail server log: $($_.Exception.Message)"
    }
    exit 1
}
