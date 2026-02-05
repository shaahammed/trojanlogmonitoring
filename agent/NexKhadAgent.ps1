# ============================================
# NEXKHAD PC AGENT - Enterprise Edition v2.1
# With Application, Software & License Details
# ============================================

param(
    [string]$ServerURL = "http://trojan.nexkhad.com:8080",
    [string]$Department = "",
    [string]$Location = "",
    [int]$IntervalSeconds = 60,
    [switch]$Install,
    [switch]$Uninstall,
    [switch]$RunOnce
)

$ErrorActionPreference = "SilentlyContinue"
$AgentVersion = "2.1.0"
$AgentPath = "D:\PC_save"
$ConfigFile = "$AgentPath\config.json"
$LogFile = "$AgentPath\agent.log"
$LogQueueFile = "$AgentPath\pending_logs.json"

# ============================================
# LOGGING & SYNC
# ============================================
function Write-AgentLog {
    param([string]$Message, [string]$Level = "INFO", [string]$Type = "agent_event")
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $isoTimestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $logEntry = "[$timestamp] [$Level] $Message"
    
    # Save to local text log
    Add-Content -Path $LogFile -Value $logEntry -ErrorAction SilentlyContinue
    
    # Console output
    switch ($Level) {
        "ERROR" { Write-Host $logEntry -ForegroundColor Red }
        "WARNING" { Write-Host $logEntry -ForegroundColor Yellow }
        "SUCCESS" { Write-Host $logEntry -ForegroundColor Green }
        "CRITICAL" { Write-Host $logEntry -ForegroundColor Magenta -BackgroundColor White }
        default { Write-Host $logEntry }
    }

    # Queue for server sync
    Queue-LogForServer -LogItem @{
        timestamp = $isoTimestamp
        level     = $Level.ToLower()
        type      = $Type
        message   = $Message
        metadata  = @{ agent_version = $AgentVersion; hostname = $env:COMPUTERNAME }
    }
}

function Queue-LogForServer {
    param([hashtable]$LogItem)
    
    $queue = @()
    if (Test-Path $LogQueueFile) {
        try { 
            $content = Get-Content $LogQueueFile -Raw
            if ($content) { $queue = $content | ConvertFrom-Json }
        }
        catch { $queue = @() }
    }
    
    # Ensure $queue is an array
    $queue = @($queue)
    $queue += $LogItem
    
    # Keep queue size reasonable (max 1000 logs)
    if ($queue.Count -gt 1000) { $queue = $queue | Select-Object -Last 1000 }
    
    $queue | ConvertTo-Json -Depth 10 | Set-Content $LogQueueFile -Force -ErrorAction SilentlyContinue
}

function Sync-LogsToServer {
    param([string]$ServerURL, [string]$PCId)
    
    if (-not (Test-Path $LogQueueFile)) { return }
    
    try {
        $logs = Get-Content $LogQueueFile | ConvertFrom-Json
        if (-not $logs -or $logs.Count -eq 0) { return }
        
        $body = @{ logs = $logs } | ConvertTo-Json -Depth 10
        $response = Invoke-RestMethod -Uri "$ServerURL/api/agent/logs/$PCId" -Method POST -Body $body -ContentType "application/json" -TimeoutSec 15
        
        if ($response.success) {
            Remove-Item $LogQueueFile -ErrorAction SilentlyContinue
            Write-Host "[SUCCESS] Synced $($logs.Count) buffered logs to server" -ForegroundColor Gray
        }
    }
    catch {
        # Keep logs in queue for next retry
    }
}

