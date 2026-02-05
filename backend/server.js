const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

// In-memory storage
const connectedPCs = new Map();
const securityAlerts = [];
const MAX_ALERTS = 100;

// ============================================
// SECURITY PATTERNS DATABASE
// ============================================

const MALWARE_PATTERNS = {
    ransomware: [
        'cryptolocker', 'wannacry', 'petya', 'notpetya', 'locky', 'cerber', 
        'ryuk', 'maze', 'sodinokibi', 'revil', 'darkside', 'conti', 'lockbit',
        'badrabbit', 'gandcrab', 'phobos', 'dharma', 'stop', 'djvu'
    ],
    trojans: [
        'emotet', 'trickbot', 'dridex', 'qakbot', 'icedid', 'bazarloader',
        'agent tesla', 'formbook', 'lokibot', 'raccoon', 'redline'
    ],
    rats: [
        'njrat', 'darkcomet', 'nanocore', 'asyncrat', 'remcos', 'warzone',
        'quasar', 'orcus', 'luminosity', 'imminent monitor'
    ],
    keyloggers: [
        'keylogger', 'hawkeye', 'snake keylogger', 'masslogger', 'phoenix'
    ],
    miners: [
        'xmrig', 'nicehash', 'minergate', 'coinhive', 'cryptonight', 
        'monero miner', 'ethminer', 'claymore', 'phoenix miner'
    ],
    exploits: [
        'mimikatz', 'meterpreter', 'cobalt strike', 'empire', 'powershell empire',
        'covenant', 'sliver', 'psexec', 'wce', 'lazagne'
    ],
    backdoors: [
        'backdoor', 'reverse shell', 'bind shell', 'webshell', 'c99', 'r57'
    ]
};

const RANSOMWARE_EXTENSIONS = [
    '.encrypted', '.locked', '.crypto', '.crypt', '.locky', '.cerber',
    '.zepto', '.odin', '.thor', '.aesir', '.zzzzz', '.enigma',
    '.wcry', '.wncry', '.wncryt', '.onion', '.wallet', '.petya',
    '.mira', '.micro', '.xxx', '.ttt', '.pzdc', '.chifra',
    '.gryphon', '.dharma', '.adobe', '.cezar', '.combo', '.java',
    '.arena', '.bip', '.phobos', '.makop', '.adame', '.ROGER'
];

const RANSOM_NOTE_PATTERNS = [
    'readme_decrypt', 'how_to_decrypt', 'decrypt_instruction',
    'recovery_file', 'restore_files', 'help_decrypt', 'payment',
    'YOUR_FILES_ARE_ENCRYPTED', 'HOW_TO_RECOVER', 'DECRYPT_FILES',
    '_readme.txt', 'HELP_RECOVER', 'FILES_ENCRYPTED'
];

const SUSPICIOUS_COMMANDS = [
    'vssadmin delete shadows',           // Shadow copy deletion (ransomware)
    'wmic shadowcopy delete',             // Shadow copy deletion
    'bcdedit /set {default} recoveryenabled no',  // Disable recovery
    'wbadmin delete catalog',             // Delete backup catalog
    'cipher /w:',                         // Secure delete
    'net stop vss',                       // Stop Volume Shadow Copy
    'powershell -enc',                    // Encoded PowerShell
    'powershell -e ',                     // Encoded PowerShell
    'iex(',                               // Invoke-Expression
    'downloadstring',                     // Remote download
    'webclient',                          // Web download
    'net user /add',                      // Create user
    'net localgroup administrators',      // Add to admins
    'reg add.*run',                       // Registry persistence
    'schtasks /create'                    // Scheduled task persistence
];

const SECURITY_EVENT_IDS = {
    // Failed logins
    4625: { severity: 'WARNING', type: 'Failed Login', threshold: 5 },
    // Successful login
    4624: { severity: 'INFO', type: 'Successful Login', threshold: 0 },
    // Account lockout
    4740: { severity: 'CRITICAL', type: 'Account Lockout', threshold: 1 },
    // User added to privileged group
    4728: { severity: 'CRITICAL', type: 'Privileged Group Change', threshold: 1 },
    4732: { severity: 'CRITICAL', type: 'Privileged Group Change', threshold: 1 },
    // Password change attempt
    4723: { severity: 'WARNING', type: 'Password Change Attempt', threshold: 3 },
    // Audit log cleared
    1102: { severity: 'CRITICAL', type: 'Audit Log Cleared', threshold: 1 },
    // Service installed
    7045: { severity: 'WARNING', type: 'Service Installed', threshold: 1 },
    // PowerShell execution
    4104: { severity: 'INFO', type: 'PowerShell Script', threshold: 0 }
};

