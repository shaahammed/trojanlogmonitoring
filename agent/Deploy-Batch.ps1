param(
    [string]$ServerURL,
    [string]$Target,
    [string]$Department = "Remote-Deploy",
    [string]$Location = "Network"
)

Write-Host "Attempting remote deployment to $Target..." -ForegroundColor Cyan

# Define local agent path as source
$sourcePath = $PSScriptRoot
if (-not (Test-Path "$sourcePath\NexKhadAgent.ps1")) {
    $sourcePath = "C:\NexKhad"
}

try {
    # Check if target is reachable
    if (-not (Test-Connection -ComputerName $Target -Count 1 -Quiet)) {
        throw "Target $Target is not reachable via Ping."
    }

    # Remote Installation Logic (using WinRM / PSRemoting)
    # Note: In a real environment, this depends on WinRM being enabled.
    # We could also use PSExec logic if needed.
    
    $destinationPath = "C:\NexKhad"
    
    # 1. Create directory on target
    Invoke-Command -ComputerName $Target -ScriptBlock {
        param($path)
        if (-not (Test-Path $path)) { New-Item -ItemType Directory -Path $path -Force }
    } -ArgumentList $destinationPath

    # 2. Copy the agent script
    Copy-Item -Path "$sourcePath\NexKhadAgent.ps1" -Destination "\\$Target\C$\NexKhad\NexKhadAgent.ps1" -Force

    # 3. Trigger Installation remotely
    Invoke-Command -ComputerName $Target -ScriptBlock {
        param($url, $dept, $loc)
        Set-Location C:\NexKhad
        powershell -ExecutionPolicy Bypass -File .\NexKhadAgent.ps1 -Install -ServerURL $url -Department $dept -Location $loc
    } -ArgumentList $ServerURL, $Department, $Location

    Write-Host "Successfully deployed NexKhad Agent to $Target" -ForegroundColor Green
    return $true
}
catch {
    Write-Error "Deployment to $Target failed: $_"
    return $false
}