# ============================================
# INSTALLATION
# ============================================
function Install-Agent {
    Write-Host ""
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host "  NEXKHAD AGENT INSTALLATION v$AgentVersion" -ForegroundColor Cyan
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
    
    try {
        Write-AgentLog "Installation started on $env:COMPUTERNAME" "INFO" "install_start"
        
        if (-not (Test-Path $AgentPath)) {
            New-Item -ItemType Directory -Path $AgentPath -Force | Out-Null
            Write-AgentLog "Created agent directory: $AgentPath" "INFO" "install_step"
        }
        
        $scriptPath = $MyInvocation.ScriptName
        if ($scriptPath) {
            Copy-Item $scriptPath "$AgentPath\NexKhadAgent.ps1" -Force
            Write-AgentLog "Copied agent script to $AgentPath" "INFO" "install_step"
        }
        
        $pcId = "$env:COMPUTERNAME-$(([guid]::NewGuid()).ToString().Substring(0,8))"
        $installingUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
        
        $config = @{
            PCId           = $pcId
            ServerURL      = $ServerURL
            Department     = $Department
            Location       = $Location
            Interval       = $IntervalSeconds
            InstallDate    = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
            InstallingUser = $installingUser
            Version        = $AgentVersion
        } | ConvertTo-Json
        
        $config | Out-File $ConfigFile -Encoding UTF8 -Force
        Write-AgentLog "Configuration saved for PC ID: $pcId" "SUCCESS" "install_step"
        
        # Immediate registration to let server know we exist
        $regData = Get-SystemData
        $regData["pcId"] = $pcId
        $regData["department"] = $Department
        $regData["location"] = $Location
        $regData["status"] = 'online'
        $regData["installingUser"] = $installingUser
        $regData["installDate"] = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
        $regData["agentVersion"] = $AgentVersion
        
        try {
            Invoke-RestMethod -Uri "$ServerURL/api/agent/register" -Method POST -Body ($regData | ConvertTo-Json -Depth 10) -ContentType "application/json" -TimeoutSec 15
        }
        catch {}

        $taskName = "NexKhad Security Agent"
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
        
        $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -WindowStyle Hidden -File `"$AgentPath\NexKhadAgent.ps1`""
        $trigger = New-ScheduledTaskTrigger -AtStartup
        $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
        $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
        
        Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
        Write-AgentLog "Scheduled task '$taskName' registered" "SUCCESS" "install_step"
        
        Write-Host ""
        Write-Host "Installation Complete!" -ForegroundColor Green
        Write-Host "  PC ID:       $pcId"
        Write-Host "  Server:      $ServerURL"
        Write-Host ""
        
        Start-ScheduledTask -TaskName $taskName
        Write-AgentLog "Installation successful and agent started" "SUCCESS" "install_finish"
        
        # Sync logs one last time before exiting the installer process
        Sync-LogsToServer -ServerURL $ServerURL -PCId $pcId
    }
    catch {
        $err = "Installation failed: $_"
        Write-AgentLog $err "ERROR" "install_error"
        Write-Host $err -ForegroundColor Red
        
        # Try to sync the error log even if partial
        if ($pcId -and $ServerURL) { Sync-LogsToServer -ServerURL $ServerURL -PCId $pcId }
        
        throw $_
    }
}

function Uninstall-Agent {
    Write-Host "Uninstalling NexKhad Agent..." -ForegroundColor Yellow
    $taskName = "NexKhad Security Agent"
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    Remove-Item -Path $AgentPath -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Agent uninstalled successfully!" -ForegroundColor Green
}

# ============================================
# DATA COLLECTION
# ============================================
function Get-SystemData {
    $os = Get-CimInstance Win32_OperatingSystem
    $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
    $memory = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
    $freeMemory = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
    
    $ips = Get-NetIPAddress -AddressFamily IPv4 | 
    Where-Object { 
        $_.InterfaceAlias -notmatch "Loopback" -and 
        $_.IPAddress -ne "127.0.0.1" -and 
        $_.IPAddress -notmatch "^169\.254\." 
    } |
    Select-Object @{N = 'interface'; E = { $_.InterfaceAlias } }, @{N = 'ip'; E = { $_.IPAddress } }, @{N = 'Priority'; E = {
            if ($_.InterfaceAlias -match "Ethernet|Wi-Fi|WLAN|Network") { 0 } else { 1 }
        }
    } |
    Sort-Object Priority |
    Select-Object -Property interface, ip
    
    $ipsV6 = Get-NetIPAddress -AddressFamily IPv6 | 
    Where-Object { $_.InterfaceAlias -notmatch "Loopback" -and $_.IPAddress -ne "::1" } |
    ForEach-Object { @{ interface = $_.InterfaceAlias; ip = $_.IPAddress } }
    
    $primaryIP = ($ips | Select-Object -First 1).ip
    $primaryIPV6 = ($ipsV6 | Select-Object -First 1).ip
    
    $apps = (Get-Process | Where-Object { $_.MainWindowTitle -ne '' }).Count
    $software = (Get-ItemProperty HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue | 
        Where-Object { $_.DisplayName }).Count
    
    return @{
        hostname          = $env:COMPUTERNAME
        username          = $env:USERNAME
        ipPrimary         = $primaryIP
        ipAddresses       = $ips
        ipV6              = $primaryIPV6
        ipAddressesV6     = $ipsV6
        osName            = $os.Caption
        osVersion         = $os.Version
        agentVersion      = $AgentVersion
        cpuName           = $cpu.Name
        cpuCores          = $cpu.NumberOfCores
        totalMemory       = $memory
        freeMemory        = $freeMemory
        uptime            = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalHours)
        runningApps       = $apps
        installedSoftware = $software
    }
}

