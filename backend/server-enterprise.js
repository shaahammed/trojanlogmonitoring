const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ============================================
// DATABASE - SQLite for 5000+ PCs
// ============================================
const sqlite3 = require('better-sqlite3');
const dbPath = path.join(__dirname, 'nexkhad.db');
const db = new sqlite3(dbPath);

// Initialize database tables
db.exec(`
    CREATE TABLE IF NOT EXISTS pcs (
        id TEXT PRIMARY KEY,
        hostname TEXT NOT NULL,
        username TEXT,
        ip_primary TEXT,
        ip_addresses TEXT,
        os_name TEXT,
        os_version TEXT,
        cpu_name TEXT,
        cpu_cores INTEGER,
        total_memory REAL,
        free_memory REAL,
        uptime INTEGER,
        running_apps INTEGER,
        installed_software INTEGER,
        department TEXT,
        location TEXT,
        tags TEXT,
        status TEXT DEFAULT 'online',
        last_seen DATETIME,
        first_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS security_alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pc_id TEXT,
        severity TEXT,
        type TEXT,
        description TEXT,
        source TEXT,
        recommendation TEXT,
        resolved INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        resolved_at DATETIME,
        FOREIGN KEY (pc_id) REFERENCES pcs(id)
    );

    CREATE TABLE IF NOT EXISTS threats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pc_id TEXT,
        threat_type TEXT,
        name TEXT,
        path TEXT,
        pattern TEXT,
        severity TEXT,
        action TEXT,
        status TEXT DEFAULT 'detected',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (pc_id) REFERENCES pcs(id)
    );

    CREATE TABLE IF NOT EXISTS software_inventory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pc_id TEXT,
        name TEXT,
        version TEXT,
        publisher TEXT,
        install_date TEXT,
        FOREIGN KEY (pc_id) REFERENCES pcs(id)
    );

    CREATE TABLE IF NOT EXISTS pc_licenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pc_id TEXT,
        product TEXT,
        type TEXT,
        status TEXT,
        license_key TEXT,
        expiry_date TEXT,
        days_remaining INTEGER,
        alert TEXT,
        is_manual INTEGER DEFAULT 0,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (pc_id) REFERENCES pcs(id)
    );

    CREATE INDEX IF NOT EXISTS idx_pcs_status ON pcs(status);
    CREATE INDEX IF NOT EXISTS idx_pcs_hostname ON pcs(hostname);
    CREATE INDEX IF NOT EXISTS idx_pcs_department ON pcs(department);
    CREATE INDEX IF NOT EXISTS idx_alerts_pc_id ON security_alerts(pc_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_severity ON security_alerts(severity);
    CREATE INDEX IF NOT EXISTS idx_alerts_resolved ON security_alerts(resolved);
    CREATE TABLE IF NOT EXISTS system_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        level TEXT,
        type TEXT,
        message TEXT,
        metadata TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON system_logs(timestamp);
`);

    // Migration: Add new columns if they don't exist
    try {
        db.exec("ALTER TABLE pcs ADD COLUMN ip_v6 TEXT");
        db.exec("ALTER TABLE pcs ADD COLUMN ip_addresses_v6 TEXT");
        db.exec("ALTER TABLE pcs ADD COLUMN agent_version TEXT");
    } catch (e) { /* Columns likely exist */ }

    try {
        db.exec("ALTER TABLE pcs ADD COLUMN installing_user TEXT");
        db.exec("ALTER TABLE pcs ADD COLUMN install_date DATETIME");
    } catch (e) { /* Columns likely exist */ }

    try {
        db.exec("ALTER TABLE pc_licenses ADD COLUMN is_manual INTEGER DEFAULT 0");
    } catch (e) { /* Column likely exists */ }

    // Log Helper
    function logSystemEvent(level, type, message, metadata = {}) {
        try {
            db.prepare(`
                INSERT INTO system_logs (level, type, message, metadata) 
                VALUES (?, ?, ?, ?)
            `).run(level, type, message, JSON.stringify(metadata));
            
            // Console mirroring
            console.log(`[${level.toUpperCase()}] [${type}] ${message}`);
        } catch (e) {
            console.error("Logging failed:", e);
        }
    }

    // ============================================
    // HELPER FUNCTIONS
    // ============================================
    // ... (helper functions omitted for brevity if unchanged, but I need to be careful with replace) 
    // Wait, replacing lines 104-130 might be too much if I don't include the content.
    // I will target the REGISTER endpoint specifically, and the CREATE TABLE separate or just migration block.

    // Let's stick to updating the Register endpoint logic + Adding migration block at start.
    // I already read lines 1-150. I will insert migration after table creation (line 102).

