param(
    [string]$TargetFile = "C:\Users\Public\NexKhad_Safe.docx"
)

Write-Host "Simulating Ransomware Attack..." -ForegroundColor Red
Write-Host "Target: $TargetFile"

if (Test-Path $TargetFile) {
    Write-Host "Encrypting file content..." -ForegroundColor Yellow
    Set-Content -Path $TargetFile -Value "ENCRYPTED_BY_SIMULATOR_$(Get-Random)"
    
    Start-Sleep -Seconds 1
    
    Write-Host "Renaming file extension..." -ForegroundColor Yellow
    Rename-Item -Path $TargetFile -NewName "$TargetFile.locked" -ErrorAction SilentlyContinue
    
    Write-Host "Simulation Complete. Check Dashboard for Alerts." -ForegroundColor Green
    
    # Restore for next test
    Start-Sleep -Seconds 2
    Write-Host "Restoring file for future tests..." -ForegroundColor Gray
    if (Test-Path "$TargetFile.locked") {
        Rename-Item -Path "$TargetFile.locked" -NewName "NexKhad_Safe.docx"
        Set-Content -Path $TargetFile -Value "This is a monitored security file. Modification triggers alarm."
    }
}
else {
    Write-Host "Target file not found. Agent may not be running or honeypot failed." -ForegroundColor Red
}