# ============================================
# GET RUNNING APPLICATIONS
# ============================================
function Get-RunningApplications {
    $apps = Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | ForEach-Object {
        @{
            pid         = $_.Id
            name        = $_.ProcessName
            title       = $_.MainWindowTitle
            status      = if ($_.Responding) { "Running" } else { "Not Responding" }
            cpu         = [math]::Round($_.CPU, 2)
            memoryMB    = [math]::Round($_.WorkingSet64 / 1MB, 2)
            path        = $_.Path
            startTime   = if ($_.StartTime) { $_.StartTime.ToString("yyyy-MM-dd HH:mm:ss") } else { "" }
            company     = $_.Company
            description = $_.Description
        }
    }
    return $apps
}

# ============================================
# GET INSTALLED SOFTWARE WITH DETAILS
# ============================================
function Get-InstalledSoftware {
    $software = @()
    
    # 64-bit software
    $software += Get-ItemProperty HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue
    
    # 32-bit software on 64-bit Windows
    $software += Get-ItemProperty HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue
    
    # User-installed software
    $software += Get-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue
    
    $result = $software | Where-Object { $_.DisplayName } | ForEach-Object {
        @{
            name            = $_.DisplayName
            version         = $_.DisplayVersion
            publisher       = $_.Publisher
            installDate     = $_.InstallDate
            installLocation = $_.InstallLocation
            uninstallString = $_.UninstallString
            size            = if ($_.EstimatedSize) { [math]::Round($_.EstimatedSize / 1024, 2) } else { 0 }
        }
    } | Sort-Object { $_.name }
    
    return $result
}

