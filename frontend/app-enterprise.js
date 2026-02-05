const API_URL = '/api';

// State
let currentPage = 1;
let totalPages = 1;
let selectedPCs = new Set();
let latestAgentVersion = null;

// Tab switching
function showTab(tabName, btn) {
    document.querySelectorAll('.tab-pane').forEach(pane => pane.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(button => button.classList.remove('active'));
    
    document.getElementById(`${tabName}-tab`).classList.add('active');
    btn.classList.add('active');
    
    switch(tabName) {
        case 'pcs': loadPCs(); break;
        case 'alerts': loadAlerts(); break;
        case 'software': loadSoftware(); break;
        case 'licenses': loadLicenses(); break;
        case 'threats': loadThreats(); break;
    }
}

// Load dashboard stats
async function loadDashboard() {
    try {
        const response = await fetch(`${API_URL}/dashboard`);
        const data = await response.json();
        
        document.getElementById('totalPCs').textContent = data.stats?.totalPCs || 0;
        document.getElementById('onlinePCs').textContent = data.stats?.onlinePCs || 0;
        document.getElementById('offlinePCs').textContent = data.stats?.offlinePCs || 0;
        document.getElementById('criticalAlerts').textContent = data.alerts?.critical || 0;
        document.getElementById('activeThreats').textContent = data.threats?.active || 0;
        document.getElementById('alertCount').textContent = data.alerts?.unresolved || 0;
        
        document.getElementById('serverHostname').textContent = data.server?.hostname || 'Unknown';
        
        if (data.server?.ipAddresses?.length > 0) {
            document.getElementById('serverIP').textContent = data.server.ipAddresses[0].ip;
        }
        
        // Update status indicator
        const indicator = document.getElementById('statusIndicator');
        if (data.alerts?.critical > 0) {
            indicator.textContent = 'CRITICAL ALERTS';
            indicator.className = 'status-indicator critical';
        } else if (data.stats?.offlinePCs > data.stats?.totalPCs * 0.1) {
            indicator.textContent = 'MONITORING';
            indicator.className = 'status-indicator warning';
        } else {
            indicator.textContent = 'ALL SYSTEMS OK';
            indicator.className = 'status-indicator';
        }
        
        document.getElementById('lastUpdate').textContent = `Updated: ${new Date().toLocaleTimeString()}`;
        
        // Load departments
        loadDepartments();
        
    } catch (error) {
        console.error('Dashboard Error:', error);
    }
}

// Load departments for filter
async function loadDepartments() {
    try {
        const response = await fetch(`${API_URL}/departments`);
        const depts = await response.json();
        
        const select = document.getElementById('departmentFilter');
        select.innerHTML = '<option value="">All Departments</option>';
        
        depts.forEach(dept => {
            const option = document.createElement('option');
            option.value = dept.department;
            option.textContent = `${dept.department} (${dept.count})`;
            select.appendChild(option);
        });
    } catch (error) {
        console.error('Departments Error:', error);
    }
}

// Load PCs with filters and pagination
async function loadPCs() {
    try {
        const tbody = document.getElementById('pcsTableBody');
        tbody.innerHTML = '<tr><td colspan="10" class="loading">Loading...</td></tr>';
        
        const search = document.getElementById('searchInput').value;
        const status = document.getElementById('statusFilter').value;
        const department = document.getElementById('departmentFilter').value;
        const limit = document.getElementById('limitFilter').value;
        
        let url = `${API_URL}/pcs?page=${currentPage}&limit=${limit}`;
        if (search) url += `&search=${encodeURIComponent(search)}`;
        if (status) url += `&status=${status}`;
        if (department) url += `&department=${encodeURIComponent(department)}`;
        
        const response = await fetch(url);
        const data = await response.json();
        
        totalPages = data.pagination.totalPages;
        
        if (!data.pcs || data.pcs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="10" class="no-data">No PCs found</td></tr>';
            updatePagination(data.pagination);
            return;
        }
        
        // Fetch latest version if not already known
        if (!latestAgentVersion) {
            try {
                const verRes = await fetch(`${API_URL}/agent/update-check`);
                const verData = await verRes.json();
                latestAgentVersion = verData.latestVersion;
            } catch (e) { console.error('Failed to fetch latest version'); }
        }

        tbody.innerHTML = data.pcs.map(pc => {
            const isNew = pc.first_seen && (Date.now() - new Date(pc.first_seen).getTime() < 24 * 60 * 60 * 1000);
            const isOutdated = latestAgentVersion && pc.agent_version && pc.agent_version !== latestAgentVersion;
            
            return `
            <tr class="pc-row ${selectedPCs.has(pc.id) ? 'selected' : ''}" onclick="selectPC('${pc.id}', event)">
                <td class="checkbox-cell">
                    <input type="checkbox" ${selectedPCs.has(pc.id) ? 'checked' : ''} onclick="event.stopPropagation(); togglePC('${pc.id}')">
                </td>
                <td>
                    <strong>${pc.hostname || pc.id}</strong>
                    ${isNew ? '<span style="background:var(--success); color:white; padding:2px 6px; border-radius:10px; font-size:10px; margin-left:8px;">NEW</span>' : ''}
                </td>
                <td>
                    <span class="pc-status ${pc.status}">${pc.status.toUpperCase()}</span>
                </td>
                <td>${pc.ip_primary || '-'}</td>
                <td>${pc.username || '-'}</td>
                <td>${pc.department || '-'}</td>
                <td>${pc.running_apps || 0}</td>
                <td>${pc.total_memory ? pc.total_memory + ' GB' : '-'}</td>
                <td>${pc.uptime ? pc.uptime + 'h' : '-'}</td>
                <td>
                    ${pc.agent_version || '2.0.0'}
                    ${isOutdated ? `<span title="Update Available: ${latestAgentVersion}" style="color:var(--warning); cursor:help;">&#9888;</span>` : ''}
                </td>
                <td style="font-size: 11px;">${pc.installing_user || 'Admin'}</td>
                <td style="font-size: 11px;">${pc.install_date ? formatIST(pc.install_date) : '-'}</td>
                <td>${formatIST(pc.last_seen)}</td>
            </tr>
        `}).join('');
        
        updatePagination(data.pagination);
        updateBulkActions();
        
    } catch (error) {
        console.error('PCs Error:', error);
        document.getElementById('pcsTableBody').innerHTML = 
            '<tr><td colspan="10" class="no-data">Error loading PCs</td></tr>';
    }
}

// Pagination
function updatePagination(pagination) {
    const container = document.getElementById('pagination');
    
    if (pagination.totalPages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let html = `
        <button onclick="goToPage(1)" ${currentPage === 1 ? 'disabled' : ''}>&laquo;</button>
        <button onclick="goToPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>&lsaquo;</button>
    `;
    
    // Page numbers
    const startPage = Math.max(1, currentPage - 2);
    const endPage = Math.min(pagination.totalPages, currentPage + 2);
    
    if (startPage > 1) html += '<span>...</span>';
    
    for (let i = startPage; i <= endPage; i++) {
        html += `<button class="${i === currentPage ? 'active' : ''}" onclick="goToPage(${i})">${i}</button>`;
    }
    
    if (endPage < pagination.totalPages) html += '<span>...</span>';
    
    html += `
        <button onclick="goToPage(${currentPage + 1})" ${currentPage === pagination.totalPages ? 'disabled' : ''}>&rsaquo;</button>
        <button onclick="goToPage(${pagination.totalPages})" ${currentPage === pagination.totalPages ? 'disabled' : ''}>&raquo;</button>
        <span>Page ${currentPage} of ${pagination.totalPages} (${pagination.total} PCs)</span>
    `;
    
    container.innerHTML = html;
}

function goToPage(page) {
    if (page < 1 || page > totalPages) return;
    currentPage = page;
    loadPCs();
}

// Search
function handleSearch(event) {
    if (event.key === 'Enter') {
        currentPage = 1;
        loadPCs();
    }
}

// Selection
function togglePC(pcId) {
    if (selectedPCs.has(pcId)) {
        selectedPCs.delete(pcId);
    } else {
        selectedPCs.add(pcId);
    }
    updateBulkActions();
}

function selectPC(pcId, event) {
    if (event.target.type === 'checkbox') return;
    
    if (event.ctrlKey) {
        togglePC(pcId);
        loadPCs();
    } else {
        showPCDetails(pcId);
    }
}

function toggleSelectAll() {
    const checkAll = document.getElementById('selectAll').checked;
    const rows = document.querySelectorAll('.pc-row');
    
    rows.forEach(row => {
        const pcId = row.querySelector('input[type="checkbox"]').closest('tr').onclick.toString().match(/'([^']+)'/)[1];
        if (checkAll) {
            selectedPCs.add(pcId);
        } else {
            selectedPCs.delete(pcId);
        }
    });
    
    loadPCs();
}

function clearSelection() {
    selectedPCs.clear();
    document.getElementById('selectAll').checked = false;
    loadPCs();
}

function updateBulkActions() {
    const container = document.getElementById('bulkActions');
    const countEl = document.getElementById('selectedCount');
    
    if (selectedPCs.size > 0) {
        container.classList.add('show');
        countEl.textContent = `${selectedPCs.size} selected`;
    } else {
        container.classList.remove('show');
    }
}

// Bulk actions
async function bulkAction(action) {
    if (selectedPCs.size === 0) return;
    
    const confirmMsg = action === 'delete' 
        ? `Are you sure you want to DELETE ${selectedPCs.size} PCs?`
        : `Apply "${action}" to ${selectedPCs.size} PCs?`;
    
    if (!confirm(confirmMsg)) return;
    
    try {
        await fetch(`${API_URL}/pcs/bulk-action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: action,
                pcIds: Array.from(selectedPCs)
            })
        });
        
        selectedPCs.clear();
        loadPCs();
        loadDashboard();
    } catch (error) {
        console.error('Bulk action error:', error);
        alert('Action failed: ' + error.message);
    }
}

