# NexKhad Enterprise Deployment Guide

This guide details how to deploy the NexKhad Agent to an enterprise environment (5000+ systems).

## 1. Prerequisites

- **Build Machine**: Windows PC with [WiX Toolset v3.11](https://wixtoolset.org/) installed.
- **Server**: NexKhad Server running and accessible via HTTP/HTTPS.
- **Target Systems**: Windows 10/11 or Windows Server.
- **Network**: Port 3000 (or your configured port) open from Agents to Server.

## 2. Building the MSI Installer

To create the `NexKhadAgent.msi` package:

1. Navigate to `agent/installer/`.
2. Run `build_msi.bat`.
3. If successful, `NexKhadAgent.msi` will be generated in the same directory.

> **Note**: If WiX is not in the standard path, edit `build_msi.bat` to point to `candle.exe` and `light.exe`.

## 3. Deployment Methods

### Method A: Group Policy (GPO) - Recommended for AD

1. **Create Distribution Share**:
   - Create a shared folder accessible by all computers (e.g., `\\FileServer\Software$\NexKhad`).
   - Copy `NexKhadAgent.msi` to this folder.
   
2. **Create GPO**:
   - Open Group Policy Management.
   - Create a new GPO named "NexKhad Agent Deployment".
   - Edit the GPO: `Computer Configuration` -> `Policies` -> `Software Settings` -> `Software Installation`.
   - Right-click -> New -> Package.
   - Select the MSI from the UNC path (`\\FileServer\Software$\...`).
   - Select "Assigned".

3. **Configure Server URL**:
   - Since GPO Software Installation doesn't easily support properties, it's recommended to deploy a Registry Preference containing the Server URL, OR use a Transform (.mst).
   - **Alternative**: Use a **Startup Script** (Computer Configuration -> Windows Settings -> Scripts -> Startup):
     ```batch
     msiexec /i "\\FileServer\Software$\NexKhad\NexKhadAgent.msi" /qn SERVERURL="http://your-server:3000"
     ```

### Method B: Mass Deployment Script (PowerShell)

Use the provided `Deploy-Enterprise.ps1` script to push to a list of IPs or Hostnames.

```powershell
# Deploy to a list of computers from a text file
.\Deploy-Enterprise.ps1 -ComputerList ".\targets.txt" -InstallerPath ".\NexKhadAgent.msi" -ServerURL "http://192.168.1.100:3000"

# Deploy to a single computer
.\Deploy-Enterprise.ps1 -ComputerName "HR-PC-05" -InstallerPath ".\NexKhadAgent.msi" -ServerURL "http://192.168.1.100:3000"
```

### Method C: SCCM / Microsoft Endpoint Configuration Manager

1. Create a new Application.
2. Deployment Type: Windows Installer (*.msi).
3. Installation Program:
   ```cmd
   msiexec /i "NexKhadAgent.msi" /qn SERVERURL="http://your-server:3000"
   ```
4. Detection Method: Use the MSI Product Code (automatically detected from MSI).

## 4. Auto-Update Mechanism

The agent includes a self-update capability.
1. The agent periodically checks `/api/agent/update-check`.
2. If a newer version is available, it logs the event (Automatic download and install logic requires configuring the download URL in the server).
3. To trigger updates, place the new MSI on the server and update the version in `server-enterprise.js`.

## 5. Troubleshooting

- **Agent Logs**: Located in the installation directory (default: `C:\Program Files\NexKhad\Agent\agent.log`).
- **Install Logs**: Check `%TEMP%\MSI*.log` if installation fails.
- **Service Status**: Ensure `NexKhadAgent` service is Running.