# ============================================
# GET LICENSE INFORMATION
# ============================================
function Get-LicenseInfo {
    # Helper: Decode Windows Product Key
    function Get-DecodedWindowsKey {
        try {
            # Method 1: BIOS OEM Key
            $wmi = Get-CimInstance -ClassName SoftwareLicensingService -ErrorAction SilentlyContinue
            if ($wmi.OA3xOriginalProductKey) { return "$($wmi.OA3xOriginalProductKey) (BIOS OEM)" }

            # Method 2: Registry Decode
            $regKey = Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion" -Name "DigitalProductId" -ErrorAction SilentlyContinue
            $raw = $regKey.DigitalProductId
            if ($raw) {
                $hexIdx = 52
                $isWin8 = [int]($raw[66] / 6) -band 1
                $raw[66] = ($raw[66] -band 0xF7) -bor (($isWin8 -band 2) * 4)
                $digits = "BCDFGHJKMPQRTVWXY2346789"
                $key = ""
                $last = 0
                for ($i = 24; $i -ge 0; $i--) {
                    $k = 0
                    for ($j = 14; $j -ge 0; $j--) {
                        $k = $k * 256 -bxor $raw[$j + $hexIdx]
                        $raw[$j + $hexIdx] = [math]::Floor([double]($k / 24))
                        $k = $k % 24
                    }
                    $key = $digits[$k] + $key
                    $last = $k
                }
                $keypart1 = $key.Substring(1, $last)
                $keypart2 = $key.Substring(1, $key.Length - 1)
                $finalKey = if ($last -eq 0) { $keypart2 } else { $keypart2.Insert($keypart2.IndexOf($keypart1) + $keypart1.Length, "N") }
                $formattedKey = ""
                for ($i = 0; $i -lt 25; $i++) {
                    $formattedKey += $finalKey[$i]
                    if (($i + 1) % 5 -eq 0 -and $i -ne 24) { $formattedKey += "-" }
                }
                return $formattedKey
            }
        }
        catch { return $null }
        return $null
    }

    $licenses = @()
    
    # Windows License
    try {
        $fullKey = Get-DecodedWindowsKey
        $winLic = Get-CimInstance SoftwareLicensingProduct | 
        Where-Object { $_.PartialProductKey -ne $null -and $_.Name -like "*Windows*" } |
        Select-Object -First 1
        
        if ($winLic) {
            $statusMap = @{
                0 = "Unlicensed"
                1 = "Licensed"
                2 = "Grace Period"
                3 = "Grace Period"
                4 = "Non-Genuine"
                5 = "Not Activated"
                6 = "Grace Period"
            }
            $graceDays = if ($winLic.GracePeriodRemaining) { [math]::Round($winLic.GracePeriodRemaining / 1440) } else { $null }
            
            # Prefer full key, fallback to partial
            $displayKey = if ($fullKey) { $fullKey } else { "Partial: " + $winLic.PartialProductKey }
            
            $licenses += @{
                product       = $winLic.Name
                type          = "Operating System"
                status        = $statusMap[[int]$winLic.LicenseStatus]
                key           = $displayKey
                expiryDate    = if ($graceDays) { (Get-Date).AddDays($graceDays).ToString("yyyy-MM-dd") } else { "Permanent" }
                daysRemaining = $graceDays
                alert         = if ($winLic.LicenseStatus -eq 1) { "OK" } elseif ($graceDays -and $graceDays -lt 30) { "CRITICAL" } else { "WARNING" }
            }
        }
    }
    catch {}
    
    # Office License
    try {
        $officePaths = @(
            "HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration",
            "HKLM:\SOFTWARE\Microsoft\Office\16.0\Common\InstallRoot",
            "HKLM:\SOFTWARE\Microsoft\Office\15.0\Common\InstallRoot"
        )
        
        foreach ($path in $officePaths) {
            if (Test-Path $path) {
                $officeVer = Get-ItemProperty $path -ErrorAction SilentlyContinue
                
                # Check Office licensing via OSPP
                $osppPath = "C:\Program Files\Microsoft Office\Office16\OSPP.VBS"
                if (Test-Path $osppPath) {
                    $osppOut = cscript //Nologo $osppPath /dstatus 2>$null
                    
                    if ($osppOut -match "LICENSE STATUS:.*Licensed") {
                        # Extract partial key
                        $partialKey = if ($osppOut -match "Last 5 characters of installed product key: (\w+)") { $matches[1] } else { "Unknown" }
                        
                        $licenses += @{
                            product       = "Microsoft Office"
                            type          = "Office Suite"
                            status        = "Licensed"
                            key           = "Partial Key: $partialKey (Full key not stored locally)"
                            expiryDate    = "Permanent"
                            daysRemaining = $null
                            alert         = "OK"
                        }
                    }
                }
                break
            }
        }
    }
    catch {}
    
    # ============================================
    # SPECIALIZED LICENSE EXTRACTION
    # ============================================

    # 1. TeamViewer (Extract Client ID)
    # 1. TeamViewer (Extract Client ID)
    try {
        $tvPaths = @(
            "HKLM:\SOFTWARE\TeamViewer",
            "HKLM:\SOFTWARE\WOW6432Node\TeamViewer",
            "HKCU:\Software\TeamViewer"
        )
        
        foreach ($path in $tvPaths) {
            if (Test-Path $path) {
                $clientId = Get-ItemPropertyValue -Path $path -Name "ClientID" -ErrorAction SilentlyContinue
                
                if ($clientId) {
                    $licenses += @{
                        product       = "TeamViewer"
                        type          = "Remote Access"
                        status        = "Installed"
                        key           = "ID: $clientId"
                        expiryDate    = "Permanent ID"
                        daysRemaining = $null
                        alert         = "INFO"
                    }
                    break # Found it, stop searching
                }
            }
        }
    }
    catch {}

    # 2. AnyDesk (Extract Client ID)
    try {
        $adConfig = "$env:ProgramData\AnyDesk\system.conf"
        if (Test-Path $adConfig) {
            $content = Get-Content $adConfig -Raw
            if ($content -match 'ad.anynet.id=(\d+)') {
                $anydeskId = $matches[1]
                $licenses += @{
                    product       = "AnyDesk"
                    type          = "Remote Access"
                    status        = "Installed"
                    key           = "ID: $anydeskId"
                    expiryDate    = "Permanent ID"
                    daysRemaining = $null
                    alert         = "INFO"
                }
            }
        }
    }
    catch {}

    # 3. Adobe Acrobat (Distinguish Reader vs Pro)
    try {
        $adobeKey = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*"
        $adobe = Get-ItemProperty $adobeKey -ErrorAction SilentlyContinue | 
        Where-Object { $_.DisplayName -like "Adobe Acrobat*" } | Select-Object -First 1
        
        if ($adobe) {
            $isPro = $adobe.DisplayName -match "Pro|Standard|DC" -and $adobe.DisplayName -notmatch "Reader"
            
            $licenses += @{
                product       = $adobe.DisplayName
                type          = "Creative Software"
                status        = if ($isPro) { "Subscription / Paid" } else { "Free Version" }
                key           = if ($isPro) { "Account Based" } else { "Free License" }
                expiryDate    = if ($isPro) { "Check Account" } else { "Permanent" }
                daysRemaining = $null
                alert         = if ($isPro) { "WARNING" } else { "OK" }
            }
        }
    }
    catch {}
    
    # 4. Expanded Business Software Tracker
    $trackedAssets = @(
        # Development
        @{ name = "*Visual Studio*"; type = "Development" },
        @{ name = "*SQL Server*"; type = "Database" },
        @{ name = "*Python*"; type = "Development" },
        @{ name = "*Node.js*"; type = "Development" },
        @{ name = "*Docker*"; type = "Development" },
        
        # Design & CAD
        @{ name = "*AutoCAD*"; type = "CAD Software" },
        @{ name = "*Corel*"; type = "Design" },
        @{ name = "*SketchUp*"; type = "Design" },
        @{ name = "*Blender*"; type = "Design" },
        
        # Productivity & Communications
        @{ name = "*Zoom*"; type = "Communication" },
        @{ name = "*Teams*"; type = "Communication" },
        @{ name = "*Slack*"; type = "Communication" },
        @{ name = "*WinRAR*"; type = "Utility" },
        @{ name = "*7-Zip*"; type = "Utility" },
        
        # Browsers
        @{ name = "*Google Chrome*"; type = "Browser" },
        @{ name = "*Firefox*"; type = "Browser" },
        
        # Infrastructure
        @{ name = "*VMware*"; type = "Virtualization" },
        @{ name = "*VirtualBox*"; type = "Virtualization" },
        @{ name = "*Antivirus*"; type = "Security" }
    )
    
    foreach ($asset in $trackedAssets) {
        # Check both 64-bit and 32-bit registry locations for best coverage
        $paths = @(
            "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
            "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
        )
        
        $foundItems = $paths | ForEach-Object { 
            Get-ItemProperty $_ -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like $asset.name }
        }
        
        foreach ($item in $foundItems) {
            $appName = $item.DisplayName
            # Avoid duplicates if already in list
            $alreadyExists = $false
            foreach ($l in $licenses) { if ($l.product -eq $appName) { $alreadyExists = $true; break } }
            
            if (-not $alreadyExists) {
                $licenses += @{
                    product       = $appName
                    type          = $asset.type
                    status        = "Installed"
                    key           = "Asset Tracked"
                    expiryDate    = "N/A"
                    daysRemaining = $null
                    alert         = "INFO"
                }
            }
        }
    }
    
    return $licenses
}