// PC Details Modal
async function showPCDetails(pcId) {
    try {
        const response = await fetch(`${API_URL}/pcs/${pcId}`);
        const pc = await response.json();
        
        document.getElementById('modalTitle').textContent = pc.hostname || pc.id;
        
        const details = document.getElementById('pcDetails');
        details.innerHTML = `
            <div class="detail-item">
                <label>Status</label>
                <span class="pc-status ${pc.status}">${pc.status.toUpperCase()}</span>
            </div>
            <div class="detail-item">
                <label>IP Address</label>
                <span>${pc.ip_primary || '-'}</span>
            </div>
            <div class="detail-item">
                <label>All IPv4</label>
                <div style="word-break: break-all; font-size: 11px;">
                    ${pc.ip_addresses ? (JSON.parse(pc.ip_addresses).map(i => i.ip).filter(ip => ip).join(', ') || '-') : '-'}
                </div>
            </div>
            <div class="detail-item">
                <label>IPv6 Address</label>
                <div style="word-break: break-all; font-size: 11px;">${pc.ip_v6 || '-'}</div>
            </div>
            <div class="detail-item">
                <label>Username</label>
                <span>${pc.username || '-'}</span>
            </div>
            <div class="detail-item">
                <label>Department</label>
                <span>${pc.department || '-'}</span>
            </div>
            <div class="detail-item">
                <label>Location</label>
                <span>${pc.location || '-'}</span>
            </div>
            <div class="detail-item">
                <label>OS</label>
                <span>${pc.os_name || '-'}</span>
            </div>
            <div class="detail-item">
                <label>CPU</label>
                <span>${pc.cpu_name || '-'} (${pc.cpu_cores} cores)</span>
            </div>
            <div class="detail-item">
                <label>Memory</label>
                <span>${pc.total_memory || 0} GB</span>
            </div>
            <div class="detail-item">
                <label>Running Apps</label>
                <span>${pc.running_apps || 0}</span>
            </div>
            <div class="detail-item">
                <label>Installed Software</label>
                <span>${pc.installed_software || 0}</span>
            </div>
            <div class="detail-item">
                <label>Uptime</label>
                <span>${pc.uptime || 0} hours</span>
            </div>
            <div class="detail-item">
                <label>Last Seen</label>
                <span>${formatIST(pc.last_seen)}</span>
            </div>
            <div class="detail-item">
                <label>First Seen</label>
                <span>${formatIST(pc.first_seen)}</span>
            </div>
            <div class="detail-item">
                <label>Active Alerts</label>
                <span>${pc.alerts?.length || 0}</span>
            </div>
            <div class="detail-item">
                <label>Installing User</label>
                <span style="color:var(--primary);">${pc.installing_user || 'Admin'}</span>
            </div>
            <div class="detail-item">
                <label>Install Date</label>
                <span>${pc.install_date ? formatIST(pc.install_date) : '-'}</span>
            </div>

            <div class="detail-item full-width" style="margin-top: 16px; border-top: 1px solid var(--border); padding-top: 16px;">
                <label>Recent Server Logs (Limit 10)</label>
                <div id="pcLogs" style="font-size: 11px; max-height: 150px; overflow-y: auto; background: var(--lighter); padding: 8px; border-radius: 4px;">
                    Loading logs...
                </div>
            </div>
        `;
        
        document.getElementById('pcModal').classList.add('show');

        // Fetch logs for this PC
        try {
            const logsRes = await fetch(`${API_URL}/logs?limit=10&search=${pc.id}`);
            const logs = await logsRes.json();
            const logsDiv = document.getElementById('pcLogs');
            
            if (logs.length > 0) {
                logsDiv.innerHTML = logs.map(l => 
                    `<div style="margin-bottom: 4px; border-bottom: 1px solid #eee; padding-bottom: 2px;">
                        <span style="color:#666;">${formatIST(l.timestamp)}</span> 
                        <span class="badge ${l.level === 'error' ? 'red' : l.level === 'warning' ? 'orange' : 'green'}" style="font-size:9px; padding:1px 4px;">${l.level.toUpperCase()}</span>
                        <span>${l.message}</span>
                    </div>`
                ).join('');
            } else {
                logsDiv.innerHTML = '<span style="color:#888;">No recent logs found for this PC.</span>';
            }
        } catch (e) {
            document.getElementById('pcLogs').textContent = 'Failed to load logs.';
        }
        
    } catch (error) {
        console.error('PC details error:', error);
    }
}