// ============================================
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

function updatePCStatus() {
    // SQLite's CURRENT_TIMESTAMP is UTC. 
    // We compare with UTC offset using datetime('now', '-5 minutes')
    
    // Find PCs that are about to go offline
    const timedOut = db.prepare(`SELECT id, hostname FROM pcs WHERE status = 'online' AND last_seen < datetime('now', '-5 minutes')`).all();
    
    if (timedOut.length > 0) {
        timedOut.forEach(pc => {
            logSystemEvent('warning', 'agent_offline', `Agent went offline: ${pc.hostname} (${pc.id})`, { pcId: pc.id, hostname: pc.hostname });
        });
        
        db.prepare(`UPDATE pcs SET status = 'offline' WHERE status = 'online' AND last_seen < datetime('now', '-5 minutes')`).run();
    }
}

// Run status update every minute
setInterval(updatePCStatus, 60000);

// NEW: Endpoint for batch log sync from agents
app.post('/api/agent/logs/:pcId', (req, res) => {
    const { pcId } = req.params;
    const { logs } = req.body;
    
    if (!logs || !Array.isArray(logs)) return res.status(400).json({ error: 'Invalid logs format' });

    try {
        const stmt = db.prepare('INSERT INTO system_logs (timestamp, level, type, message, metadata) VALUES (?, ?, ?, ?, ?)');
        
        const transaction = db.transaction((logArray) => {
            for (const log of logArray) {
                // metadata should be stringified
                const meta = typeof log.metadata === 'string' ? log.metadata : JSON.stringify(log.metadata || {});
                stmt.run(log.timestamp || new Date().toISOString(), log.level, log.type, log.message, meta);
            }
        });

        transaction(logs);
        res.json({ success: true, count: logs.length });
    } catch (error) {
        console.error('Batch log error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// AGENT REGISTRATION & UPDATE ENDPOINTS
// ============================================

// Register new PC
app.post('/api/agent/register', (req, res) => {
    const data = req.body;
    const pcId = data.pcId || `${data.hostname}-${Date.now()}`;
    
    try {
        const existing = db.prepare('SELECT id FROM pcs WHERE id = ?').get(pcId);
        
        const agentVer = data.agentVersion || '2.0.0';
        const ipv6 = data.ipV6 || '';
        const ipv6List = JSON.stringify(data.ipAddressesV6 || []);

        if (existing) {
            // Update existing PC
            db.prepare(`
                UPDATE pcs SET 
                    hostname = ?, username = ?, ip_primary = ?, ip_addresses = ?,
                    os_name = ?, os_version = ?, cpu_name = ?, cpu_cores = ?,
                    total_memory = ?, free_memory = ?, uptime = ?,
                    running_apps = ?, installed_software = ?,
                    department = ?, location = ?, tags = ?,
                    ip_v6 = ?, ip_addresses_v6 = ?, agent_version = ?,
                    installing_user = ?, install_date = ?,
                    status = 'online', last_seen = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(
                data.hostname || '', data.username || '', data.ipPrimary || '', JSON.stringify(data.ipAddresses || []),
                data.osName || '', data.osVersion || '', data.cpuName || '', data.cpuCores || 0,
                data.totalMemory || 0, data.freeMemory || 0, data.uptime || 0,
                data.runningApps || 0, data.installedSoftware || 0,
                data.department || '', data.location || '', data.tags || '',
                ipv6, ipv6List, agentVer,
                data.installingUser || '', data.installDate || '',
                pcId
            );
        } else {
            // Insert new PC
            db.prepare(`
                INSERT INTO pcs (
                    id, hostname, username, ip_primary, ip_addresses,
                    os_name, os_version, cpu_name, cpu_cores,
                    total_memory, free_memory, uptime,
                    running_apps, installed_software,
                    department, location, tags,
                    ip_v6, ip_addresses_v6, agent_version,
                    installing_user, install_date,
                    status, last_seen
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', CURRENT_TIMESTAMP)
            `).run(
                pcId, data.hostname || 'Unknown', data.username || '', data.ipPrimary || '', JSON.stringify(data.ipAddresses || []),
                data.osName || '', data.osVersion || '', data.cpuName || '', data.cpuCores || 0,
                data.totalMemory || 0, data.freeMemory || 0, data.uptime || 0,
                data.runningApps || 0, data.installedSoftware || 0,
                data.department || '', data.location || '', data.tags || '',
                ipv6, ipv6List, agentVer,
                data.installingUser || '', data.installDate || ''
            );
        }
        
        if (existing) {
            logSystemEvent('info', 'agent_updated', `PC Updated: ${pcId}`, { hostname: data.hostname, ip: data.ipPrimary });
        } else {
            logSystemEvent('info', 'agent_registered', `New PC Registered: ${pcId}`, { hostname: data.hostname, ip: data.ipPrimary });
        }
        res.json({ success: true, pcId });
    } catch (error) {
        logSystemEvent('error', 'registration_failed', `Registration error for ${pcId}: ${error.message}`);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get System Logs
app.get('/api/logs', (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 50;
        const search = req.query.search;
        
        let logs;
        if (search) {
            logs = db.prepare(`
                SELECT * FROM system_logs 
                WHERE message LIKE ? OR metadata LIKE ? 
                ORDER BY timestamp DESC LIMIT ?
            `).all(`%${search}%`, `%${search}%`, limit);
        } else {
            logs = db.prepare('SELECT * FROM system_logs ORDER BY timestamp DESC LIMIT ?').all(limit);
        }
        
        res.json(logs);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Network Discovery
app.get('/api/deploy/discover', (req, res) => {
    // Quick ARP scan to find active devices in the same subnet
    exec('arp -a', (error, stdout, stderr) => {
        if (error) return res.status(500).json({ error: error.message });
        
        const lines = stdout.split('\n');
        const devices = [];
        const ipRegex = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/;
        
        lines.forEach(line => {
            const match = line.match(ipRegex);
            if (match && !line.includes('255.255.255.255')) {
                devices.push({
                    ip: match[1],
                    type: line.includes('dynamic') ? 'Dynamic' : 'Static'
                });
            }
        });
        
        res.json(devices);
    });
});

// Remote Push Installation
app.post('/api/deploy/push', (req, res) => {
    const { target, username, password } = req.body;
    if (!target) return res.status(400).json({ error: 'Target IP/Hostname required' });

    logSystemEvent('info', 'push_started', `Remote push initiated for ${target}`, { target });

    // Use Deploy-Batch.ps1 logic or similar to push the agent
    // For now, we simulate the call to a deployment script
    const scriptPath = path.join(__dirname, '..', 'agent', 'Deploy-Batch.ps1');
    const serverUrl = `http://${req.headers.host}`;
    
    const cmd = `powershell -ExecutionPolicy Bypass -File "${scriptPath}" -ServerURL "${serverUrl}" -Target "${target}"`;
    
    exec(cmd, (error, stdout, stderr) => {
        if (error) {
            logSystemEvent('error', 'push_failed', `Push to ${target} failed: ${error.message}`, { error: error.message });
            return res.status(500).json({ success: false, error: error.message });
        }
        
        logSystemEvent('success', 'push_completed', `Push to ${target} successfully triggered`, { output: stdout });
        res.json({ success: true, message: 'Deployment triggered', output: stdout });
    });
});

// Check for agent updates
app.get('/api/agent/update-check', (req, res) => {
    res.json({
        latestVersion: "2.1.0",
        downloadUrl: `http://${req.headers.host}/downloads/NexKhadAgent.msi`, 
        changes: "Initial Enterprise Release with IPv6 support",
        forceUpdate: false
    });
});
// Agent heartbeat/update
app.post('/api/agent/update/:pcId', (req, res) => {
    const { pcId } = req.params;
    const data = req.body;
    
    try {
        db.prepare(`
            UPDATE pcs SET 
                hostname = COALESCE(?, hostname),
                username = COALESCE(?, username),
                ip_primary = COALESCE(?, ip_primary),
                total_memory = COALESCE(?, total_memory),
                free_memory = COALESCE(?, free_memory),
                uptime = COALESCE(?, uptime),
                running_apps = COALESCE(?, running_apps),
                status = 'online',
                last_seen = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(
            data.hostname || null, data.username || null, data.ipPrimary || null,
            data.totalMemory || null, data.freeMemory || null, data.uptime || null,
            data.runningApps || null, pcId
        );
        
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Report security threat
app.post('/api/agent/threat/:pcId', (req, res) => {
    const { pcId } = req.params;
    const threat = req.body;
    
    try {
        db.prepare(`
            INSERT INTO threats (pc_id, threat_type, name, path, pattern, severity, action)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(pcId, threat.type, threat.name, threat.path, threat.pattern, threat.severity, threat.action);
        
        // Also create an alert
        db.prepare(`
            INSERT INTO security_alerts (pc_id, severity, type, description, source, recommendation)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            pcId, threat.severity, threat.type,
            `${threat.name}: ${threat.pattern}`,
            'Agent Security Scan',
            threat.action
        );
        
        console.log(`[THREAT] ${pcId}: ${threat.severity} - ${threat.type} - ${threat.name}`);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Report alert
app.post('/api/agent/alert/:pcId', (req, res) => {
    const { pcId } = req.params;
    const alert = req.body;
    
    try {
        db.prepare(`
            INSERT INTO security_alerts (pc_id, severity, type, description, source, recommendation)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(pcId, alert.severity, alert.type, alert.description, alert.source, alert.recommendation);
        
        console.log(`[ALERT] ${pcId}: ${alert.severity} - ${alert.type}`);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Receive running applications from agent
app.post('/api/agent/apps/:pcId', (req, res) => {
    const { pcId } = req.params;
    const { apps } = req.body;
    
    try {
        // Create apps table if not exists
        db.exec(`
            CREATE TABLE IF NOT EXISTS running_apps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pc_id TEXT,
                pid INTEGER,
                name TEXT,
                title TEXT,
                status TEXT,
                cpu REAL,
                memory_mb REAL,
                path TEXT,
                start_time TEXT,
                company TEXT,
                description TEXT,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        // Clear old apps for this PC and insert new ones
        db.prepare('DELETE FROM running_apps WHERE pc_id = ?').run(pcId);
        
        const insertStmt = db.prepare(`
            INSERT INTO running_apps (pc_id, pid, name, title, status, cpu, memory_mb, path, start_time, company, description)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        
        if (apps && Array.isArray(apps)) {
            apps.forEach(app => {
                insertStmt.run(pcId, app.pid, app.name, app.title, app.status, app.cpu, app.memoryMB, app.path, app.startTime, app.company, app.description);
            });
        }
        
        console.log(`[APPS] ${pcId}: ${apps?.length || 0} running applications`);
        res.json({ success: true });
    } catch (error) {
        console.error('Apps error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Receive installed software from agent
app.post('/api/agent/software/:pcId', (req, res) => {
    const { pcId } = req.params;
    const { software } = req.body;
    
    try {
        // Create software table if not exists
        db.exec(`
            CREATE TABLE IF NOT EXISTS installed_software (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pc_id TEXT,
                name TEXT,
                version TEXT,
                publisher TEXT,
                install_date TEXT,
                install_location TEXT,
                size_mb REAL,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        // Only update if we have new software data
        if (software && Array.isArray(software) && software.length > 0) {
            db.prepare('DELETE FROM installed_software WHERE pc_id = ?').run(pcId);
            
            const insertStmt = db.prepare(`
                INSERT INTO installed_software (pc_id, name, version, publisher, install_date, install_location, size_mb)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `);
            
            software.forEach(sw => {
                insertStmt.run(pcId, sw.name, sw.version, sw.publisher, sw.installDate, sw.installLocation, sw.size);
            });
            
            console.log(`[SOFTWARE] ${pcId}: ${software.length} installed software`);
        }
        
        res.json({ success: true });
    } catch (error) {
        console.error('Software error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Receive licenses from agent
app.post('/api/agent/licenses/:pcId', (req, res) => {
    const { pcId } = req.params;
    const { licenses } = req.body;
    
    try {
        if (licenses && Array.isArray(licenses) && licenses.length > 0) {
            // Get existing manual overrides
            const existing = db.prepare('SELECT product, license_key, expiry_date, days_remaining, alert FROM pc_licenses WHERE pc_id = ? AND is_manual = 1').all(pcId);
            const manualMap = {};
            existing.forEach(row => manualMap[row.product] = row);

            // Refresh entries for this PC
            db.prepare('DELETE FROM pc_licenses WHERE pc_id = ?').run(pcId);
            
            const insertStmt = db.prepare(`
                INSERT INTO pc_licenses (pc_id, product, type, status, license_key, expiry_date, days_remaining, alert, is_manual)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `);
            
            licenses.forEach(lic => {
                let key = lic.key;
                let expiry = lic.expiryDate;
                let days = lic.daysRemaining;
                let alert = lic.alert;
                let isManual = 0;

                // If user manually edited this license before, restore their values
                if (manualMap[lic.product]) {
                    const saved = manualMap[lic.product];
                    key = saved.license_key;
                    expiry = saved.expiry_date;
                    days = saved.days_remaining;
                    isManual = 1;

                     // Re-evaluate alert logic for manual dates
                     if (expiry && expiry !== 'Permanent' && expiry !== 'N/A') {
                        const expiryDate = new Date(expiry);
                        const now = new Date();
                        const diffTime = expiryDate - now;
                        const calcDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                        days = calcDays;
                        
                        if (days < 0) alert = 'CRITICAL';
                        else if (days < 30) alert = 'WARNING';
                        else alert = 'OK';
                    }
                }

                insertStmt.run(pcId, lic.product, lic.type, lic.status, key, expiry, days, alert, isManual);
            });
            
            console.log(`[LICENSE] ${pcId}: ${licenses.length} licenses (Preserved ${Object.keys(manualMap).length} manual overrides)`);
        }
        
        res.json({ success: true });
    } catch (error) {
        console.error('License error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get running apps for a PC
app.get('/api/pcs/:pcId/apps', (req, res) => {
    const { pcId } = req.params;
    try {
        const apps = db.prepare('SELECT * FROM running_apps WHERE pc_id = ? ORDER BY memory_mb DESC').all(pcId);
        res.json(apps || []);
    } catch (error) {
        res.json([]);
    }
});

// Get installed software for a PC
app.get('/api/pcs/:pcId/software', (req, res) => {
    const { pcId } = req.params;
    try {
        const software = db.prepare('SELECT * FROM installed_software WHERE pc_id = ? ORDER BY name').all(pcId);
        res.json(software || []);
    } catch (error) {
        res.json([]);
    }
});

// Get licenses for a PC
app.get('/api/pcs/:pcId/licenses', (req, res) => {
    const { pcId } = req.params;
    try {
        const licenses = db.prepare('SELECT * FROM pc_licenses WHERE pc_id = ? ORDER BY product').all(pcId);
        res.json(licenses || []);
    } catch (error) {
        res.json([]);
    }
});

// Get all licenses across all PCs (for license management)
app.get('/api/licenses/all', (req, res) => {
    try {
        const licenses = db.prepare(`
            SELECT l.*, p.hostname, p.department 
            FROM pc_licenses l
            JOIN pcs p ON l.pc_id = p.id
            ORDER BY l.alert DESC, l.expiry_date ASC
        `).all();
        res.json(licenses || []);
    } catch (error) {
        res.json([]);
    }
});

// Update license details (Manual Override)
app.post('/api/licenses/:id/update', (req, res) => {
    const { id } = req.params;
    const { expiry_date, license_key } = req.body;
    
    try {
        // Calculate days remaining and alert status based on new date
        let days_remaining = null;
        let alert = 'INFO';
        
        if (expiry_date && expiry_date !== 'Permanent' && expiry_date !== 'N/A') {
            const expiry = new Date(expiry_date);
            const now = new Date();
            const diffTime = expiry - now;
            days_remaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            
            if (days_remaining < 0) alert = 'CRITICAL'; // Expired
            else if (days_remaining < 30) alert = 'WARNING'; // Expiring soon
            else alert = 'OK';
        }

        db.prepare(`
            UPDATE pc_licenses 
            SET expiry_date = ?, license_key = ?, days_remaining = ?, alert = ?
            WHERE id = ?
        `).run(expiry_date, license_key, days_remaining, alert, id);
        
        res.json({ success: true });
    } catch (error) {
        console.error('Update License Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get all software across all PCs (for software inventory)
app.get('/api/software/all', (req, res) => {
    const { search, publisher } = req.query;
    try {
        let query = `
            SELECT s.name, s.version, s.publisher, COUNT(*) as install_count,
                   GROUP_CONCAT(DISTINCT p.hostname) as installed_on
            FROM installed_software s
            JOIN pcs p ON s.pc_id = p.id
        `;
        
        const params = [];
        if (search) {
            query += ' WHERE s.name LIKE ?';
            params.push(`%${search}%`);
        }
        
        query += ' GROUP BY s.name, s.version ORDER BY install_count DESC, s.name';
        
        const software = db.prepare(query).all(...params);
        res.json(software || []);
    } catch (error) {
        res.json([]);
    }
});

// ============================================
// DASHBOARD API ENDPOINTS
// ============================================

// Get all PCs with filtering, pagination, search
app.get('/api/pcs', (req, res) => {
    const { 
        page = 1, 
        limit = 50, 
        status, 
        search, 
        department,
        sortBy = 'last_seen',
        sortOrder = 'DESC'
    } = req.query;
    
    const offset = (page - 1) * limit;
    let whereClause = '1=1';
    const params = [];
    
    if (status) {
        whereClause += ' AND status = ?';
        params.push(status);
    }
    
    if (department) {
        whereClause += ' AND department = ?';
        params.push(department);
    }
    
    if (search) {
        whereClause += ' AND (hostname LIKE ? OR username LIKE ? OR ip_primary LIKE ?)';
        const searchTerm = `%${search}%`;
        params.push(searchTerm, searchTerm, searchTerm);
    }
    
    // Get total count
    const countResult = db.prepare(`SELECT COUNT(*) as total FROM pcs WHERE ${whereClause}`).get(...params);
    
    // Get PCs
    const validSortColumns = ['hostname', 'last_seen', 'status', 'running_apps', 'total_memory', 'department'];
    const sortColumn = validSortColumns.includes(sortBy) ? sortBy : 'last_seen';
    const order = sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    
    const pcs = db.prepare(`
        SELECT * FROM pcs 
        WHERE ${whereClause} 
        ORDER BY ${sortColumn} ${order}
        LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), parseInt(offset));
    
    res.json({
        pcs: pcs.map(pc => ({
            ...pc,
            ipAddresses: pc.ip_addresses ? JSON.parse(pc.ip_addresses) : []
        })),
        pagination: {
            page: parseInt(page),
            limit: parseInt(limit),
            total: countResult.total,
            totalPages: Math.ceil(countResult.total / limit)
        }
    });
});

// Get single PC details
app.get('/api/pcs/:pcId', (req, res) => {
    const { pcId } = req.params;
    const pc = db.prepare('SELECT * FROM pcs WHERE id = ?').get(pcId);
    
    if (!pc) {
        return res.status(404).json({ error: 'PC not found' });
    }
    
    const alerts = db.prepare(`
        SELECT * FROM security_alerts 
        WHERE pc_id = ? AND resolved = 0 
        ORDER BY created_at DESC LIMIT 20
    `).all(pcId);
    
    const threats = db.prepare(`
        SELECT * FROM threats 
        WHERE pc_id = ? 
        ORDER BY created_at DESC LIMIT 20
    `).all(pcId);
    
    res.json({
        ...pc,
        ipAddresses: pc.ip_addresses ? JSON.parse(pc.ip_addresses) : [],
        alerts,
        threats
    });
});

// Dashboard summary
app.get('/api/dashboard', (req, res) => {
    try {
        const stats = db.prepare(`
            SELECT 
                COUNT(*) as totalPCs,
                SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END) as onlinePCs,
                SUM(CASE WHEN status = 'offline' THEN 1 ELSE 0 END) as offlinePCs,
                SUM(running_apps) as totalApps,
                SUM(installed_software) as totalSoftware,
                AVG(total_memory) as avgMemory,
                AVG(cpu_cores) as avgCores
            FROM pcs
        `).get();
        
        const alertStats = db.prepare(`
            SELECT 
                COUNT(*) as totalAlerts,
                SUM(CASE WHEN severity = 'CRITICAL' THEN 1 ELSE 0 END) as criticalAlerts,
                SUM(CASE WHEN severity = 'WARNING' THEN 1 ELSE 0 END) as warningAlerts,
                SUM(CASE WHEN resolved = 0 THEN 1 ELSE 0 END) as unresolvedAlerts
            FROM security_alerts
        `).get();
        
        const threatStats = db.prepare(`
            SELECT COUNT(*) as totalThreats FROM threats WHERE status = 'detected'
        `).get();
        
        const recentAlerts = db.prepare(`
            SELECT sa.*, p.hostname 
            FROM security_alerts sa
            JOIN pcs p ON sa.pc_id = p.id
            WHERE sa.resolved = 0
            ORDER BY sa.created_at DESC
            LIMIT 10
        `).all();
        
        const ips = getLocalIPs();
        
        res.json({
            server: {
                hostname: os.hostname(),
                username: os.userInfo().username,
                ipAddresses: ips,
                uptime: Math.round(os.uptime() / 3600)
            },
            stats: {
                totalPCs: stats.totalPCs || 0,
                onlinePCs: stats.onlinePCs || 0,
                offlinePCs: stats.offlinePCs || 0,
                totalApps: stats.totalApps || 0,
                totalSoftware: stats.totalSoftware || 0,
                avgMemory: Math.round((stats.avgMemory || 0) * 10) / 10,
                avgCores: Math.round(stats.avgCores || 0)
            },
            alerts: {
                total: alertStats.totalAlerts || 0,
                critical: alertStats.criticalAlerts || 0,
                warning: alertStats.warningAlerts || 0,
                unresolved: alertStats.unresolvedAlerts || 0
            },
            threats: {
                active: threatStats.totalThreats || 0
            },
            recentAlerts,
            connectedPCs: stats.onlinePCs || 0,
            alertCount: alertStats.unresolvedAlerts || 0
        });
    } catch (error) {
        console.error('Dashboard error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get all alerts
app.get('/api/security/alerts', (req, res) => {
    const { page = 1, limit = 100, severity, resolved, pcId } = req.query;
    const offset = (page - 1) * limit;
    
    let whereClause = '1=1';
    const params = [];
    
    if (severity) {
        whereClause += ' AND sa.severity = ?';
        params.push(severity);
    }
    
    if (resolved !== undefined) {
        whereClause += ' AND sa.resolved = ?';
        params.push(resolved === 'true' ? 1 : 0);
    }
    
    if (pcId) {
        whereClause += ' AND sa.pc_id = ?';
        params.push(pcId);
    }
    
    const alerts = db.prepare(`
        SELECT sa.*, p.hostname, p.ip_primary
        FROM security_alerts sa
        LEFT JOIN pcs p ON sa.pc_id = p.id
        WHERE ${whereClause}
        ORDER BY sa.created_at DESC
        LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), parseInt(offset));
    
    res.json(alerts);
});

// Resolve alert
app.post('/api/security/alerts/:alertId/resolve', (req, res) => {
    const { alertId } = req.params;
    db.prepare(`UPDATE security_alerts SET resolved = 1, resolved_at = CURRENT_TIMESTAMP WHERE id = ?`).run(alertId);
    res.json({ success: true });
});

// Clear all alerts
app.post('/api/security/alerts/clear', (req, res) => {
    db.prepare(`UPDATE security_alerts SET resolved = 1, resolved_at = CURRENT_TIMESTAMP WHERE resolved = 0`).run();
    res.json({ success: true });
});

// Get departments list
app.get('/api/departments', (req, res) => {
    const departments = db.prepare(`
        SELECT DISTINCT department, COUNT(*) as count 
        FROM pcs 
        WHERE department != '' 
        GROUP BY department
    `).all();
    res.json(departments);
});

// Bulk operations
app.post('/api/pcs/bulk-action', (req, res) => {
    const { action, pcIds } = req.body;
    
    if (!pcIds || !Array.isArray(pcIds)) {
        return res.status(400).json({ error: 'Invalid PC IDs' });
    }
    
    try {
        switch (action) {
            case 'delete':
                const deleteStmt = db.prepare('DELETE FROM pcs WHERE id = ?');
                pcIds.forEach(id => deleteStmt.run(id));
                break;
            case 'set_offline':
                const offlineStmt = db.prepare("UPDATE pcs SET status = 'offline' WHERE id = ?");
                pcIds.forEach(id => offlineStmt.run(id));
                break;
        }
        res.json({ success: true, affected: pcIds.length });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Export data
app.get('/api/export/pcs', (req, res) => {
    const pcs = db.prepare('SELECT * FROM pcs ORDER BY hostname').all();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=nexkhad-pcs-export.json');
    res.json(pcs);
});

// ============================================
// LOCAL PC ENDPOINTS (for server's own data)
// ============================================

function execPowerShell(command) {
    return new Promise((resolve, reject) => {
        const psCommand = command.replace(/"/g, '\\"');
        exec(`powershell.exe -NoProfile -Command "${psCommand}"`, 
            { maxBuffer: 1024 * 1024 * 10 },
            (error, stdout, stderr) => {
                if (error) { reject(error); return; }
                resolve(stdout.trim());
            }
        );
    });
}

app.get('/api/apps', async (req, res) => {
    try {
        const appsCmd = `Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object Id, ProcessName, MainWindowTitle, @{N='Responding';E={$_.Responding}}, @{N='CPU';E={[math]::Round($_.CPU,2)}}, @{N='Memory';E={[math]::Round($_.WorkingSet64/1MB,2)}} | ConvertTo-Json -Compress`;
        const output = await execPowerShell(appsCmd);
        if (!output) return res.json([]);
        let apps = JSON.parse(output);
        if (!Array.isArray(apps)) apps = [apps];
        res.json(apps.map(app => ({ ...app, risk: 'LOW' })));
    } catch (error) {
        res.json([]);
    }
});

app.get('/api/licenses', async (req, res) => {
    try {
        const cmd = `Get-CimInstance SoftwareLicensingProduct | Where-Object { $_.PartialProductKey -ne $null } | Select-Object Name, LicenseStatus, GracePeriodRemaining | ConvertTo-Json -Compress`;
        const output = await execPowerShell(cmd);
        if (!output) return res.json([]);
        let licenses = JSON.parse(output);
        if (!Array.isArray(licenses)) licenses = [licenses];
        res.json(licenses.map(lic => ({
            name: lic.Name,
            status: ['Unlicensed','Licensed','OOBGrace','OOTGrace','NonGenuine','Notification'][lic.LicenseStatus] || 'Unknown',
            expiry: 'Permanent',
            daysLeft: null,
            alert: lic.LicenseStatus === 1 ? 'OK' : 'WARNING'
        })));
    } catch (error) {
        res.json([]);
    }
});

app.get('/api/software', async (req, res) => {
    try {
        const cmd = `Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName } | Select-Object DisplayName, DisplayVersion, Publisher | ConvertTo-Json -Compress`;
        const output = await execPowerShell(cmd);
        if (!output) return res.json([]);
        let software = JSON.parse(output);
        if (!Array.isArray(software)) software = [software];
        res.json(software.map(s => ({
            name: s.DisplayName,
            version: s.DisplayVersion || 'Unknown',
            publisher: s.Publisher || 'Unknown'
        })));
    } catch (error) {
        res.json([]);
    }
});

app.get('/api/logs', async (req, res) => {
    try {
        const logType = req.query.type || 'System';
        const cmd = `Get-EventLog -LogName ${logType} -Newest 50 -ErrorAction SilentlyContinue | Select-Object TimeGenerated, EntryType, Source, InstanceId, @{N='Message';E={$_.Message.Substring(0,[Math]::Min(200,$_.Message.Length))}} | ConvertTo-Json -Compress`;
        const output = await execPowerShell(cmd);
        if (!output) return res.json([]);
        let logs = JSON.parse(output);
        if (!Array.isArray(logs)) logs = [logs];
        res.json(logs.map(log => ({
            time: log.TimeGenerated,
            level: log.EntryType,
            source: log.Source,
            eventId: log.InstanceId,
            message: log.Message || ''
        })));
    } catch (error) {
        res.json([]);
    }
});

app.get('/api/security/scan', async (req, res) => {
    res.json({
        scanTime: new Date().toISOString(),
        overallRisk: 'LOW',
        summary: { totalThreats: 0, criticalThreats: 0, suspiciousActivities: 0 },
        threats: [],
        suspiciousActivities: [],
        defenderStatus: { realTimeProtection: true },
        recentAlerts: []
    });
});

app.get('/api/security/threats', (req, res) => {
    res.json({ threats: [], suspiciousActivities: [], alertCount: 0 });
});

// Download Agent Files
app.get('/api/agent/download/:filename', (req, res) => {
    const filename = req.params.filename;
    // Security check: only allow specific agent files
    const allowedFiles = ['NexKhadAgent.ps1', 'Install-Single.bat', 'Deploy-Batch.ps1', 'Deploy-GPO.ps1'];
    
    if (!allowedFiles.includes(filename)) {
        return res.status(403).json({ error: 'Access denied' });
    }
    
    const filePath = path.join(__dirname, '..', 'agent', filename);
    if (fs.existsSync(filePath)) {
        res.download(filePath);
    } else {
        res.status(404).json({ error: 'File not found' });
    }
});

// Serve static files
app.use(express.static(path.join(__dirname, '../frontend')));

// Start server
app.listen(PORT, '0.0.0.0', () => {
    const ips = getLocalIPs();
    console.log('');
    console.log('╔══════════════════════════════════════════════════════════════════╗');
    console.log('║           NEXKHAD ENTERPRISE SECURITY SERVER                      ║');
    console.log('║                   Multi-PC Management System                      ║');
    console.log('╠══════════════════════════════════════════════════════════════════╣');
    console.log(`║  Database: ${dbPath.substring(0, 50).padEnd(54)}║`);
    console.log('╠══════════════════════════════════════════════════════════════════╣');
    console.log(`║  Local:    http://localhost:${PORT}                                 ║`);
    ips.forEach(ip => {
        console.log(`║  Network:  http://${ip.ip}:${PORT}`.padEnd(69) + '║');
    });
    console.log('╠══════════════════════════════════════════════════════════════════╣');
    console.log('║  AGENT ENDPOINTS:                                                 ║');
    console.log('║    POST /api/agent/register     - Register new PC                 ║');
    console.log('║    POST /api/agent/update/:id   - Update PC data                  ║');
    console.log('║    POST /api/agent/threat/:id   - Report threat                   ║');
    console.log('║    POST /api/agent/alert/:id    - Report alert                    ║');
    console.log('╠══════════════════════════════════════════════════════════════════╣');
    console.log('║  DASHBOARD ENDPOINTS:                                             ║');
    console.log('║    GET  /api/dashboard          - Summary stats                   ║');
    console.log('║    GET  /api/pcs                - List all PCs (paginated)        ║');
    console.log('║    GET  /api/pcs/:id            - Single PC details               ║');
    console.log('║    GET  /api/security/alerts    - All alerts                      ║');
    console.log('╚══════════════════════════════════════════════════════════════════╝');
    console.log('');
    console.log(`Ready for 5000+ PC connections...`);
    console.log('');
});