# ============================================
# SEND DATA TO SERVER
# ============================================
function Send-DataToServer {
    param(
        [string]$ServerURL,
        [string]$PCId,
        [hashtable]$SystemData,
        [array]$Applications,
        [array]$Software,
        [array]$Licenses
    )
    
    try {
        # Send system data
        $sysBody = $SystemData | ConvertTo-Json -Depth 10
        Invoke-RestMethod -Uri "$ServerURL/api/agent/update/$PCId" -Method POST -Body $sysBody -ContentType "application/json" -TimeoutSec 30
        
        # Send applications
        $appsBody = @{ apps = $Applications } | ConvertTo-Json -Depth 10
        Invoke-RestMethod -Uri "$ServerURL/api/agent/apps/$PCId" -Method POST -Body $appsBody -ContentType "application/json" -TimeoutSec 30
        
        # Send software
        $swBody = @{ software = $Software } | ConvertTo-Json -Depth 10
        Invoke-RestMethod -Uri "$ServerURL/api/agent/software/$PCId" -Method POST -Body $swBody -ContentType "application/json" -TimeoutSec 30
        
        # Send licenses
        $licBody = @{ licenses = $Licenses } | ConvertTo-Json -Depth 10
        Invoke-RestMethod -Uri "$ServerURL/api/agent/licenses/$PCId" -Method POST -Body $licBody -ContentType "application/json" -TimeoutSec 30
        
        return $true
    }
    catch {
        Write-AgentLog "Failed to send data: $_" "ERROR"
        return $false
    }
}

