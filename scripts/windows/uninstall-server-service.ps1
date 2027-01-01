#Requires -RunAsAdministrator
param(
    [string]$ServiceName = "patient-adt-server",
    [string]$DbServiceName = "patient-adt-postgres",
    [int]$HttpPort = 8080,
    [int]$DiscoveryPort = 47821,
    [switch]$RemoveDatabaseService
)

$ErrorActionPreference = "Stop"

$Existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($Existing) {
    if ($Existing.Status -ne "Stopped") {
        Stop-Service -Name $ServiceName -Force
        Start-Sleep -Seconds 2
    }
    sc.exe delete $ServiceName | Out-Null
    Write-Host "Removed service '$ServiceName'."
} else {
    Write-Host "Service '$ServiceName' is not installed."
}

if ($RemoveDatabaseService) {
    $DbSvc = Get-Service -Name $DbServiceName -ErrorAction SilentlyContinue
    if ($DbSvc) {
        if ($DbSvc.Status -ne "Stopped") {
            Stop-Service -Name $DbServiceName -Force
            Start-Sleep -Seconds 2
        }
        sc.exe delete $DbServiceName | Out-Null
        Write-Host "Removed service '$DbServiceName' (database files in ProgramData\patient-adt preserved)."
    }
}

Remove-NetFirewallRule -DisplayName "patient-adt-http-$HttpPort" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "patient-adt-discovery-$DiscoveryPort" -ErrorAction SilentlyContinue
Write-Host "Removed firewall rules (if present)."