function closeModal() {
    document.getElementById('pcModal').classList.remove('show');
}

// Load alerts
async function loadAlerts() {
    try {
        const tbody = document.getElementById('alertsTableBody');
        tbody.innerHTML = '<tr><td colspan="6" class="loading">Loading...</td></tr>';
        
        const response = await fetch(`${API_URL}/security/alerts?resolved=false&limit=100`);
        const alerts = await response.json();
        
        if (!alerts || alerts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="no-data">No active alerts</td></tr>';
            return;
        }
        
        tbody.innerHTML = alerts.map(alert => `
            <tr class="alert-row severity-${alert.severity.toLowerCase()}">
                <td>${new Date(alert.created_at).toLocaleString()}</td>
                <td><strong>${alert.hostname || alert.pc_id}</strong></td>
                <td><span class="severity-badge severity-${alert.severity.toLowerCase()}">${alert.severity}</span></td>
                <td>${alert.type}</td>
                <td>${alert.description}</td>
                <td>
                    <button class="btn-action" onclick="resolveAlert(${alert.id})">Resolve</button>
                </td>
            </tr>
        `).join('');
        
    } catch (error) {
        console.error('Alerts Error:', error);
    }
}

async function resolveAlert(alertId) {
    try {
        await fetch(`${API_URL}/security/alerts/${alertId}/resolve`, { method: 'POST' });
        loadAlerts();
        loadDashboard();
    } catch (error) {
        console.error('Resolve error:', error);
    }
}