# ============================================
# SECURITY SCANNING
# ============================================
$MalwarePatterns = @(
    'cryptolocker', 'wannacry', 'petya', 'ryuk', 'lockbit', 'conti',
    'emotet', 'trickbot', 'mimikatz', 'cobalt strike', 'meterpreter'
)

function Measure-SecurityCompliance {
    param([string]$ServerURL, [string]$PCId)
    
    $threats = 0
    
    # Check VSS
    $shadowCount = (Get-CimInstance Win32_ShadowCopy).Count
    if ($shadowCount -eq 0) {
        $alert = @{
            severity       = "WARNING"
            type           = "No Shadow Copies"
            description    = "No system restore points found - recovery may be difficult"
            source         = "Agent Security Scan"
            recommendation = "Create system restore point and enable System Protection"
        }
        
        try {
            $body = $alert | ConvertTo-Json
            Invoke-RestMethod -Uri "$ServerURL/api/agent/alert/$PCId" -Method POST -Body $body -ContentType "application/json" -TimeoutSec 10
        }
        catch {}
    }
    
    # Check Defender
    try {
        $defender = Get-MpComputerStatus
        if (-not $defender.RealTimeProtectionEnabled) {
            $alert = @{
                severity       = "CRITICAL"
                type           = "Defender Disabled"
                description    = "Windows Defender Real-Time Protection is disabled"
                source         = "Agent Security Scan"
                recommendation = "Enable Windows Defender immediately"
            }
            
            $body = $alert | ConvertTo-Json
            Invoke-RestMethod -Uri "$ServerURL/api/agent/alert/$PCId" -Method POST -Body $body -ContentType "application/json" -TimeoutSec 10
        }
    }
    catch {}
    
    return $threats
}



function Get-AgentUpdateStatus {
    param([string]$ServerURL, [string]$CurrentVersion)
    
    try {
        $updateInfo = Invoke-RestMethod -Uri "$ServerURL/api/agent/update-check" -Method Get -TimeoutSec 10
        
        if ($updateInfo.latestVersion -and $updateInfo.latestVersion -ne $CurrentVersion) {
            Write-AgentLog "Update available: v$($updateInfo.latestVersion) (Current: v$CurrentVersion)" "INFO"
            # Future: Start-Process -FilePath "msiexec.exe" -ArgumentList "/i `"$($updateInfo.downloadUrl)`" /quiet /norestart"
        }
    }
    catch {
        Write-AgentLog "Failed to check for updates: $_" "WARNING"
    }
}

