# NexKhad Security Monitor - Web Portal

A modern web-based dashboard for monitoring PC security, running applications, licenses, and system logs.

## Features

- 📊 **Real-time Dashboard** - Live stats for apps, software, licenses, and security
- 🖥️ **Running Applications** - Monitor all active processes with CPU/Memory usage
- 🛡️ **Security Monitor** - Detect malware, ransomware, and suspicious activity
- 🔑 **License Management** - Track Windows/Office license expiry dates
- 📦 **Software Inventory** - Complete list of installed programs
- 📋 **System Logs** - View Windows Event Logs (System, Application, Security)

## Quick Start

### Prerequisites

- Node.js (v14 or higher)
- Windows OS
- PowerShell

### Installation & Launch

1. **Double-click `START.bat`** - This will:
   - Install all dependencies
   - Start the backend API server
   - Open the web portal in your browser

2. **Access the portal**:
   - Web Interface: `http://localhost:3000` (opens automatically)
   - Backend API: `http://localhost:3000/api`

### Manual Setup

If you prefer manual setup:

```bash
# Install backend dependencies
cd backend
npm install

# Start backend server
npm start

# Open frontend (in another terminal)
cd ../frontend
start index.html
```

## API Endpoints

- `GET /api/dashboard` - Dashboard summary
- `GET /api/system` - System information
- `GET /api/apps` - Running applications
- `GET /api/licenses` - License information
- `GET /api/security/threats` - Security threats and suspicious activity
- `GET /api/software` - Installed software
- `GET /api/logs?type=System&limit=100` - System logs

## Technology Stack

- **Backend**: Node.js + Express
- **Frontend**: HTML5 + CSS3 + Vanilla JavaScript
- **Data Source**: PowerShell + WMI (Windows Management Instrumentation)

## Security Features

### Malware Detection

- Scans for known malware process names
- Detects crypto miners
- Monitors high CPU usage

### Ransomware Detection

- Scans for encrypted file extensions
- Detects ransom notes
- Monitors file system changes

### System Monitoring

- Windows Defender status
- Suspicious startup programs
- Real-time threat alerts

## Auto-Refresh

The dashboard automatically refreshes:

- **Dashboard stats**: Every 10 seconds
- **Security scan**: Every 10 seconds
- **Active tab data**: Every 10 seconds

## Browser Compatibility

- ✅ Chrome/Edge (Recommended)
- ✅ Firefox
- ✅ Safari
- ⚠️ IE11 (Limited support)

## Troubleshooting

### Backend won't start

- Ensure Node.js is installed: `node --version`
- Check if port 3000 is available
- Run as Administrator if needed

### No data showing

- Ensure PowerShell execution policy allows scripts
- Check Windows Event Log permissions
- Verify WMI service is running

### API errors

- Check backend console for error messages
- Verify PowerShell commands work manually
- Ensure sufficient permissions

## License

MIT License - Free to use and modify

## Support

For issues or questions, check the logs in the backend console.
