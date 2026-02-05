param(
    [string]$ServerURL,
    [string]$Department = "GPO-Deploy",
    [string]$Location = "Enterprise"
)

# This script is intended to be run as a Startup Script in GPO
# It checks if the agent is already installed, if not, it installs it from a central share.

$CentralShare = "\\YOUR-SERVER\NexKhad-Agent" # Update this to your network share
$LocalPath = "C:\NexKhad"
$ConfigFile = "$LocalPath\config.json"

if (-not (Test-Path $ConfigFile)) {
    Write-Host "Agent not found. Installing from $CentralShare..."
    
    if (-not (Test-Path $LocalPath)) { New-Item -ItemType Directory -Path $LocalPath -Force }
    
    Copy-Item -Path "$CentralShare\*" -Destination $LocalPath -Recurse -Force
    
    Set-Location $LocalPath
    powershell -ExecutionPolicy Bypass -File .\NexKhadAgent.ps1 -Install -ServerURL $ServerURL -Department $Department -Location $Location
}
else {
    Write-Host "Agent already installed. Skipping."
}
