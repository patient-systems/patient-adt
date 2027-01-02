#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Installs and starts patient-adt-server.exe as an auto-restarting Windows Service
    and configures Windows Firewall rules for LAN HTTP API and UDP auto-discovery.
    Firewall rules allow LocalSubnet across Private, Domain, AND Public Windows profiles
    so hospital PCs whose LAN adapter is marked "Public" still discover and connect cleanly.
#>
param(
    [string]$ServerExe = "$PSScriptRoot\patient-adt-server.exe",
    [string]$EnvFile = "",
    [string]$ServiceName = "patient-adt-server",
    [string]$DisplayName = "Patient ADT Server",
    [string]$DependOnService = "",
    [int]$HttpPort = 8080,
    [int]$DiscoveryPort = 47821
)

$ErrorActionPreference = "Stop"

function Wait-ServiceStopped([string]$Name, [int]$TimeoutSeconds = 20) {
    $svc = Get-Service -Name $Name -ErrorAction SilentlyContinue
    if (-not $svc -or $svc.Status -eq "Stopped") { return }
    Write-Output "Stopping existing service '$Name'..."
    Stop-Service -Name $Name -Force -ErrorAction SilentlyContinue
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $svc.Refresh()
        if ($svc.Status -eq "Stopped") { return }
        Start-Sleep -Milliseconds 400
    }
}

$ResolvedExe = (Resolve-Path -Path $ServerExe).Path
$InstallDir = Split-Path -Path $ResolvedExe -Parent
if (-not $EnvFile) {
    $ProgramDataEnv = Join-Path $env:ProgramData "patient-adt\.env"
    if (Test-Path $ProgramDataEnv) {
        $EnvFile = $ProgramDataEnv
    } else {
        $EnvFile = Join-Path $InstallDir ".env"
    }
}

if (-not (Test-Path $EnvFile)) {
    Write-Warning "No .env file found at $EnvFile. Configure DATABASE_URL before starting."
}

$Existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($Existing) {
    Wait-ServiceStopped -Name $ServiceName -TimeoutSeconds 20
    Write-Output "Removing existing service definition..."
    & sc.exe delete $ServiceName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "sc.exe delete '$ServiceName' failed with exit code $LASTEXITCODE." }
    $deadline = (Get-Date).AddSeconds(10)
    while ((Get-Date) -lt $deadline) {
        if (-not (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue)) { break }
        Start-Sleep -Milliseconds 300
    }
}

# Use New-Service instead of sc.exe create so embedded quotes around paths containing spaces
# (e.g. C:\Program Files\...) are never stripped by Windows PowerShell 5.1 argument quoting.
$BinPath = "`"$ResolvedExe`" --service"
Write-Output "Creating Windows Service '$ServiceName' -> $BinPath"
$svcParams = @{
    Name           = $ServiceName
    BinaryPathName = $BinPath
    StartupType    = "Automatic"
    DisplayName    = $DisplayName
    Description    = "Hospital Patient Admission & Discharge API server (patient-adt)"
}
if ($DependOnService) {
    $svcParams["DependsOn"] = @($DependOnService)
}
New-Service @svcParams | Out-Null

# Configure automatic restart after 5 seconds on failure
& sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/5000/restart/5000 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "sc.exe failure failed with exit code $LASTEXITCODE." }
& sc.exe failureflag $ServiceName 1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "sc.exe failureflag failed with exit code $LASTEXITCODE." }

# Allow LAN subnet traffic regardless of whether Windows classified the Ethernet/Wi-Fi as Private, Domain, or Public.
$HttpRule = "patient-adt-http-$HttpPort"
$UdpRule = "patient-adt-discovery-$DiscoveryPort"

Remove-NetFirewallRule -DisplayName $HttpRule -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $HttpRule -Direction Inbound -Protocol TCP -LocalPort $HttpPort -RemoteAddress LocalSubnet -Profile Any -Action Allow | Out-Null

Remove-NetFirewallRule -DisplayName $UdpRule -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $UdpRule -Direction Inbound -Protocol UDP -LocalPort $DiscoveryPort -RemoteAddress LocalSubnet -Profile Any -Action Allow | Out-Null

if (Test-Path $EnvFile) {
    Write-Output "Starting service '$ServiceName'..."
    Start-Service -Name $ServiceName
    (Get-Service -Name $ServiceName | Format-Table -AutoSize | Out-String).Trim()
} else {
    Write-Output "Service installed. Create '$EnvFile' and start the service."
}