// ============================================
// HELPER FUNCTIONS
// ============================================

function execPowerShell(command) {
    return new Promise((resolve, reject) => {
        const psCommand = command.replace(/"/g, '\\"');
        exec(`powershell.exe -NoProfile -Command "${psCommand}"`, 
            { maxBuffer: 1024 * 1024 * 10 },
            (error, stdout, stderr) => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve(stdout.trim());
            }
        );
    });
}

function getLocalIPs() {
    const interfaces = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                ips.push({ interface: name, ip: iface.address });
            }
        }
    }
    return ips;
}

function addAlert(alert) {
    const newAlert = {
        id: `ALERT-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        timestamp: new Date().toISOString(),
        ...alert
    };
    securityAlerts.unshift(newAlert);
    if (securityAlerts.length > MAX_ALERTS) {
        securityAlerts.pop();
    }
    console.log(`🚨 ALERT: [${alert.severity}] ${alert.type} - ${alert.description}`);
    return newAlert;
}

// ============================================
// SECURITY SCANNING FUNCTIONS
// ============================================

async function scanForMalware() {
    const threats = [];
    
    try {
        const processCmd = `Get-Process | Select-Object ProcessName, Id, Path, CommandLine | ConvertTo-Json -Compress`;
        const output = await execPowerShell(processCmd);
        
        if (output) {
            let processes = JSON.parse(output);
            if (!Array.isArray(processes)) processes = [processes];
            
            for (const proc of processes) {
                const name = (proc.ProcessName || '').toLowerCase();
                const cmdLine = (proc.CommandLine || '').toLowerCase();
                const procPath = proc.Path || '';
                
                // Check against malware patterns
                for (const [category, patterns] of Object.entries(MALWARE_PATTERNS)) {
                    for (const pattern of patterns) {
                        if (name.includes(pattern) || cmdLine.includes(pattern)) {
                            const threat = {
                                time: new Date().toISOString(),
                                type: category.charAt(0).toUpperCase() + category.slice(1),
                                name: proc.ProcessName,
                                pid: proc.Id,
                                path: procPath,
                                pattern: pattern,
                                severity: category === 'ransomware' || category === 'exploits' ? 'CRITICAL' : 'HIGH',
                                action: 'TERMINATE',
                                description: `Detected ${category}: ${pattern}`
                            };
                            threats.push(threat);
                            
                            addAlert({
                                severity: threat.severity,
                                type: `Malware - ${category}`,
                                description: `${proc.ProcessName} (PID: ${proc.Id}) matches known ${category} pattern: ${pattern}`,
                                source: 'Process Scanner',
                                recommendation: 'Terminate process and run full antivirus scan'
                            });
                        }
                    }
                }
                
                // Check for suspicious commands
                for (const suspCmd of SUSPICIOUS_COMMANDS) {
                    if (cmdLine.includes(suspCmd.toLowerCase())) {
                        threats.push({
                            time: new Date().toISOString(),
                            type: 'Suspicious Command',
                            name: proc.ProcessName,
                            pid: proc.Id,
                            path: procPath,
                            pattern: suspCmd,
                            severity: 'CRITICAL',
                            action: 'INVESTIGATE',
                            description: `Suspicious command detected: ${suspCmd}`
                        });
                        
                        addAlert({
                            severity: 'CRITICAL',
                            type: 'Suspicious Command',
                            description: `Process ${proc.ProcessName} executing suspicious command: ${suspCmd.substring(0, 50)}...`,
                            source: 'Command Monitor',
                            recommendation: 'Investigate immediately - possible attack in progress'
                        });
                    }
                }
            }
        }
    } catch (e) {
        console.error('Malware scan error:', e.message);
    }
    
    return threats;
}

async function scanForRansomware() {
    const threats = [];
    const foldersToScan = [
        path.join(os.homedir(), 'Desktop'),
        path.join(os.homedir(), 'Documents'),
        path.join(os.homedir(), 'Downloads')
    ];
    
    for (const folder of foldersToScan) {
        try {
            if (!fs.existsSync(folder)) continue;
            
            const files = fs.readdirSync(folder);
            
            for (const file of files) {
                const fileLower = file.toLowerCase();
                const ext = path.extname(file).toLowerCase();
                
                // Check for ransomware extensions
                if (RANSOMWARE_EXTENSIONS.includes(ext)) {
                    const threat = {
                        time: new Date().toISOString(),
                        type: 'Ransomware File',
                        name: file,
                        path: path.join(folder, file),
                        pattern: ext,
                        severity: 'CRITICAL',
                        action: 'QUARANTINE',
                        description: `Encrypted file with ransomware extension: ${ext}`
                    };
                    threats.push(threat);
                    
                    addAlert({
                        severity: 'CRITICAL',
                        type: 'Ransomware Detected',
                        description: `File with ransomware extension found: ${file}`,
                        source: 'File Scanner',
                        recommendation: 'Disconnect from network and run ransomware recovery tools'
                    });
                }
                
                // Check for ransom notes
                for (const notePattern of RANSOM_NOTE_PATTERNS) {
                    if (fileLower.includes(notePattern.toLowerCase())) {
                        threats.push({
                            time: new Date().toISOString(),
                            type: 'Ransom Note',
                            name: file,
                            path: path.join(folder, file),
                            pattern: notePattern,
                            severity: 'CRITICAL',
                            action: 'INVESTIGATE',
                            description: `Possible ransom note detected`
                        });
                        
                        addAlert({
                            severity: 'CRITICAL',
                            type: 'Ransom Note Found',
                            description: `Possible ransom note: ${file}`,
                            source: 'File Scanner',
                            recommendation: 'System may be compromised - check for encrypted files'
                        });
                        break;
                    }
                }
            }
        } catch (e) {
            // Skip folders with access errors
        }
    }
    
    return threats;
}

async function checkShadowCopyDeletion() {
    const threats = [];
    
    try {
        // Check if VSS service is running
        const vssStatus = await execPowerShell("(Get-Service -Name VSS -ErrorAction SilentlyContinue).Status");
        
        if (vssStatus && vssStatus.toLowerCase() !== 'running') {
            threats.push({
                time: new Date().toISOString(),
                type: 'Shadow Copy Service',
                name: 'VSS Service Stopped',
                path: 'System Service',
                pattern: 'VSS Stopped',
                severity: 'WARNING',
                action: 'START SERVICE',
                description: 'Volume Shadow Copy service is not running'
            });
        }
        
        // Check shadow copy count
        const shadowCount = await execPowerShell("(Get-CimInstance Win32_ShadowCopy).Count");
        const count = parseInt(shadowCount) || 0;
        
        if (count === 0) {
            addAlert({
                severity: 'WARNING',
                type: 'No Shadow Copies',
                description: 'No system restore points found - recovery may be difficult',
                source: 'Shadow Copy Monitor',
                recommendation: 'Create system restore point and enable System Protection'
            });
        }
        
        // Check recent shadow copy deletions in event log
        const deletionEvents = await execPowerShell(`
            Get-WinEvent -FilterHashtable @{LogName='System'; Id=7036; StartTime=(Get-Date).AddHours(-24)} -ErrorAction SilentlyContinue |
            Where-Object { $_.Message -like '*Volume Shadow Copy*' -and $_.Message -like '*stopped*' } |
            Select-Object TimeCreated, Message | ConvertTo-Json -Compress
        `);
        
        if (deletionEvents && deletionEvents !== '') {
            let events = JSON.parse(deletionEvents);
            if (!Array.isArray(events)) events = [events];
            
            if (events.length > 2) {
                threats.push({
                    time: new Date().toISOString(),
                    type: 'Shadow Copy Deletion',
                    name: 'Multiple VSS Stops',
                    path: 'Event Log',
                    pattern: 'VSS Manipulation',
                    severity: 'CRITICAL',
                    action: 'INVESTIGATE',
                    description: `${events.length} VSS service stops in last 24 hours - possible ransomware activity`
                });
                
                addAlert({
                    severity: 'CRITICAL',
                    type: 'Shadow Copy Manipulation',
                    description: `Detected ${events.length} VSS service interruptions - possible ransomware`,
                    source: 'Event Log Analyzer',
                    recommendation: 'Check for ransomware infection immediately'
                });
            }
        }
    } catch (e) {
        console.error('Shadow copy check error:', e.message);
    }
    
    return threats;
}

async function analyzeSecurityLogs() {
    const suspiciousActivities = [];
    const eventCounts = {};
    
    try {
        // Get security events from last hour
        const secEvents = await execPowerShell(`
            Get-WinEvent -FilterHashtable @{LogName='Security'; StartTime=(Get-Date).AddHours(-1)} -MaxEvents 500 -ErrorAction SilentlyContinue |
            Select-Object Id, TimeCreated, Message | ConvertTo-Json -Compress
        `);
        
        if (secEvents && secEvents !== '') {
            let events = JSON.parse(secEvents);
            if (!Array.isArray(events)) events = [events];
            
            // Count events by ID
            for (const event of events) {
                const eventId = event.Id;
                eventCounts[eventId] = (eventCounts[eventId] || 0) + 1;
            }
            
            // Check against thresholds
            for (const [eventId, config] of Object.entries(SECURITY_EVENT_IDS)) {
                const count = eventCounts[eventId] || 0;
                
                if (config.threshold > 0 && count >= config.threshold) {
                    suspiciousActivities.push({
                        time: new Date().toISOString(),
                        type: config.type,
                        description: `${count} occurrences in last hour (threshold: ${config.threshold})`,
                        process: `Event ID: ${eventId}`,
                        riskLevel: config.severity,
                        count: count
                    });
                    
                    if (config.severity === 'CRITICAL') {
                        addAlert({
                            severity: 'CRITICAL',
                            type: config.type,
                            description: `${count} ${config.type} events detected in the last hour`,
                            source: 'Security Log Analyzer',
                            recommendation: 'Review security logs and investigate suspicious activity'
                        });
                    }
                }
            }
            
            // Check for brute force (multiple failed logins from different sources)
            const event4625 = events.filter(e => e.Id === 4625);
            if (event4625.length >= 10) {
                addAlert({
                    severity: 'CRITICAL',
                    type: 'Brute Force Attack',
                    description: `${event4625.length} failed login attempts detected - possible brute force`,
                    source: 'Security Log Analyzer',
                    recommendation: 'Block source IPs and strengthen passwords'
                });
                
                suspiciousActivities.push({
                    time: new Date().toISOString(),
                    type: 'Brute Force Attack',
                    description: `${event4625.length} failed login attempts in last hour`,
                    process: 'Authentication',
                    riskLevel: 'CRITICAL',
                    count: event4625.length
                });
            }
            
            // Check for audit log clearing (very suspicious)
            const event1102 = events.filter(e => e.Id === 1102);
            if (event1102.length > 0) {
                addAlert({
                    severity: 'CRITICAL',
                    type: 'Audit Log Cleared',
                    description: 'Security audit log was cleared - possible cover-up of malicious activity',
                    source: 'Security Log Analyzer',
                    recommendation: 'Investigate who cleared the logs and why'
                });
            }
        }
        
        // Check System event log for suspicious service installations
        const sysEvents = await execPowerShell(`
            Get-WinEvent -FilterHashtable @{LogName='System'; Id=7045; StartTime=(Get-Date).AddHours(-24)} -ErrorAction SilentlyContinue |
            Select-Object TimeCreated, Message | ConvertTo-Json -Compress
        `);
        
        if (sysEvents && sysEvents !== '') {
            let events = JSON.parse(sysEvents);
            if (!Array.isArray(events)) events = [events];
            
            for (const event of events) {
                const msg = (event.Message || '').toLowerCase();
                
                // Check for suspicious service names
                const suspiciousKeywords = ['temp', 'random', 'update', 'helper', 'svc', 'x64', 'x86'];
                for (const keyword of suspiciousKeywords) {
                    if (msg.includes(keyword)) {
                        suspiciousActivities.push({
                            time: event.TimeCreated,
                            type: 'Suspicious Service',
                            description: `New service installed matching suspicious pattern`,
                            process: 'Service Installation',
                            riskLevel: 'WARNING'
                        });
                        break;
                    }
                }
            }
        }
        
    } catch (e) {
        console.error('Security log analysis error:', e.message);
    }
    
    return suspiciousActivities;
}

async function checkDefenderStatus() {
    const status = {
        realTimeProtection: false,
        definitions: 'Unknown',
        lastScan: 'Unknown',
        threats: 0
    };
    
    try {
        const defenderStatus = await execPowerShell(`
            Get-MpComputerStatus | Select-Object RealTimeProtectionEnabled, AntivirusSignatureLastUpdated, QuickScanEndTime | ConvertTo-Json -Compress
        `);
        
        if (defenderStatus) {
            const data = JSON.parse(defenderStatus);
            status.realTimeProtection = data.RealTimeProtectionEnabled;
            status.definitions = data.AntivirusSignatureLastUpdated;
            status.lastScan = data.QuickScanEndTime;
            
            if (!data.RealTimeProtectionEnabled) {
                addAlert({
                    severity: 'CRITICAL',
                    type: 'Defender Disabled',
                    description: 'Windows Defender Real-Time Protection is disabled',
                    source: 'Antivirus Monitor',
                    recommendation: 'Enable Windows Defender immediately'
                });
            }
        }
    } catch (e) {
        // Defender may not be available
    }
    
    return status;
}

// ============================================
// API ENDPOINTS
// ============================================

// Get all security alerts
app.get('/api/security/alerts', (req, res) => {
    res.json(securityAlerts);
});

// Clear alerts
app.post('/api/security/alerts/clear', (req, res) => {
    securityAlerts.length = 0;
    res.json({ success: true, message: 'Alerts cleared' });
});

// Full security scan
app.get('/api/security/scan', async (req, res) => {
    console.log('🔍 Running full security scan...');
    
    const [malwareThreats, ransomwareThreats, shadowCopyThreats, logActivities, defenderStatus] = await Promise.all([
        scanForMalware(),
        scanForRansomware(),
        checkShadowCopyDeletion(),
        analyzeSecurityLogs(),
        checkDefenderStatus()
    ]);
    
    const allThreats = [...malwareThreats, ...ransomwareThreats, ...shadowCopyThreats];
    
    // Calculate overall risk
    let overallRisk = 'LOW';
    const criticalCount = allThreats.filter(t => t.severity === 'CRITICAL').length;
    const highCount = allThreats.filter(t => t.severity === 'HIGH').length;
    
    if (criticalCount > 0) overallRisk = 'CRITICAL';
    else if (highCount > 0) overallRisk = 'HIGH';
    else if (allThreats.length > 0) overallRisk = 'MEDIUM';
    
    res.json({
        scanTime: new Date().toISOString(),
        overallRisk,
        summary: {
            totalThreats: allThreats.length,
            criticalThreats: criticalCount,
            highThreats: highCount,
            suspiciousActivities: logActivities.length
        },
        threats: allThreats,
        suspiciousActivities: logActivities,
        defenderStatus,
        recentAlerts: securityAlerts.slice(0, 20)
    });
});

// Get security threats (quick scan)
app.get('/api/security/threats', async (req, res) => {
    try {
        const [malwareThreats, ransomwareThreats, logActivities] = await Promise.all([
            scanForMalware(),
            scanForRansomware(),
            analyzeSecurityLogs()
        ]);
        
        const threats = [...malwareThreats, ...ransomwareThreats];
        
        res.json({ 
            threats, 
            suspiciousActivities: logActivities,
            alertCount: securityAlerts.length
        });
    } catch (error) {
        console.error('Security scan error:', error);
        res.json({ threats: [], suspiciousActivities: [], alertCount: 0 });
    }
});

// Register PC endpoint (for agents)
app.post('/api/register', (req, res) => {
    const { pcId, data } = req.body;
    const id = pcId || `PC-${Date.now()}`;
    
    connectedPCs.set(id, {
        ...data,
        lastSeen: new Date().toISOString(),
        online: true
    });
    
    console.log(`📡 PC Registered: ${id}`);
    res.json({ success: true, pcId: id });
});

// Update PC data endpoint
app.post('/api/update/:pcId', (req, res) => {
    const { pcId } = req.params;
    const data = req.body;
    
    connectedPCs.set(pcId, {
        ...connectedPCs.get(pcId),
        ...data,
        lastSeen: new Date().toISOString(),
        online: true
    });
    res.json({ success: true });
});

// Get all connected PCs
app.get('/api/pcs', (req, res) => {
    const pcs = [];
    connectedPCs.forEach((data, id) => {
        const lastSeen = new Date(data.lastSeen);
        const now = new Date();
        const diffMinutes = (now - lastSeen) / 1000 / 60;
        
        pcs.push({
            id,
            ...data,
            online: diffMinutes < 2
        });
    });
    res.json(pcs);
});

// Get system info
app.get('/api/system', async (req, res) => {
    try {
        const ips = getLocalIPs();
        
        const systemInfo = {
            hostname: os.hostname(),
            platform: os.platform(),
            arch: os.arch(),
            cpus: os.cpus().length,
            totalMemory: Math.round(os.totalmem() / (1024 ** 3) * 10) / 10,
            freeMemory: Math.round(os.freemem() / (1024 ** 3) * 10) / 10,
            uptime: Math.round(os.uptime() / 3600),
            username: os.userInfo().username,
            ipAddresses: ips
        };

        res.json(systemInfo);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Get running applications
app.get('/api/apps', async (req, res) => {
    try {
        const appsCmd = `Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object Id, ProcessName, MainWindowTitle, @{N='Responding';E={$_.Responding}}, @{N='CPU';E={[math]::Round($_.CPU,2)}}, @{N='Memory';E={[math]::Round($_.WorkingSet64/1MB,2)}} | ConvertTo-Json -Compress`;
        
        const appsOutput = await execPowerShell(appsCmd);
        
        if (!appsOutput || appsOutput === '') {
            return res.json([]);
        }
        
        let apps = JSON.parse(appsOutput);
        if (!Array.isArray(apps)) apps = [apps];

        // Check each app against malware patterns
        apps = apps.map(app => {
            const name = (app.ProcessName || '').toLowerCase();
            let risk = 'LOW';
            let riskReason = '';
            
            for (const [category, patterns] of Object.entries(MALWARE_PATTERNS)) {
                for (const pattern of patterns) {
                    if (name.includes(pattern)) {
                        risk = 'HIGH';
                        riskReason = `Matches ${category} pattern: ${pattern}`;
                        break;
                    }
                }
                if (risk === 'HIGH') break;
            }
            
            return {
                ...app,
                risk,
                riskReason
            };
        });

        res.json(apps);
    } catch (error) {
        console.error('Apps Error:', error);
        res.json([]);
    }
});

// Get licenses
app.get('/api/licenses', async (req, res) => {
    try {
        const licenseCmd = `Get-CimInstance SoftwareLicensingProduct | Where-Object { $_.PartialProductKey -ne $null } | Select-Object Name, LicenseStatus, GracePeriodRemaining, PartialProductKey | ConvertTo-Json -Compress`;
        
        const licenseOutput = await execPowerShell(licenseCmd);
        
        if (!licenseOutput || licenseOutput === '') {
            return res.json([]);
        }
        
        let licenses = JSON.parse(licenseOutput);
        if (!Array.isArray(licenses)) licenses = [licenses];

        licenses = licenses.map(lic => {
            const statusMap = {
                0: 'Unlicensed', 1: 'Licensed', 2: 'OOBGrace',
                3: 'OOTGrace', 4: 'NonGenuine', 5: 'Notification', 6: 'ExtendedGrace'
            };
            const status = statusMap[lic.LicenseStatus] || `Status ${lic.LicenseStatus}`;

            let expiry = 'Permanent';
            let alert = 'OK';
            let daysLeft = null;

            if (lic.GracePeriodRemaining > 0 && lic.LicenseStatus !== 1) {
                const expiryDate = new Date(Date.now() + lic.GracePeriodRemaining * 60000);
                expiry = expiryDate.toISOString();
                daysLeft = Math.round((expiryDate - Date.now()) / (1000 * 60 * 60 * 24));
                
                if (daysLeft < 7) alert = 'CRITICAL';
                else if (daysLeft < 30) alert = 'WARNING';
            }

            if (lic.LicenseStatus === 0 || lic.LicenseStatus === 5) {
                alert = 'NOT_ACTIVATED';
            }

            return { name: lic.Name, status, expiry, alert, daysLeft, productKey: lic.PartialProductKey };
        });

        res.json(licenses);
    } catch (error) {
        console.error('Licenses Error:', error);
        res.json([]);
    }
});

// Get system logs
app.get('/api/logs', async (req, res) => {
    try {
        const logType = req.query.type || 'System';
        const limit = parseInt(req.query.limit) || 50;

        const logCmd = `Get-EventLog -LogName ${logType} -Newest ${limit} -ErrorAction SilentlyContinue | Select-Object TimeGenerated, EntryType, Source, InstanceId, @{N='Message';E={$_.Message.Substring(0, [Math]::Min(200, $_.Message.Length))}} | ConvertTo-Json -Compress`;
        
        const logOutput = await execPowerShell(logCmd);
        
        if (!logOutput || logOutput === '') {
            return res.json([]);
        }
        
        let logs = JSON.parse(logOutput);
        if (!Array.isArray(logs)) logs = [logs];

        logs = logs.map(log => ({
            time: log.TimeGenerated,
            level: log.EntryType,
            source: log.Source,
            eventId: log.InstanceId,
            message: log.Message || ''
        }));

        res.json(logs);
    } catch (error) {
        console.error('Logs Error:', error);
        res.json([]);
    }
});

// Get installed software
app.get('/api/software', async (req, res) => {
    try {
        const softwareCmd = `Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName } | Select-Object DisplayName, DisplayVersion, Publisher | ConvertTo-Json -Compress`;
        
        const softwareOutput = await execPowerShell(softwareCmd);
        
        if (!softwareOutput || softwareOutput === '') {
            return res.json([]);
        }
        
        let software = JSON.parse(softwareOutput);
        if (!Array.isArray(software)) software = [software];

        software = software.map(s => ({
            name: s.DisplayName,
            version: s.DisplayVersion || 'Unknown',
            publisher: s.Publisher || 'Unknown'
        }));

        res.json(software);
    } catch (error) {
        console.error('Software Error:', error);
        res.json([]);
    }
});

// Dashboard summary
app.get('/api/dashboard', async (req, res) => {
    try {
        const ips = getLocalIPs();
        
        let appsCount = 0;
        let softwareCount = 0;
        
        try {
            const appsResult = await execPowerShell("(Get-Process | Where-Object { $_.MainWindowTitle -ne '' }).Count");
            appsCount = parseInt(appsResult) || 0;
        } catch (e) { }

        try {
            const softwareResult = await execPowerShell("(Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName }).Count");
            softwareCount = parseInt(softwareResult) || 0;
        } catch (e) { }

        res.json({
            hostname: os.hostname(),
            username: os.userInfo().username,
            ipAddresses: ips,
            runningApps: appsCount,
            installedSoftware: softwareCount,
            totalMemory: Math.round(os.totalmem() / (1024 ** 3) * 10) / 10,
            freeMemory: Math.round(os.freemem() / (1024 ** 3) * 10) / 10,
            cpuCount: os.cpus().length,
            uptime: Math.round(os.uptime() / 3600),
            lastUpdate: new Date().toISOString(),
            status: 'Protected',
            connectedPCs: connectedPCs.size,
            alertCount: securityAlerts.length
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Serve static frontend files
app.use(express.static(path.join(__dirname, '../frontend')));

// Start server
app.listen(PORT, '0.0.0.0', () => {
    const ips = getLocalIPs();
    console.log('');
    console.log('╔═══════════════════════════════════════════════════════════════╗');
    console.log('║     🛡️  NexKhad Security Monitor - Enhanced Server             ║');
    console.log('╠═══════════════════════════════════════════════════════════════╣');
    console.log(`║  Local:    http://localhost:${PORT}                              ║`);
    ips.forEach(ip => {
        console.log(`║  Network:  http://${ip.ip}:${PORT}`.padEnd(66) + '║');
    });
    console.log('╠═══════════════════════════════════════════════════════════════╣');
    console.log('║  🔍 Full Scan:   /api/security/scan                            ║');
    console.log('║  🚨 Alerts:      /api/security/alerts                          ║');
    console.log('║  🛡️  Threats:     /api/security/threats                         ║');
    console.log('╚═══════════════════════════════════════════════════════════════╝');
    console.log('');
    console.log('🔒 Security Features Enabled:');
    console.log('   ✅ Malware Pattern Detection (Ransomware, Trojans, RATs, etc.)');
    console.log('   ✅ Ransomware File Extension Scanning');
    console.log('   ✅ Shadow Copy Deletion Monitoring');
    console.log('   ✅ Security Log Analysis');
    console.log('   ✅ Windows Defender Status Check');
    console.log('   ✅ Brute Force Attack Detection');
    console.log('');
});
