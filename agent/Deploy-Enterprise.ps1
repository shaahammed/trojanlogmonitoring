<#
.SYNOPSIS
    Deploys NexKhad Agent to a list of computers using PowerShell Remoting or psexec.

.DESCRIPTION
    This script installs the NexKhad Agent MSI on remote computers.
    It supports reading computer names from a file or Active Directory.
    Requires WinRM enabled or Administrative Shares (C$) accessible.

.PARAMETER ComputerName
    Single computer to deploy to.

.PARAMETER ComputerList
    Path to a text file containing computer names (one per line).

.PARAMETER OU
    Active Directory OU Distinguished Name to query computers from.

.PARAMETER InstallerPath
    Path to the NexKhadAgent.msi file.

.PARAMETER ServerURL
    The NexKhad server URL (e.g., http://myserver:3000).

.EXAMPLE
    .\Deploy-Enterprise.ps1 -ComputerName "PC001" -InstallerPath ".\NexKhadAgent.msi" -ServerURL "http://server:3000"

.EXAMPLE
    .\Deploy-Enterprise.ps1 -ComputerList ".\targets.txt" -InstallerPath ".\NexKhadAgent.msi" -ServerURL "http://server:3000"
#>

param(
    [string]$ComputerName,
    [string]$ComputerList,
    [string]$OU,
    [Parameter(Mandatory = $true)]
    [string]$InstallerPath,
    [Parameter(Mandatory = $true)]
    [string]$ServerURL,
    [switch]$Force
)

# Helper function to install on a single machine
function Install-RemoteAgent {
    param($Target, $MsiPath, $Url)
    
    Write-Host "Processing $Target..." -NoNewline
    
    if (-not (Test-Connection -ComputerName $Target -Count 1 -Quiet)) {
        Write-Host " OFFLINE" -ForegroundColor Red
        return
    }
    
    try {
        # Create temp folder
        $remotePath = "\\$Target\C$\Windows\Temp\NexKhad"
        if (-not (Test-Path $remotePath)) {
            New-Item -ItemType Directory -Path $remotePath -ErrorAction Stop | Out-Null
        }
        
        # Copy MSI
        Copy-Item -Path $MsiPath -Destination "$remotePath\NexKhadAgent.msi" -Force -ErrorAction Stop
        
        # Install via Invoke-Command
        Invoke-Command -ComputerName $Target -ScriptBlock {
            param($url)
            $msi = "C:\Windows\Temp\NexKhad\NexKhadAgent.msi"
            $log = "C:\Windows\Temp\NexKhad\install.log"
            
            Start-Process "msiexec.exe" -ArgumentList "/i `"$msi`" /qn SERVERURL=`"$url`" /L*V `"$log`"" -Wait -NoNewWindow
        } -ArgumentList $Url -ErrorAction Stop
        
        Write-Host " INSTALLED" -ForegroundColor Green
    }
    catch {
        Write-Host " FAILED: $_" -ForegroundColor Red
    }
}

# Main Logic
$targets = @()

if ($ComputerName) {
    $targets += $ComputerName
}

if ($ComputerList -and (Test-Path $ComputerList)) {
    $targets += Get-Content $ComputerList
}

if ($OU) {
    if (Get-Command Get-ADComputer -ErrorAction SilentlyContinue) {
        $targets += (Get-ADComputer -SearchBase $OU -Filter *).Name
    }
    else {
        Write-Warning "ActiveDirectory module not found. Cannot query OU."
    }
}

if ($targets.Count -eq 0) {
    Write-Warning "No targets specified."
    exit
}

Write-Host "Starting deployment to $($targets.Count) computers..."
Write-Host "Server URL: $ServerURL"
Write-Host "Installer: $InstallerPath"
echo ""

foreach ($pc in $targets) {
    Install-RemoteAgent -Target $pc -MsiPath $InstallerPath -Url $ServerURL
}

Write-Host "Deployment complete."
