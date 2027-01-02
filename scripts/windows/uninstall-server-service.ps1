#Requires -RunAsAdministrator
param(
    [string]$ServiceName = "patient-adt-server",
    [string]$DbServiceName = "patient-adt-postgres",
    [int]$HttpPort = 8080,
    [int]$DiscoveryPort = 47821,
    [switch]$RemoveDatabaseService
)

$ErrorActionPreference = "Stop"

function Wait-And-DeleteService([string]$Name, [int]$TimeoutSeconds = 20) {
    $svc = Get-Service -Name $Name -ErrorAction SilentlyContinue
    if (-not $svc) {
        Write-Output "Service '$Name' is not installed."
        return
    }
    if ($svc.Status -ne "Stopped") {
        Stop-Service -Name $Name -Force -ErrorAction SilentlyContinue
        $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
        while ((Get-Date) -lt $deadline) {
            $svc.Refresh()
            if ($svc.Status -eq "Stopped") { break }
            Start-Sleep -Milliseconds 400
        }
    }
    & sc.exe delete $Name | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "sc.exe delete '$Name' exited with code $LASTEXITCODE."
    } else {
        Write-Output "Removed service '$Name'."
    }
}

Wait-And-DeleteService -Name $ServiceName -TimeoutSeconds 20

if ($RemoveDatabaseService) {
    Wait-And-DeleteService -Name $DbServiceName -TimeoutSeconds 20
    Write-Output "Database files in ProgramData\patient-adt preserved."
}

Remove-NetFirewallRule -DisplayName "patient-adt-http-$HttpPort" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "patient-adt-discovery-$DiscoveryPort" -ErrorAction SilentlyContinue
Write-Output "Removed firewall rules (if present)."
