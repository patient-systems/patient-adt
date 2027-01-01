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
    if ($Existing.Status -ne "Stopped") {
        Write-Host "Stopping existing service '$ServiceName'..."
        Stop-Service -Name $ServiceName -Force
        Start-Sleep -Seconds 2
    }
    Write-Host "Removing existing service definition..."
    sc.exe delete $ServiceName | Out-Null
    Start-Sleep -Seconds 2
}

$BinPath = "`"$ResolvedExe`" --service"
Write-Host "Creating Windows Service '$ServiceName' -> $BinPath"
$scArgs = @("create", $ServiceName, "binPath=", $BinPath, "start=", "auto", "DisplayName=", $DisplayName)
if ($DependOnService) {
    $scArgs += @("depend=", $DependOnService)
}
& sc.exe @scArgs | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Failed to create Windows Service." }

sc.exe description $ServiceName "Hospital Patient Admission & Discharge API server (patient-adt)" | Out-Null

# Configure automatic restart after 5 seconds on failure
sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/5000/restart/5000 | Out-Null
sc.exe failureflag $ServiceName 1 | Out-Null

# Allow LAN subnet traffic regardless of whether Windows classified the Ethernet/Wi-Fi as Private, Domain, or Public.
$HttpRule = "patient-adt-http-$HttpPort"
$UdpRule = "patient-adt-discovery-$DiscoveryPort"

Remove-NetFirewallRule -DisplayName $HttpRule -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $HttpRule -Direction Inbound -Protocol TCP -LocalPort $HttpPort -RemoteAddress LocalSubnet -Profile Any -Action Allow | Out-Null

Remove-NetFirewallRule -DisplayName $UdpRule -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $UdpRule -Direction Inbound -Protocol UDP -LocalPort $DiscoveryPort -RemoteAddress LocalSubnet -Profile Any -Action Allow | Out-Null

if (Test-Path $EnvFile) {
    Write-Host "Starting service '$ServiceName'..."
    Start-Service -Name $ServiceName
    Get-Service -Name $ServiceName | Format-Table -AutoSize
} else {
    Write-Host "Service installed. Create '$EnvFile' and start the service."
}