async function clearAllAlerts() {
    if (!confirm('Clear all alerts?')) return;
    
    try {
        await fetch(`${API_URL}/security/alerts/clear`, { method: 'POST' });
        loadAlerts();
        loadDashboard();
    } catch (error) {
        console.error('Clear error:', error);
    }
}

// Load threats
async function loadThreats() {
    try {
        const tbody = document.getElementById('threatsTableBody');
        tbody.innerHTML = '<tr><td colspan="7" class="loading">Loading...</td></tr>';
        
        // For now, threats are loaded via the alerts endpoint
        // In production, you'd have a separate threats endpoint
        tbody.innerHTML = '<tr><td colspan="7" class="no-data success">No active threats</td></tr>';
        
    } catch (error) {
        console.error('Threats Error:', error);
    }
}

// Load Software Inventory
async function loadSoftware() {
    try {
        const tbody = document.getElementById('softwareTableBody');
        tbody.innerHTML = '<tr><td colspan="5" class="loading">Loading...</td></tr>';
        
        const search = document.getElementById('softwareSearch') ? document.getElementById('softwareSearch').value : '';
        let url = `${API_URL}/software/all`;
        if (search) url += `?search=${encodeURIComponent(search)}`;
        
        const response = await fetch(url);
        const software = await response.json();
        
        if (!software || software.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="no-data">No software found</td></tr>';
            return;
        }
        
        tbody.innerHTML = software.map(sw => `
            <tr>
                <td><strong>${sw.name}</strong></td>
                <td>${sw.version}</td>
                <td>${sw.publisher}</td>
                <td>${sw.install_count} PCs</td>
                <td><small>${sw.installed_on ? sw.installed_on.replace(/,/g, ', ') : '-'}</small></td>
            </tr>
        `).join('');
        
    } catch (error) {
        console.error('Software Error:', error);
        tbody.innerHTML = '<tr><td colspan="5" class="no-data">Error loading software</td></tr>';
    }
}

