# NexKhad PC Agent Installer
# Run as Administrator

param(
    [string]$ServerIP = "localhost",
    [int]$ServerPort = 5000
)

$ErrorActionPreference = "Continue"

Write-Host ""
Write-Host "╔═══════════════════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║         🛡️  NexKhad PC Agent Installer                     ║" -ForegroundColor Cyan
Write-Host "╚═══════════════════════════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

# Get system info
$hostname = $env:COMPUTERNAME
$username = $env:USERNAME
$osInfo = Get-CimInstance Win32_OperatingSystem
$cpuInfo = Get-CimInstance Win32_Processor
$memory = [math]::Round($osInfo.TotalVisibleMemorySize / 1MB, 1)

# Get IP addresses
$ips = Get-NetIPAddress -AddressFamily IPv4 | 
Where-Object { $_.InterfaceAlias -notmatch "Loopback" -and $_.IPAddress -ne "127.0.0.1" } |
Select-Object -ExpandProperty IPAddress

Write-Host "📊 System Information:" -ForegroundColor Green
Write-Host "───────────────────────────────────────────────────"
Write-Host "  💻 Hostname:    $hostname"
Write-Host "  👤 Username:    $username"
Write-Host "  🖥️  OS:          $($osInfo.Caption)"
Write-Host "  ⚙️  CPU:         $($cpuInfo.Name)"
Write-Host "  🧠 Memory:      $memory GB"
Write-Host "  🌐 IP Address:  $($ips -join ', ')"
Write-Host "───────────────────────────────────────────────────"
Write-Host ""

# Check if running as admin
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "⚠️  Warning: Not running as Administrator. Some features may be limited." -ForegroundColor Yellow
    Write-Host ""
}

# Installation directory
$installDir = "C:\NexKhad"
$agentScript = "$installDir\agent.ps1"
$configFile = "$installDir\config.json"

Write-Host "📁 Installing to: $installDir" -ForegroundColor Cyan
Write-Host ""

# Create installation directory
if (-not (Test-Path $installDir)) {
    New-Item -ItemType Directory -Path $installDir -Force | Out-Null
    Write-Host "  ✅ Created installation directory" -ForegroundColor Green
}

# Create configuration file
$config = @{
    ServerIP    = $ServerIP
    ServerPort  = $ServerPort
    PCId        = "$hostname-$([guid]::NewGuid().ToString().Substring(0,8))"
    Hostname    = $hostname
    Username    = $username
    OS          = $osInfo.Caption
    Memory      = $memory
    IPs         = $ips
    InstallDate = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
} | ConvertTo-Json

$config | Out-File -FilePath $configFile -Encoding UTF8
Write-Host "  ✅ Created configuration file" -ForegroundColor Green

# Create agent script
$agentCode = @'
# NexKhad PC Agent
# Runs in background and sends data to server

$config = Get-Content "C:\NexKhad\config.json" | ConvertFrom-Json
$serverUrl = "http://$($config.ServerIP):$($config.ServerPort)"

function Get-SystemData {
    $os = Get-CimInstance Win32_OperatingSystem
    $cpu = Get-CimInstance Win32_Processor
    $memory = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
    $freeMemory = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
    
    $ips = Get-NetIPAddress -AddressFamily IPv4 | 
           Where-Object { $_.InterfaceAlias -notmatch "Loopback" -and $_.IPAddress -ne "127.0.0.1" } |
           ForEach-Object { @{ interface = $_.InterfaceAlias; ip = $_.IPAddress } }
    
    $apps = (Get-Process | Where-Object { $_.MainWindowTitle -ne '' }).Count
    $software = (Get-ItemProperty HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue | 
                 Where-Object { $_.DisplayName }).Count
    
    return @{
        hostname = $env:COMPUTERNAME
        username = $env:USERNAME
        osName = $os.Caption
        totalMemory = $memory
        freeMemory = $freeMemory
        cpuName = $cpu.Name
        cpuCount = $cpu.NumberOfCores
        uptime = [math]::Round((Get-Date) - $os.LastBootUpTime | Select-Object -ExpandProperty TotalHours)
        ipAddresses = $ips
        runningApps = $apps
        installedSoftware = $software
    }
}

while ($true) {
    try {
        $data = Get-SystemData
        $body = $data | ConvertTo-Json -Depth 10
        
        # Send update to server
        Invoke-RestMethod -Uri "$serverUrl/api/update/$($config.PCId)" -Method POST -Body $body -ContentType "application/json" -TimeoutSec 10
        
        Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Data sent to $serverUrl" -ForegroundColor Green
    }
    catch {
        Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Failed to connect: $_" -ForegroundColor Red
    }
    
    # Wait 30 seconds before next update
    Start-Sleep -Seconds 30
}
'@

$agentCode | Out-File -FilePath $agentScript -Encoding UTF8
Write-Host "  ✅ Created agent script" -ForegroundColor Green

# Create startup shortcut (optional)
$startupFolder = [Environment]::GetFolderPath("Startup")
$shortcutPath = "$startupFolder\NexKhad Agent.lnk"

try {
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = "powershell.exe"
    $shortcut.Arguments = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$agentScript`""
    $shortcut.WorkingDirectory = $installDir
    $shortcut.IconLocation = "shell32.dll,13"
    $shortcut.Save()
    Write-Host "  ✅ Created startup shortcut" -ForegroundColor Green
}
catch {
    Write-Host "  ⚠️  Could not create startup shortcut" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "═══════════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host "  ✅ Installation Complete!" -ForegroundColor Green
Write-Host "═══════════════════════════════════════════════════════════" -ForegroundColor Green
Write-Host ""
Write-Host "📋 Summary:" -ForegroundColor Cyan
Write-Host "  📁 Install Directory: $installDir"
Write-Host "  🔧 Config File:       $configFile"
Write-Host "  🤖 Agent Script:      $agentScript"
Write-Host "  🌐 Server URL:        http://${ServerIP}:${ServerPort}"
Write-Host "  🆔 PC ID:             $($config | ConvertFrom-Json | Select-Object -ExpandProperty PCId)"
Write-Host ""
Write-Host "🚀 To start the agent manually:" -ForegroundColor Yellow
Write-Host "   powershell -ExecutionPolicy Bypass -File `"$agentScript`""
Write-Host ""

# Start agent now
$startNow = Read-Host "Start the agent now? (Y/N)"
if ($startNow -eq "Y" -or $startNow -eq "y") {
    Write-Host ""
    Write-Host "🚀 Starting NexKhad Agent..." -ForegroundColor Green
    Start-Process powershell -ArgumentList "-ExecutionPolicy Bypass -File `"$agentScript`""
    Write-Host "  Agent started in background!" -ForegroundColor Green
}

Write-Host ""
Write-Host "Press any key to exit..."
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
