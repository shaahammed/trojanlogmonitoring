const API_URL = 'http://localhost:5000/api';

// Tab switching
function showTab(tabName, btn) {
    document.querySelectorAll('.tab-pane').forEach(pane => pane.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(button => button.classList.remove('active'));
    
    document.getElementById(`${tabName}-tab`).classList.add('active');
    btn.classList.add('active');
    
    switch(tabName) {
        case 'apps': loadApps(); break;
        case 'pcs': loadPCs(); break;
        case 'security': loadSecurity(); break;
        case 'licenses': loadLicenses(); break;
        case 'software': loadSoftware(); break;
        case 'logs': loadLogs(); break;
        case 'alerts': loadAlerts(); break;
    }
}

// Load dashboard data
async function loadDashboard() {
    try {
        const response = await fetch(`${API_URL}/dashboard`);
        const data = await response.json();
        
        document.getElementById('runningApps').textContent = data.runningApps || 0;
        document.getElementById('installedSoftware').textContent = data.installedSoftware || 0;
        document.getElementById('memoryInfo').textContent = `${data.totalMemory || 0} GB`;
        document.getElementById('cpuCores').textContent = data.cpuCount || 0;
        document.getElementById('connectedPCs').textContent = (data.connectedPCs || 0) + 1;
        document.getElementById('alertCount').textContent = data.alertCount || 0;
        
        document.getElementById('currentUser').textContent = data.username || 'Unknown';
        document.getElementById('systemHostname').textContent = data.hostname || 'Unknown';
        document.getElementById('systemUptime').textContent = `${data.uptime || 0} hours`;
        
        if (data.ipAddresses && data.ipAddresses.length > 0) {
            const primaryIP = data.ipAddresses[0].ip;
            document.getElementById('currentIP').textContent = primaryIP;
            document.getElementById('ipAddresses').textContent = data.ipAddresses.map(ip => ip.ip).join(', ');
            document.getElementById('serverIP').textContent = primaryIP;
            document.getElementById('pcIP').textContent = primaryIP;
        }
        
        document.getElementById('pcHostname').textContent = data.hostname || 'This System';
        document.getElementById('pcUser').textContent = data.username || 'Unknown';
        document.getElementById('pcApps').textContent = data.runningApps || 0;
        document.getElementById('pcMemory').textContent = `${data.freeMemory || 0} / ${data.totalMemory || 0} GB`;
        
        document.getElementById('lastUpdate').textContent = `Updated: ${new Date().toLocaleTimeString()}`;
    } catch (error) {
        console.error('Dashboard Error:', error);
    }
}

// Load running apps
async function loadApps() {
    try {
        const tbody = document.getElementById('appsTableBody');
        tbody.innerHTML = '<tr><td colspan="7" class="loading">Loading...</td></tr>';
        
        const response = await fetch(`${API_URL}/apps`);
        const apps = await response.json();
        
        if (!apps || apps.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="no-data">No running applications found</td></tr>';
            return;
        }
        
        tbody.innerHTML = apps.map(app => `
            <tr class="${app.risk === 'HIGH' ? 'threat-row' : ''}">
                <td>${app.Id || '-'}</td>
                <td><strong>${app.ProcessName || '-'}</strong></td>
                <td>${app.MainWindowTitle || '-'}</td>
                <td class="${app.Responding ? 'status-ok' : 'status-critical'}">
                    ${app.Responding ? 'Running' : 'Not Responding'}
                </td>
                <td>${(app.CPU || 0).toFixed(2)}</td>
                <td>${(app.Memory || 0).toFixed(2)}</td>
                <td>
                    <span class="risk-${(app.risk || 'low').toLowerCase()}">${app.risk || 'LOW'}</span>
                    ${app.riskReason ? `<br><small class="risk-reason">${app.riskReason}</small>` : ''}
                </td>
            </tr>
        `).join('');
    } catch (error) {
        console.error('Apps Error:', error);
        document.getElementById('appsTableBody').innerHTML = 
            '<tr><td colspan="7" class="no-data">Error loading applications</td></tr>';
    }
}

// Load connected PCs
async function loadPCs() {
    try {
        const response = await fetch(`${API_URL}/pcs`);
        const pcs = await response.json();
        
        const pcGrid = document.getElementById('pcGrid');
        
        Array.from(pcGrid.children).forEach(child => {
            if (!child.classList.contains('current')) {
                child.remove();
            }
        });
        
        pcs.forEach(pc => {
            const card = document.createElement('div');
            card.className = 'pc-card';
            card.innerHTML = `
                <div class="pc-status ${pc.online ? 'online' : 'offline'}">${pc.online ? 'Online' : 'Offline'}</div>
                <h3>${pc.hostname || pc.id}</h3>
                <div class="pc-info">
                    <p><strong>IP:</strong> ${pc.ipAddresses?.[0]?.ip || 'Unknown'}</p>
                    <p><strong>User:</strong> ${pc.username || 'Unknown'}</p>
                    <p><strong>Apps:</strong> ${pc.runningApps || 0}</p>
                    <p><strong>Memory:</strong> ${pc.totalMemory || 0} GB</p>
                    <p><strong>Last Seen:</strong> ${new Date(pc.lastSeen).toLocaleTimeString()}</p>
                </div>
            `;
            pcGrid.appendChild(card);
        });
    } catch (error) {
        console.error('PCs Error:', error);
    }
}

// Load full security scan
async function loadSecurity() {
    try {
        document.getElementById('threatCount').textContent = '...';
        document.getElementById('suspiciousCount').textContent = '...';
        document.getElementById('scanStatus').textContent = 'Scanning...';
        
        const response = await fetch(`${API_URL}/security/scan`);
        const data = await response.json();
        
        document.getElementById('scanStatus').textContent = `Last scan: ${new Date(data.scanTime).toLocaleTimeString()}`;
        document.getElementById('overallRisk').textContent = data.overallRisk;
        document.getElementById('overallRisk').className = `risk-badge risk-${data.overallRisk.toLowerCase()}`;
        
        document.getElementById('threatCount').textContent = data.summary?.totalThreats || 0;
        document.getElementById('suspiciousCount').textContent = data.summary?.suspiciousActivities || 0;
        document.getElementById('criticalCount').textContent = data.summary?.criticalThreats || 0;
        
        // Update Windows Defender status
        if (data.defenderStatus) {
            const defenderEl = document.getElementById('defenderStatus');
            if (data.defenderStatus.realTimeProtection) {
                defenderEl.innerHTML = 'Real-Time Protection: <strong>ENABLED</strong>';
                defenderEl.className = 'defender-ok';
            } else {
                defenderEl.innerHTML = 'Real-Time Protection: <strong>DISABLED</strong>';
                defenderEl.className = 'defender-off';
            }
        }
        
        // Update security status indicators
        const securityStatus = document.getElementById('securityStatus');
        const statusIndicator = document.getElementById('statusIndicator');
        
        if (data.overallRisk === 'CRITICAL') {
            securityStatus.textContent = `${data.summary.criticalThreats} CRITICAL`;
            statusIndicator.textContent = 'CRITICAL THREATS';
            statusIndicator.className = 'status-indicator critical';
        } else if (data.overallRisk === 'HIGH') {
            securityStatus.textContent = `${data.summary.totalThreats} Threats`;
            statusIndicator.textContent = 'THREATS DETECTED';
            statusIndicator.className = 'status-indicator warning';
        } else if (data.overallRisk === 'MEDIUM') {
            securityStatus.textContent = 'Monitor';
            statusIndicator.textContent = 'MONITORING';
            statusIndicator.className = 'status-indicator warning';
        } else {
            securityStatus.textContent = 'OK';
            statusIndicator.textContent = 'PROTECTED';
            statusIndicator.className = 'status-indicator';
        }
        
        // Update threats table
        const threatsBody = document.getElementById('threatsTableBody');
        if (!data.threats || data.threats.length === 0) {
            threatsBody.innerHTML = '<tr><td colspan="7" class="no-data success">No threats detected - System is clean</td></tr>';
        } else {
            threatsBody.innerHTML = data.threats.map(threat => `
                <tr class="threat-row severity-${threat.severity.toLowerCase()}">
                    <td>${new Date(threat.time).toLocaleTimeString()}</td>
                    <td><span class="threat-type">${threat.type}</span></td>
                    <td><strong>${threat.name}</strong></td>
                    <td class="path-cell" title="${threat.path}">${threat.path.substring(0, 40)}...</td>
                    <td><span class="severity-badge severity-${threat.severity.toLowerCase()}">${threat.severity}</span></td>
                    <td>${threat.pattern}</td>
                    <td><button class="btn-action" onclick="alert('Action: ${threat.action}')">${threat.action}</button></td>
                </tr>
            `).join('');
        }
        
        // Update suspicious activities table
        const suspiciousBody = document.getElementById('suspiciousTableBody');
        if (!data.suspiciousActivities || data.suspiciousActivities.length === 0) {
            suspiciousBody.innerHTML = '<tr><td colspan="6" class="no-data success">No suspicious activity detected</td></tr>';
        } else {
            suspiciousBody.innerHTML = data.suspiciousActivities.map(activity => `
                <tr class="suspicious-row">
                    <td>${new Date(activity.time).toLocaleTimeString()}</td>
                    <td><span class="activity-type">${activity.type}</span></td>
                    <td>${activity.description}</td>
                    <td>${activity.process}</td>
                    <td><span class="risk-badge risk-${activity.riskLevel.toLowerCase()}">${activity.riskLevel}</span></td>
                    <td>${activity.count || '-'}</td>
                </tr>
            `).join('');
        }
        
        // Update recent alerts
        const alertsBody = document.getElementById('alertsTableBody');
        if (!data.recentAlerts || data.recentAlerts.length === 0) {
            alertsBody.innerHTML = '<tr><td colspan="5" class="no-data">No recent alerts</td></tr>';
        } else {
            alertsBody.innerHTML = data.recentAlerts.map(alert => `
                <tr class="alert-row severity-${alert.severity.toLowerCase()}">
                    <td>${new Date(alert.timestamp).toLocaleString()}</td>
                    <td><span class="severity-badge severity-${alert.severity.toLowerCase()}">${alert.severity}</span></td>
                    <td><strong>${alert.type}</strong></td>
                    <td>${alert.description}</td>
                    <td>${alert.recommendation || '-'}</td>
                </tr>
            `).join('');
        }
        
    } catch (error) {
        console.error('Security Error:', error);
        document.getElementById('scanStatus').textContent = 'Scan failed';
    }
}

// Load security alerts
async function loadAlerts() {
    try {
        const response = await fetch(`${API_URL}/security/alerts`);
        const alerts = await response.json();
        
        const tbody = document.getElementById('fullAlertsTableBody');
        if (!alerts || alerts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="no-data">No security alerts</td></tr>';
            return;
        }
        
        tbody.innerHTML = alerts.map(alert => `
            <tr class="alert-row severity-${alert.severity.toLowerCase()}">
                <td>${new Date(alert.timestamp).toLocaleString()}</td>
                <td><span class="severity-badge severity-${alert.severity.toLowerCase()}">${alert.severity}</span></td>
                <td><strong>${alert.type}</strong></td>
                <td>${alert.description}</td>
                <td>${alert.source || '-'}</td>
                <td>${alert.recommendation || '-'}</td>
            </tr>
        `).join('');
    } catch (error) {
        console.error('Alerts Error:', error);
    }
}

// Clear all alerts
async function clearAlerts() {
    if (confirm('Clear all security alerts?')) {
        await fetch(`${API_URL}/security/alerts/clear`, { method: 'POST' });
        loadAlerts();
        loadSecurity();
    }
}

// Load licenses
async function loadLicenses() {
    try {
        const tbody = document.getElementById('licensesTableBody');
        tbody.innerHTML = '<tr><td colspan="5" class="loading">Loading...</td></tr>';
        
        const response = await fetch(`${API_URL}/licenses`);
        const licenses = await response.json();
        
        if (!licenses || licenses.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="no-data">No licenses found</td></tr>';
            document.getElementById('licenseStatus').textContent = 'N/A';
            return;
        }
        
        const problems = licenses.filter(l => l.alert !== 'OK').length;
        const licenseStatus = document.getElementById('licenseStatus');
        
        if (problems === 0) {
            licenseStatus.textContent = 'Valid';
        } else {
            licenseStatus.textContent = `${problems} Issue(s)`;
        }
        
        tbody.innerHTML = licenses.map(lic => {
            let alertClass = 'status-ok';
            
            if (lic.alert === 'CRITICAL' || lic.alert === 'NOT_ACTIVATED') {
                alertClass = 'status-critical';
            } else if (lic.alert === 'WARNING') {
                alertClass = 'status-warning';
            }
            
            const expiryDate = lic.expiry === 'Permanent' ? 'Permanent' : 
                new Date(lic.expiry).toLocaleDateString();
            
            const alertText = {
                'OK': 'Valid',
                'WARNING': 'Expiring Soon',
                'CRITICAL': 'Critical',
                'NOT_ACTIVATED': 'Not Activated'
            }[lic.alert] || lic.alert;
            
            return `
                <tr>
                    <td>${lic.name}</td>
                    <td><strong>${lic.status}</strong></td>
                    <td>${expiryDate}</td>
                    <td>${lic.daysLeft !== null ? lic.daysLeft : '-'}</td>
                    <td class="${alertClass}">${alertText}</td>
                </tr>
            `;
        }).join('');
    } catch (error) {
        console.error('Licenses Error:', error);
        document.getElementById('licensesTableBody').innerHTML = 
            '<tr><td colspan="5" class="no-data">Error loading licenses</td></tr>';
    }
}

// Load installed software
async function loadSoftware() {
    try {
        const tbody = document.getElementById('softwareTableBody');
        tbody.innerHTML = '<tr><td colspan="3" class="loading">Loading...</td></tr>';
        
        const response = await fetch(`${API_URL}/software`);
        const software = await response.json();
        
        if (!software || software.length === 0) {
            tbody.innerHTML = '<tr><td colspan="3" class="no-data">No software found</td></tr>';
            return;
        }
        
        tbody.innerHTML = software.map(sw => `
            <tr>
                <td><strong>${sw.name}</strong></td>
                <td>${sw.version}</td>
                <td>${sw.publisher}</td>
            </tr>
        `).join('');
    } catch (error) {
        console.error('Software Error:', error);
        document.getElementById('softwareTableBody').innerHTML = 
            '<tr><td colspan="3" class="no-data">Error loading software</td></tr>';
    }
}

// Load system logs
async function loadLogs() {
    try {
        const tbody = document.getElementById('logsTableBody');
        tbody.innerHTML = '<tr><td colspan="5" class="loading">Loading...</td></tr>';
        
        const logType = document.getElementById('logType').value;
        const response = await fetch(`${API_URL}/logs?type=${logType}&limit=50`);
        const logs = await response.json();
        
        if (!logs || logs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="no-data">No logs found</td></tr>';
            return;
        }
        
        tbody.innerHTML = logs.map(log => {
            let levelClass = '';
            if (log.level === 'Error') levelClass = 'status-critical';
            else if (log.level === 'Warning') levelClass = 'status-warning';
            
            return `
                <tr>
                    <td>${new Date(log.time).toLocaleString()}</td>
                    <td class="${levelClass}">${log.level}</td>
                    <td>${log.source}</td>
                    <td>${log.eventId}</td>
                    <td>${log.message || '-'}</td>
                </tr>
            `;
        }).join('');
    } catch (error) {
        console.error('Logs Error:', error);
        document.getElementById('logsTableBody').innerHTML = 
            '<tr><td colspan="5" class="no-data">Error loading logs</td></tr>';
    }
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
    console.log('NexKhad Security Dashboard Loading...');
    
    loadDashboard();
    loadApps();
    loadSecurity();
    
    // Auto-refresh every 15 seconds
    setInterval(() => {
        loadDashboard();
        
        const activeTab = document.querySelector('.tab-pane.active');
        if (activeTab) {
            const tabId = activeTab.id.replace('-tab', '');
            switch(tabId) {
                case 'apps': loadApps(); break;
                case 'pcs': loadPCs(); break;
                case 'security': loadSecurity(); break;
            }
        }
    }, 15000);
});