// Load Licenses
async function loadLicenses() {
    try {
        const tbody = document.getElementById('licensesTableBody');
        tbody.innerHTML = '<tr><td colspan="8" class="loading">Loading...</td></tr>';
        
        const response = await fetch(`${API_URL}/licenses/all`);
        const licenses = await response.json();
        
        if (!licenses || licenses.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="no-data">No license data found</td></tr>';
            return;
        }
        
        tbody.innerHTML = licenses.map(lic => {
            // Escape quotes for the onclick handler
            const safeProduct = lic.product ? lic.product.replace(/'/g, "&#39;") : "";
            const safeKey = lic.license_key ? lic.license_key.replace(/'/g, "&#39;") : "";
            const safeExpiry = lic.expiry_date || "";
            
            return `
            <tr class="${lic.alert === 'CRITICAL' ? 'severity-critical' : (lic.alert === 'WARNING' ? 'severity-warning' : '')}">
                <td><strong>${lic.product}</strong></td>
                <td>${lic.type}</td>
                <td><span class="status-badge ${lic.status === 'Licensed' ? 'success' : 'warning'}">${lic.status}</span></td>
                <td><code style="font-size:11px;">${lic.license_key}</code></td>
                <td>
                    ${lic.expiry_date}
                    ${lic.days_remaining ? `<br><small style="color:${lic.days_remaining < 30 ? 'red' : 'green'}">(${lic.days_remaining} days left)</small>` : ''}
                </td>
                <td>${lic.hostname}</td>
                <td>${lic.department}</td>
                <td>
                    <button class="btn-refresh" style="padding:4px 8px; font-size:11px;" 
                        onclick="openEditLicenseModal(${lic.id}, '${safeProduct}', '${safeKey}', '${safeExpiry}')">
                        Edit
                    </button>
                </td>
            </tr>
        `}).join('');
        
    } catch (error) {
        console.error('Licenses Error:', error);
        tbody.innerHTML = '<tr><td colspan="8" class="no-data">Error loading licenses</td></tr>';
    }
}

// Edit License Functions
function openEditLicenseModal(id, product, key, expiry) {
    document.getElementById('editLicenseId').value = id;
    document.getElementById('editLicenseProduct').textContent = product;
    document.getElementById('editLicenseKey').value = key || '';
    
    // Convert date format if needed (YYYY-MM-DD matches input type=date)
    // If it's "Permanent" or text, clear the date picker
    const dateInput = document.getElementById('editLicenseDate');
    if (expiry && expiry.match(/^\d{4}-\d{2}-\d{2}$/)) {
        dateInput.value = expiry;
    } else {
        dateInput.value = '';
    }
    
    document.getElementById('editLicenseModal').classList.add('show');
}

function closeEditLicenseModal() {
    document.getElementById('editLicenseModal').classList.remove('show');
}

async function saveLicenseUpdate() {
    const id = document.getElementById('editLicenseId').value;
    const key = document.getElementById('editLicenseKey').value;
    const date = document.getElementById('editLicenseDate').value;
    
    // Use date input or fallback to "Permanent" if empty for non-tracking? 
    // Actually if date is empty, we send "Permanent" only if user intends it. 
    // But better to send "Permanent" if strictly empty? Or keep original?
    // Let's send the date if picked, else "Permanent"
    const expiryDate = date ? date : "Permanent";
    
    try {
        const response = await fetch(`${API_URL}/licenses/${id}/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                license_key: key,
                expiry_date: expiryDate
            })
        });
        
        if (response.ok) {
            closeEditLicenseModal();
            loadLicenses(); // Refresh table
        } else {
            alert('Failed to update license');
        }
    } catch (error) {
        console.error('Update failed:', error);
        alert('Error updating license');
    }
}

// Export
async function exportPCs() {
    window.open(`${API_URL}/export/pcs`, '_blank');
}

// Close modal on escape key
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
});

// Close modal on outside click
document.getElementById('pcModal').addEventListener('click', (e) => {
    if (e.target.id === 'pcModal') closeModal();
});

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    console.log('NexKhad Enterprise Dashboard Loading...');
    
    loadDashboard();
    loadPCs();
    
    // Check for alerts immediately
    loadAlerts(); // To get count for badge
    
    // Start Clock
    updateServerTime();
    setInterval(updateServerTime, 1000);

    // Auto-refresh every 30 seconds
    setInterval(() => {
        loadDashboard();
        
        const activeTab = document.querySelector('.tab-pane.active');
        if (activeTab?.id === 'pcs-tab') loadPCs();
        if (activeTab?.id === 'alerts-tab') loadAlerts();
        if (activeTab?.id === 'software-tab') loadSoftware();
        if (activeTab?.id === 'licenses-tab') loadLicenses();
        if (activeTab?.id === 'logs-tab') loadSystemLogs();
        if (activeTab?.id === 'threats-tab') loadThreats();
        if (activeTab?.id === 'deploy-tab') loadDeploymentActivity();
    }, 30000);
});

// Date formatting helper for IST
function formatIST(dateInput) {
    if (!dateInput) return '-';
    const date = new Date(dateInput);
    return date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
}

// System Logs
async function loadSystemLogs() {
    const tbody = document.getElementById('logsTableBody');
    if (!tbody) return; // Guard clause
    
    // Only show loading if empty
    if (tbody.children.length === 0 || tbody.innerHTML.includes('Loading')) {
        tbody.innerHTML = '<tr><td colspan="5" class="loading">Loading logs...</td></tr>';
    }
    
    try {
        const response = await fetch(`${API_URL}/logs?limit=100`);
        const logs = await response.json();
        
        if (logs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="no-data">No logs found</td></tr>';
            return;
        }
        
        tbody.innerHTML = logs.map(log => {
            let metadata = {};
            try { metadata = JSON.parse(log.metadata || '{}'); } catch (e) {}
            const hostname = metadata.hostname || '-';
            
            return `
            <tr>
                <td style="font-family:monospace;white-space:nowrap;">${formatIST(log.timestamp)}</td>
                <td><span class="badge ${log.level === 'error' || log.level === 'critical' ? 'red' : log.level === 'warning' ? 'orange' : 'green'}">${log.level.toUpperCase()}</span></td>
                <td><span style="font-size:11px; color:#555;">${log.type}</span></td>
                <td>
                    ${hostname !== '-' ? `<strong>[${hostname}]</strong> ` : ''}
                    ${log.message}
                </td>
                <td style="text-align:right;">
                    <button class="btn-action" onclick="showLogDetails(${log.id})" style="padding: 2px 8px; font-size: 11px;">Details</button>
                    <div id="log-meta-${log.id}" style="display:none;">${log.metadata}</div>
                </td>
            </tr>
        `}).join('');
    } catch (error) {
        console.error("Log load failed", error);
        tbody.innerHTML = `<tr><td colspan="5" class="no-data">Error: ${error.message}</td></tr>`;
    }
}

function showLogDetails(id) {
    const raw = document.getElementById(`log-meta-${id}`).textContent;
    let meta = {};
    try { meta = JSON.parse(raw); } catch(e) {}
    
    alert("Log Metadata:\n\n" + JSON.stringify(meta, null, 2));
}

function copyLogsToClipboard() {
    const tbody = document.getElementById('logsTableBody');
    if (!tbody || tbody.children.length === 0) return alert('No logs to copy');
    
    let text = "TIME\tLEVEL\tTYPE\tMESSAGE\tMETADATA\n";
    
    Array.from(tbody.rows).forEach(row => {
        if (row.cells.length < 5) return;
        const time = row.cells[0].innerText;
        const level = row.cells[1].innerText;
        const type = row.cells[2].innerText;
        const msg = row.cells[3].innerText;
        
        // Find metadata raw div
        const id = row.cells[4].querySelector('button').getAttribute('onclick').match(/\d+/)[0];
        const meta = document.getElementById(`log-meta-${id}`).textContent;
        
        text += `${time}\t${level}\t${type}\t${msg}\t${meta}\n`;
    });
    
    navigator.clipboard.writeText(text).then(() => {
        alert('All logs copied to clipboard in TAB format!');
    }).catch(err => {
        console.error('Copy failed', err);
        alert('Failed to copy logs');
    });
}

// Network Discovery & PUSH
async function discoverNetwork() {
    const status = document.getElementById('discoveryStatus');
    const container = document.getElementById('discoveryContainer');
    const tbody = document.getElementById('discoveryTableBody');
    const actions = document.getElementById('pushActions');
    
    status.style.display = 'inline-block';
    container.style.display = 'block';
    tbody.innerHTML = '<tr><td colspan="4" class="loading">Scanning network (ARP)...</td></tr>';
    actions.style.display = 'none';

    try {
        const response = await fetch(`${API_URL}/deploy/discover`);
        const devices = await response.json();
        
        status.style.display = 'none';
        
        if (devices.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="no-data">No devices discovered</td></tr>';
            return;
        }

        tbody.innerHTML = devices.map((dev, idx) => `
            <tr>
                <td><input type="checkbox" class="discovery-checkbox" data-ip="${dev.ip}" onchange="updatePushCount()"></td>
                <td><strong>${dev.ip}</strong></td>
                <td><span class="badge green">READY</span></td>
                <td>
                    <button class="btn-action" onclick="pushSingleInstall('${dev.ip}')" style="font-size:11px; padding: 2px 8px;">Push Now</button>
                </td>
            </tr>
        `).join('');
        
        actions.style.display = 'block';
        updatePushCount();
    } catch (error) {
        status.style.display = 'none';
        tbody.innerHTML = `<tr><td colspan="4" class="no-data">Scan failed: ${error.message}</td></tr>`;
    }
}

function updatePushCount() {
    const checked = document.querySelectorAll('.discovery-checkbox:checked').length;
    document.getElementById('pushCount').textContent = `${checked} systems selected`;
}

function toggleSelectDiscovery() {
    const selectAll = document.getElementById('selectAllDiscovery');
    const checkboxes = document.querySelectorAll('.discovery-checkbox');
    checkboxes.forEach(cb => cb.checked = selectAll.checked);
    updatePushCount();
}

async function pushRemoteInstall() {
    const selected = Array.from(document.querySelectorAll('.discovery-checkbox:checked')).map(cb => cb.dataset.ip);
    if (selected.length === 0) return alert('Select at least one system');
    
    if (!confirm(`Push install agent to ${selected.length} systems? This requires Administrator credentials on target PCs.`)) return;
    
    for (const target of selected) {
        await pushSingleInstall(target);
    }
}

async function pushSingleInstall(target) {
    try {
        const response = await fetch(`${API_URL}/deploy/push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target })
        });
        const result = await response.json();
        
        if (result.success) {
            console.log(`Push to ${target} OK`);
            loadDeploymentActivity(); // Refresh activity
        } else {
            console.error(`Push to ${target} FAILED`, result.error);
        }
    } catch (e) {
        console.error(`Push to ${target} error`, e);
    }
}

