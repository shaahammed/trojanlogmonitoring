# NexKhad Enterprise Server - Remote Setup Script
# Run this on your remote Windows Server (38.60.202.167)

$PortalPath = "C:\NexKhad_Server"
$Port = 8080

Write-Host "--- NEXKHAD SERVER SETUP ---" -ForegroundColor Cyan

# 1. Create Directory
if (-not (Test-Path $PortalPath)) {
    New-Item -ItemType Directory -Path $PortalPath -Force | Out-Null
    Write-Host "[OK] Created directory $PortalPath"
}

# 2. Check for Node.js
try {
    $nodeVer = node -v
    Write-Host "[OK] Node.js found: $nodeVer"
}
catch {
    Write-Host "[!] Node.js not found. Downloading installer..." -ForegroundColor Yellow
    $url = "https://nodejs.org/dist/v20.11.1/node-v20.11.1-x64.msi"
    $out = "$env:TEMP\node.msi"
    Invoke-WebRequest -Uri $url -OutFile $out
    Write-Host "[...] Installing Node.js. This may take a minute..."
    Start-Process msiexec.exe -ArgumentList "/i `"$out`" /qn /norestart" -Wait
    Write-Host "[OK] Node.js installed. Please RESTART this PowerShell window after logic setup." -ForegroundColor Green
}

# 3. Create Firewall Rule
Write-Host "[...] Configuring Firewall for port $Port..."
New-NetFirewallRule -DisplayName "NexKhad Server" -Direction Inbound -LocalPort $Port -Protocol TCP -Action Allow -ErrorAction SilentlyContinue
Write-Host "[OK] Firewall rule created for port $Port"

# 4. Instructions for User
Write-Host ""
Write-Host "NEXT STEPS:" -ForegroundColor Cyan
Write-Host "1. Copy the contents of the 'WebPortal' folder to: $PortalPath"
Write-Host "2. Open CMD at $PortalPath\backend"
Write-Host "3. Run: npm install"
Write-Host "4. Run: node server-enterprise.js"
Write-Host ""
Write-Host "The dashboard will be available at: http://trojan.nexkhad.com:$Port" -ForegroundColor Green