# ============================================
# MAIN AGENT LOOP
# ============================================
function Start-HoneypotMonitoring {
    param([string]$ServerURL, [string]$PCId)
    
    $HoneypotFile = "C:\Users\Public\NexKhad_Safe.docx"
    
    # Create bait file if not exists
    if (-not (Test-Path $HoneypotFile)) {
        Set-Content -Path $HoneypotFile -Value "This is a monitored security file. Modification triggers alarm."
    }
    
    # Create FileSystemWatcher
    $watcher = New-Object System.IO.FileSystemWatcher
    $watcher.Path = "C:\Users\Public"
    $watcher.Filter = "NexKhad_Safe.docx"
    $watcher.IncludeSubdirectories = $false
    $watcher.EnableRaisingEvents = $true
    
    $action = {
        $path = $Event.SourceEventArgs.FullPath
        $changeType = $Event.SourceEventArgs.ChangeType
        $msg = "Ransomware Activity Detected: $changeType on $path"
        
        Write-AgentLog $msg "CRITICAL"
        
        $alert = @{
            severity       = "CRITICAL"
            type           = "Ransomware Activity"
            description    = "Honeypot file modified by unknown process"
            source         = "Honeypot Monitor"
            recommendation = "Isolate machine immediately"
        }
        
        try {
            # Direct alert
            $body = $alert | ConvertTo-Json
            Invoke-RestMethod -Uri "$ServerURL/api/agent/alert/$PCId" -Method POST -Body $body -ContentType "application/json"
            
            # Also log event
            $logData = @{ level = "critical"; type = "ransomware_detected"; message = $msg }
            # (Assuming server has /api/agent/log endpoint or sticking to alert first)
        }
        catch {}
    }
    
    Register-ObjectEvent $watcher "Changed" -Action $action
    Register-ObjectEvent $watcher "Deleted" -Action $action
    Register-ObjectEvent $watcher "Renamed" -Action $action
    
    Write-AgentLog "Honeypot active: $HoneypotFile" "SUCCESS"
}

# ============================================
# MAIN AGENT LOOP
# ============================================
function Start-Agent {
    if (-not (Test-Path $ConfigFile)) {
        Write-AgentLog "Config file not found. Run with -Install first." "ERROR"
        return
    }
    
    $config = Get-Content $ConfigFile | ConvertFrom-Json
    $pcId = $config.PCId
    $serverURL = $config.ServerURL
    $interval = $config.Interval
    $department = $config.Department
    $location = $config.Location
    
    Write-AgentLog "NexKhad Agent v$AgentVersion starting..." "SUCCESS"
    Write-AgentLog "PC ID: $pcId"
    Write-AgentLog "Server: $serverURL"
    
    # Start Honeypot
    Start-HoneypotMonitoring -ServerURL $serverURL -PCId $pcId
    
    # Initial registration
    $systemData = Get-SystemData
    $systemData["pcId"] = $pcId
    $systemData["department"] = $department
    $systemData["location"] = $location
    $systemData["installingUser"] = if ($config.InstallingUser) { $config.InstallingUser } else { "Admin" }
    $systemData["installDate"] = $config.InstallDate
    
    try {
        $body = $systemData | ConvertTo-Json -Depth 10
        Invoke-RestMethod -Uri "$serverURL/api/agent/register" -Method POST -Body $body -ContentType "application/json" -TimeoutSec 30
        Write-AgentLog "Registered with server successfully" "SUCCESS" "registration"
    }
    catch {
        Write-AgentLog "Failed to register (offline mode): $_" "WARNING" "registration_offline"
    }
    
    # Sync any pending logs from previous sessions
    Sync-LogsToServer -ServerURL $serverURL -PCId $pcId

    # ... (other collect calls)
    
    # Send all data
    Send-DataToServer -ServerURL $serverURL -PCId $pcId -SystemData $systemData -Applications $apps -Software $software -Licenses $licenses
    
    # ... (Security scan)
    
    # Main loop
    while ($true) {
        Write-AgentLog "Heartbeat started..." "INFO" "heartbeat"
        
        # Always try to sync logs first
        Sync-LogsToServer -ServerURL $serverURL -PCId $pcId

        Start-Sleep -Seconds $interval
        
        try {
            $systemData = Get-SystemData
            $apps = Get-RunningApplications
            
            Send-DataToServer -ServerURL $serverURL -PCId $pcId -SystemData $systemData -Applications $apps -Software @() -Licenses @()
            
            # Security Scan
            Measure-SecurityCompliance -ServerURL $serverURL -PCId $pcId | Out-Null
                
            # Update Check
            Get-AgentUpdateStatus -ServerURL $serverURL -CurrentVersion $AgentVersion
        }
        catch {
            Write-AgentLog "Failed to update in loop: $_" "ERROR" "loop_error"
        }
    }
}

# ============================================
# MAIN ENTRY POINT
# ============================================
if ($Install) {
    Install-Agent
}
elseif ($Uninstall) {
    Uninstall-Agent
}
else {
    Start-Agent
}