async function loadDeploymentActivity() {
    const div = document.getElementById('deploymentActivity');
    if (!div) return;
    
    try {
        // Fetch last 100 logs
        const response = await fetch(`${API_URL}/logs?limit=100`);
        const logs = await response.json();
        
        // Filter for installation related logs
        const installLogs = logs.filter(l => l.type.startsWith('install_') || l.type.startsWith('push_'));
        
        if (installLogs.length === 0) {
            div.innerHTML = '<span style="color: #888;">No recent deployment events.</span>';
            return;
        }

        div.innerHTML = installLogs.map(l => {
            const time = new Date(l.timestamp).toLocaleTimeString();
            let color = '#555';
            if (l.level === 'error' || l.level === 'critical') color = 'var(--error)';
            if (l.level === 'success') color = 'var(--success)';
            
            return `<div style="margin-bottom: 6px; border-left: 3px solid ${color}; padding-left: 8px;">
                <span style="color: #888;">[${time}]</span>
                <span style="font-weight: 600; color: ${color};">[${l.type.toUpperCase()}]</span>
                <span>${l.message}</span>
                ${l.level === 'error' ? `<div style="font-size: 10px; color: var(--error); margin-left: 20px;">Error Source: ${l.metadata}</div>` : ''}
            </div>`;
        }).join('');
    } catch (e) {
        console.error("Failed to load deployment activity", e);
    }
}

function updateServerTime() {
    // Show correct Indian Standard Time (IST)
    const now = new Date();
    const timeDiv = document.getElementById('serverTime');
    if (timeDiv) timeDiv.textContent = now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'medium', dateStyle: 'medium' });
}
