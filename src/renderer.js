/* ════════════════════════════════════════════════════════════
   USB Dead Drop Analyzer — Renderer Process
   All DOM interactions, IPC calls, and UI state management.
════════════════════════════════════════════════════════════ */

'use strict';

// ─────────────────────────────────────────────────────────────
// STATE
// ─────────────────────────────────────────────────────────────
const State = {
  isMonitoring:   false,
  isScanning:     false,
  scanResult:     null,    // last full scan result
  selectedDrive:  null,
  allFiles:       [],
  flaggedFiles:   [],
  metaCache:      {},
  currentView:    'dashboard'
};

// ─────────────────────────────────────────────────────────────
// DOM HELPERS
// ─────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

// ─────────────────────────────────────────────────────────────
// NAVIGATION
// ─────────────────────────────────────────────────────────────
function switchView(viewName) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  $(`view-${viewName}`)?.classList.add('active');
  $(`nav-${viewName}`)?.classList.add('active');
  State.currentView = viewName;
}

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    const view = item.dataset.view;
    if (view) switchView(view);
  });
});

// ─────────────────────────────────────────────────────────────
// WINDOW CONTROLS
// ─────────────────────────────────────────────────────────────
$('btn-close').addEventListener('click',    () => window.electronAPI.closeWindow());
$('btn-minimize').addEventListener('click', () => window.electronAPI.minimizeWindow());
$('btn-maximize').addEventListener('click', () => window.electronAPI.maximizeWindow());

// ─────────────────────────────────────────────────────────────
// TOAST NOTIFICATIONS
// ─────────────────────────────────────────────────────────────
const TOAST_ICONS = { success: '✅', danger: '🚨', info: 'ℹ️', warning: '⚠️' };

function showToast(type, title, message, duration = 4000) {
  const container = $('toast-container');
  const toast = el('div', `toast ${type}`);
  toast.innerHTML = `
    <div class="toast-icon">${TOAST_ICONS[type] || 'ℹ️'}</div>
    <div class="toast-body">
      <div class="toast-title">${title}</div>
      ${message ? `<div class="toast-msg">${message}</div>` : ''}
    </div>
  `;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateX(40px)'; toast.style.transition = '0.3s'; setTimeout(() => toast.remove(), 300); }, duration);
}

// ─────────────────────────────────────────────────────────────
// ACTIVITY LOG
// ─────────────────────────────────────────────────────────────
function addLog(message, type = 'info') {
  const terminal = $('log-terminal');
  const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
  const line = el('div', `log-line ${type}`);
  line.innerHTML = `<span class="ts">[${ts}]</span>${message}`;
  terminal.appendChild(line);
  terminal.scrollTop = terminal.scrollHeight;
}

$('btn-clear-log').addEventListener('click', () => {
  $('log-terminal').innerHTML = '';
  addLog('Log cleared.', 'info');
});

// ─────────────────────────────────────────────────────────────
// USB MONITORING
// ─────────────────────────────────────────────────────────────
async function startMonitoring() {
  if (State.isMonitoring) return;
  State.isMonitoring = true;
  updateMonitorUI();
  await window.electronAPI.startUSBMonitoring();
  addLog('USB monitoring started.', 'ok');
  showToast('info', 'Monitoring Active', 'Watching for USB insertions in real-time.');
}

function stopMonitoring() {
  if (!State.isMonitoring) return;
  State.isMonitoring = false;
  window.electronAPI.stopUSBMonitoring();
  updateMonitorUI();
  addLog('USB monitoring stopped.', 'warn');
}

function updateMonitorUI() {
  const btn = $('btn-start-monitor');
  const badge = $('monitor-badge');
  const badgeText = $('monitor-badge-text');
  const dot = $('monitor-dot');
  const monText = $('monitor-text');

  if (State.isMonitoring) {
    btn.textContent = '⏹ Stop Monitor';
    btn.className = 'btn btn-danger';
    badge.classList.add('active');
    badgeText.textContent = 'Monitoring';
    dot.classList.add('monitoring');
    monText.textContent = 'Active';
  } else {
    btn.textContent = '▶ Start Monitor';
    btn.className = 'btn btn-primary';
    badge.classList.remove('active');
    badgeText.textContent = 'Monitoring Off';
    dot.classList.remove('monitoring');
    dot.classList.remove('connected');
    monText.textContent = 'Idle';
  }
}

$('btn-start-monitor').addEventListener('click', () => {
  if (State.isMonitoring) stopMonitoring();
  else startMonitoring();
});

// USB inserted / removed events
window.electronAPI.onUSBInserted(drive => {
  const mp = drive.mountpoints?.[0]?.path || 'Unknown';
  addLog(`USB inserted: ${mp}`, 'ok');
  showToast('warning', '⚡ USB Inserted', `Drive at ${mp} connected — consider running a scan.`, 6000);

  // Show alert panel
  const panel = $('alert-panel');
  const list  = $('alert-list');
  panel.style.display = 'block';
  const alertEl = el('div', 'flag-item medium', `
    <span class="flag-icon">⚡</span>
    <div class="flag-body">
      <div class="flag-title">USB Device Inserted</div>
      <div class="flag-file">${mp}</div>
      <div class="flag-reason">${drive.description || 'Unknown device'} — click Scan to analyze.</div>
    </div>
  `);
  list.prepend(alertEl);

  // Auto-populate drive selector
  refreshDrives();
  $('monitor-dot').classList.add('connected');
});

window.electronAPI.onUSBRemoved(drive => {
  const mp = drive.mountpoints?.[0]?.path || 'Unknown';
  addLog(`USB removed: ${mp}`, 'warn');
  showToast('info', 'USB Removed', `Drive at ${mp} was disconnected.`);
  $('monitor-dot').classList.remove('connected');
  refreshDrives();
});

// ─────────────────────────────────────────────────────────────
// DRIVE DETECTION
// ─────────────────────────────────────────────────────────────
async function refreshDrives() {
  addLog('Detecting USB drives...', 'info');
  const drives = await window.electronAPI.detectUSB();
  const select  = $('drive-select');
  const listDiv = $('drives-list');

  select.innerHTML = '';
  listDiv.innerHTML = '';

  if (!drives || drives.length === 0) {
    select.innerHTML = '<option value="">— No USB drives detected —</option>';
    listDiv.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">💾</div>
        <div class="empty-title">No USB Drives Found</div>
        <div class="empty-sub">Insert a USB drive and click Refresh, or use Browse to select any folder.</div>
      </div>`;
    $('btn-full-scan').disabled = true;
    addLog('No USB drives found.', 'warn');
    return;
  }

  addLog(`Found ${drives.length} USB drive(s).`, 'ok');

  drives.forEach((drive, i) => {
    const mp   = drive.mountpoints?.[0]?.path || drive.device || '';
    const name = drive.description || drive.device || 'USB Drive';
    const size = drive.size ? formatBytes(drive.size) : 'Unknown size';

    // Populate dropdown
    const opt = document.createElement('option');
    opt.value = mp;
    opt.textContent = `${mp}  —  ${name}  (${size})`;
    if (i === 0) opt.selected = true;
    select.appendChild(opt);

    // Populate drives tab
    const driveCard = el('div', 'card', `
      <div style="display:flex;align-items:center;gap:14px;">
        <div style="font-size:36px;">💾</div>
        <div style="flex:1;">
          <div style="font-size:15px;font-weight:700;color:var(--text-primary);">${name}</div>
          <div class="text-mono text-cyan" style="font-size:12px;margin:3px 0;">${mp}</div>
          <div class="text-sm text-muted">${size}</div>
        </div>
        <button class="btn btn-primary btn-sm" data-path="${mp}">🔍 Analyze</button>
      </div>
    `);
    driveCard.querySelector('button').addEventListener('click', () => {
      $('drive-select').value = mp;
      onDriveSelected(mp);
      switchView('dashboard');
      triggerFullScan();
    });
    listDiv.appendChild(driveCard);
  });

  updateDriveInfo(drives[0]);
  State.selectedDrive = drives[0]?.mountpoints?.[0]?.path || '';
  $('btn-full-scan').disabled = false;
}

function onDriveSelected(path) {
  State.selectedDrive = path;
  $('btn-full-scan').disabled = !path;
  const info = $('drive-info');
  if (path) {
    info.style.display = 'block';
    $('info-path').textContent = path;
    $('info-size').textContent = '';
  } else {
    info.style.display = 'none';
  }
}

function updateDriveInfo(drive) {
  if (!drive) return;
  const path = drive.mountpoints?.[0]?.path || '';
  const size = drive.size ? formatBytes(drive.size) : '';
  $('drive-info').style.display = 'block';
  $('info-path').textContent = path;
  $('info-size').textContent = size;
  State.selectedDrive = path;
}

$('drive-select').addEventListener('change', e => onDriveSelected(e.target.value));
$('btn-refresh-drives').addEventListener('click', refreshDrives);
$('btn-refresh-drives2').addEventListener('click', refreshDrives);

$('btn-browse').addEventListener('click', async () => {
  const folder = await window.electronAPI.browseFolder();
  if (!folder) return;
  const opt = document.createElement('option');
  opt.value = folder;
  opt.textContent = `📂  ${folder}`;
  opt.selected = true;
  $('drive-select').appendChild(opt);
  onDriveSelected(folder);
  addLog(`Folder selected: ${folder}`, 'info');
});

// ─────────────────────────────────────────────────────────────
// FULL SCAN
// ─────────────────────────────────────────────────────────────
async function triggerFullScan() {
  const drivePath = $('drive-select').value;
  if (!drivePath) { showToast('warning', 'No Drive Selected', 'Please select a USB drive or browse to a folder.'); return; }
  if (State.isScanning) return;

  State.isScanning = true;
  setUIScanning(true);
  addLog(`Starting full scan: ${drivePath}`, 'info');
  showToast('info', 'Scan Started', `Analyzing ${drivePath}`);

  // Listen for progress
  let fileCount = 0;
  window.electronAPI.onScanProgress(data => {
    fileCount = data.scanned || fileCount;
    $('scan-count-text').textContent = `${fileCount} files scanned...`;
    const pct = Math.min(95, (fileCount / Math.max(fileCount + 20, 100)) * 100);
    $('progress-bar').style.width = pct + '%';
  });

  window.electronAPI.onScanStatus(data => {
    $('scan-stage-text').textContent = data.message || data.stage;
    addLog(data.message || data.stage, 'info');
  });

  try {
    const result = await window.electronAPI.fullScan(drivePath);
    if (result.error) throw new Error(result.error);

    State.scanResult = result;
    State.allFiles   = result.files || [];

    $('progress-bar').style.width = '100%';
    addLog(`Scan complete. ${result.totalFiles} files in ${result.scanDuration || 0}ms.`, 'ok');

    applyResults(result);
    showToast('success', 'Scan Complete', `${result.totalFiles} files analyzed. Risk: ${result.risk?.level}`);
  } catch (err) {
    addLog(`Scan error: ${err.message}`, 'err');
    showToast('danger', 'Scan Failed', err.message);
  } finally {
    State.isScanning = false;
    setUIScanning(false);
    window.electronAPI.removeAllListeners('scan-progress');
    window.electronAPI.removeAllListeners('scan-status');
  }
}

$('btn-full-scan').addEventListener('click', triggerFullScan);

function setUIScanning(scanning) {
  const progressSection = $('scan-progress-section');
  const btnScan  = $('btn-full-scan');
  const btnStop  = $('btn-stop-scan');
  const btnEx    = $('btn-export');

  if (scanning) {
    progressSection.classList.add('visible');
    progressSection.classList.add('scanning-animation');
    btnScan.disabled = true;
    btnStop.style.display = 'inline-flex';
    btnEx.disabled = true;
    $('progress-bar').style.width = '5%';
    $('scan-stage-text').textContent = 'Starting scan...';
    $('scan-count-text').textContent = '0 files scanned...';
  } else {
    progressSection.classList.remove('scanning-animation');
    btnScan.disabled = false;
    btnStop.style.display = 'none';
    btnEx.disabled = !State.scanResult;
  }
}

// ─────────────────────────────────────────────────────────────
// APPLY RESULTS
// ─────────────────────────────────────────────────────────────
function applyResults(result) {
  const { files, heuristic, risk, totalFiles, scanDuration } = result;

  // ── Stats ──────────────────────────────────────────────────
  $('stat-total-files').textContent = totalFiles || 0;
  $('stat-flagged').textContent     = heuristic?.flagged?.length || 0;
  $('stat-exe').textContent         = files.filter(f => f.isExecutable).length;
  $('stat-hidden').textContent      = files.filter(f => f.isHidden).length;
  $('stat-duration').textContent    = `${result.scanDuration || 0}ms`;

  // ── Risk Meter ──────────────────────────────────────────────
  updateRiskMeter(risk?.score || 0, risk?.level || 'SAFE');

  // ── Enable Export ───────────────────────────────────────────
  $('btn-export').disabled  = false;
  $('btn-export2').disabled = false;

  // ── File Table ──────────────────────────────────────────────
  State.allFiles   = files;
  State.flaggedFiles = heuristic?.flagged || [];
  buildFileTable(files, heuristic?.flagged || []);
  updateFileBadge(files.length);
  updateFlagBadge(heuristic?.flagged?.length || 0);

  // ── Heuristic View ──────────────────────────────────────────
  buildHeuristicView(heuristic);

  // ── Metadata file list ──────────────────────────────────────
  buildMetaFileList(files);

  // ── Report ──────────────────────────────────────────────────
  buildReport(result);
}

// ─────────────────────────────────────────────────────────────
// RISK METER
// ─────────────────────────────────────────────────────────────
function updateRiskMeter(score, level) {
  const circumference = 2 * Math.PI * 80; // r=80
  const fill   = circumference - (score / 100) * circumference;
  const ring   = $('risk-ring-fill');
  const scoreEl = $('risk-score-display');
  const levelEl = $('risk-level-display');

  // Reset for animation replay
  ring.style.transition = 'none';
  ring.style.strokeDashoffset = circumference;
  void ring.offsetWidth; // force reflow

  ring.style.transition = 'stroke-dashoffset 1.5s cubic-bezier(0.175, 0.885, 0.32, 1.275), stroke 0.5s';
  ring.style.strokeDashoffset = fill;

  const color = score >= 70 ? '#ff3366' : score >= 35 ? '#ffaa00' : '#00ff88';
  ring.style.stroke = color;
  levelEl.style.color = color;
  
  animateValue(scoreEl, 0, score, 1200);
  levelEl.textContent = level;
}

function animateValue(obj, start, end, duration) {
  let startTimestamp = null;
  const step = (timestamp) => {
    if (!startTimestamp) startTimestamp = timestamp;
    const progress = Math.min((timestamp - startTimestamp) / duration, 1);
    // ease out quad
    const easeOut = progress * (2 - progress);
    obj.innerHTML = Math.floor(easeOut * (end - start) + start);
    if (progress < 1) window.requestAnimationFrame(step);
    else obj.innerHTML = end;
  };
  window.requestAnimationFrame(step);
}

// ─────────────────────────────────────────────────────────────
// FILE TABLE
// ─────────────────────────────────────────────────────────────
function buildFileTable(files, flagged) {
  const tbody = $('file-table-body');
  tbody.innerHTML = '';

  if (!files || files.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">📁</div><div class="empty-title">No files found</div></div></td></tr>';
    return;
  }

  const flaggedPaths = new Set(flagged.map(f => f.file.path));

  files.forEach(file => {
    const isFlagged = flaggedPaths.has(file.path);
    const flagInfo  = flagged.find(f => f.file.path === file.path);
    const tr = document.createElement('tr');
    if (isFlagged) tr.classList.add('flagged');

    const typTag = getFileTypeTag(file);
    const size   = formatBytes(file.size);
    const date   = file.modifiedAt ? new Date(file.modifiedAt).toLocaleDateString() : '—';
    const flags  = flagInfo ? flagInfo.flags.map(fl => `<span class="badge ${fl.severity}">${fl.severity}</span>`).join(' ') : '<span class="badge safe">Clean</span>';

    tr.innerHTML = `
      <td title="${file.path}" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;">
        ${isFlagged ? '⚠️ ' : ''}<span style="color:var(--text-primary);">${file.name}</span>
      </td>
      <td>${typTag}</td>
      <td style="color:var(--text-muted);">${size}</td>
      <td>${flags}</td>
      <td style="color:var(--text-muted);">${date}</td>
      <td><button class="btn btn-ghost btn-sm meta-btn" data-path="${file.path}">Details</button></td>
    `;
    tbody.appendChild(tr);
  });

  // Meta button handler
  tbody.querySelectorAll('.meta-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      switchView('metadata');
      loadMetaForFile(btn.dataset.path);
    });
  });

  $('file-count-label').textContent = `${files.length} files`;
  applyFileFilter();
}

function getFileTypeTag(file) {
  if (file.isExecutable) return `<span class="file-type-tag exe">${file.ext || 'EXE'}</span>`;
  if (file.isArchive)    return `<span class="file-type-tag archive">${file.ext || 'ARC'}</span>`;
  if (file.isDocument)   return `<span class="file-type-tag doc">${file.ext || 'DOC'}</span>`;
  if (['.ps1','.bat','.cmd','.sh','.vbs'].includes(file.ext))
    return `<span class="file-type-tag script">${file.ext}</span>`;
  return `<span class="file-type-tag">${file.ext || 'file'}</span>`;
}

// Search + filter
$('file-search').addEventListener('input', applyFileFilter);
$('file-filter').addEventListener('change', applyFileFilter);

function applyFileFilter() {
  const query  = $('file-search').value.toLowerCase();
  const filter = $('file-filter').value;
  const flaggedPaths = new Set(State.flaggedFiles.map(f => f.file.path));
  const rows = $('file-table-body').querySelectorAll('tr');
  let visible = 0;

  rows.forEach(row => {
    const cells = row.querySelectorAll('td');
    if (!cells.length) return;
    const name = cells[0]?.textContent.toLowerCase() || '';
    const path = row.querySelector('.meta-btn')?.dataset.path || '';
    const file = State.allFiles.find(f => f.path === path);

    let show = name.includes(query);
    if (show && filter !== 'all' && file) {
      if (filter === 'flagged')    show = flaggedPaths.has(file.path);
      if (filter === 'executable') show = file.isExecutable;
      if (filter === 'hidden')     show = file.isHidden;
      if (filter === 'archive')    show = file.isArchive;
      if (filter === 'document')   show = file.isDocument;
    }

    row.style.display = show ? '' : 'none';
    if (show) visible++;
  });

  $('file-filter-count').textContent = `${visible} matching`;
}

// ─────────────────────────────────────────────────────────────
// HEURISTIC VIEW
// ─────────────────────────────────────────────────────────────
function buildHeuristicView(heuristic) {
  if (!heuristic) return;
  const { flagged, summary } = heuristic;

  // Update severity badges
  $('h-critical-count').textContent = `${summary?.critical || 0} Critical`;
  $('h-high-count').textContent     = `${summary?.high     || 0} High`;
  $('h-medium-count').textContent   = `${summary?.medium   || 0} Medium`;
  $('h-low-count').textContent      = `${summary?.low      || 0} Low`;

  // Rule summary cards
  const grid = $('heuristic-rule-summary');
  grid.innerHTML = '';
  const s = summary || {};
  [
    { label: 'Critical', val: s.critical || 0, cls: 'danger' },
    { label: 'High',     val: s.high     || 0, cls: 'warning' },
    { label: 'Medium',   val: s.medium   || 0, cls: '' },
    { label: 'Low',      val: s.low      || 0, cls: '' }
  ].forEach(({ label, val, cls }) => {
    const sc = el('div', 'stat-card');
    sc.innerHTML = `<div class="stat-label">${label} Severity</div><div class="stat-value ${cls}">${val}</div>`;
    grid.appendChild(sc);
  });

  // Flags list
  const list = $('heuristic-flags-list');
  list.innerHTML = '';

  if (!flagged || flagged.length === 0) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">✅</div><div class="empty-title">No threats detected</div><div class="empty-sub">Your USB appears clean based on heuristic analysis.</div></div>`;
    return;
  }

  const SEVERITY_ICON = { critical: '🔴', high: '🟠', medium: '🟡', low: '🔵' };

  flagged.forEach(item => {
    item.flags.forEach(flag => {
      const div = el('div', `flag-item ${flag.severity}`);
      div.innerHTML = `
        <span class="flag-icon">${SEVERITY_ICON[flag.severity] || '⚠️'}</span>
        <div class="flag-body">
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;">
            <div class="flag-title">${flag.name}</div>
            <span class="badge ${flag.severity}">${flag.severity}</span>
          </div>
          <div class="flag-file" title="${item.file.path}">📄 ${item.file.name}</div>
          <div class="flag-reason">${flag.reason}</div>
          <div class="flag-rule-tag">${flag.ruleId}</div>
        </div>
      `;
      div.addEventListener('click', () => {
        switchView('metadata');
        loadMetaForFile(item.file.path);
      });
      list.appendChild(div);
    });
  });
}

// ─────────────────────────────────────────────────────────────
// METADATA VIEW
// ─────────────────────────────────────────────────────────────
function buildMetaFileList(files) {
  const list = $('meta-file-list');
  list.innerHTML = '';
  if (!files || files.length === 0) return;

  files.slice(0, 500).forEach(file => {
    const item = el('div', 'nav-item');
    item.style.cssText = 'border-radius:6px;margin-bottom:2px;';
    item.innerHTML = `
      <span style="font-size:13px;">${getFileEmoji(file)}</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;" title="${file.path}">${file.name}</span>
    `;
    item.addEventListener('click', () => loadMetaForFile(file.path));
    list.appendChild(item);
  });

  $('meta-search').addEventListener('input', e => {
    const q = e.target.value.toLowerCase();
    list.querySelectorAll('.nav-item').forEach(item => {
      item.style.display = item.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
  });
}

async function loadMetaForFile(filePath) {
  const details = $('meta-details');
  details.innerHTML = `<div class="empty-state"><div class="empty-icon" style="animation:pulse 1s infinite;">⏳</div><div class="empty-title">Loading metadata...</div></div>`;

  // Highlight selected
  $('meta-file-list').querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
  const items = $('meta-file-list').querySelectorAll('.nav-item');
  items.forEach(i => { if (i.title === filePath || i.querySelector('span[title]')?.getAttribute('title') === filePath) i.classList.add('active'); });

  try {
    let meta = State.metaCache[filePath];
    if (!meta) {
      meta = await window.electronAPI.extractMetadata(filePath);
      State.metaCache[filePath] = meta;
    }
    renderMetaDetails(meta, filePath);
  } catch (err) {
    details.innerHTML = `<div class="empty-state"><div class="empty-icon">❌</div><div class="empty-title">Error loading metadata</div><div class="empty-sub">${err.message}</div></div>`;
  }
}

function renderMetaDetails(meta, filePath) {
  const details = $('meta-details');
  details.innerHTML = '';

  const flagInfo = State.flaggedFiles.find(f => f.file.path === filePath);
  const flags    = flagInfo ? flagInfo.flags : [];

  // Flag warnings
  if (flags.length > 0) {
    const warnDiv = el('div', '', '');
    warnDiv.style.cssText = 'margin-bottom:12px;display:flex;flex-direction:column;gap:6px;';
    flags.forEach(f => {
      const w = el('div', `flag-item ${f.severity}`, `
        <span class="flag-icon">⚠️</span>
        <div class="flag-body">
          <div class="flag-title">${f.name}</div>
          <div class="flag-reason">${f.reason}</div>
        </div>
      `);
      w.style.padding = '10px 12px';
      warnDiv.appendChild(w);
    });
    details.appendChild(warnDiv);
  }

  const grid = el('div', 'meta-grid');

  const rows = [
    { key: 'Filename',    val: meta.name,        cls: '' },
    { key: 'Extension',   val: meta.extension,   cls: '' },
    { key: 'Size',        val: `${formatBytes(meta.sizeBytes)} (${meta.sizeBytes} bytes)`, cls: '' },
    { key: 'Created',     val: fmtDate(meta.createdAt),   cls: '' },
    { key: 'Modified',    val: fmtDate(meta.modifiedAt),  cls: '' },
    { key: 'Accessed',    val: fmtDate(meta.accessedAt),  cls: '' },
    { key: 'Permissions', val: meta.permissions,  cls: '' },
    { key: 'Inode',       val: meta.inode,        cls: '' },
    { key: 'Hard Links',  val: meta.hardLinks,    cls: '' },
    { key: 'Read-Only',   val: meta.isReadOnly ? 'Yes' : 'No', cls: meta.isReadOnly ? 'danger' : '' },
    ...(meta.windowsAttributes ? [{ key: 'Win Attributes', val: meta.windowsAttributes, cls: '' }] : []),
    ...(meta.peHeader ? [
      { key: 'Magic Bytes', val: meta.peHeader.magic,  cls: meta.peHeader.isPEFile ? 'danger' : '' },
      { key: 'PE Executable', val: meta.peHeader.isPEFile ? '⛔ YES' : 'No', cls: meta.peHeader.isPEFile ? 'danger' : '' },
      { key: 'First 16 Bytes', val: meta.peHeader.firstBytes, cls: 'highlight' }
    ] : [])
  ];

  rows.forEach(({ key, val, cls }) => {
    const row = el('div', 'meta-row');
    row.innerHTML = `<div class="meta-key">${key}</div><div class="meta-value ${cls}">${val ?? '—'}</div>`;
    grid.appendChild(row);
  });

  details.appendChild(grid);

  // Full path
  const pathDiv = el('div', 'report-block', '');
  pathDiv.style.marginTop = '12px';
  pathDiv.innerHTML = `<h3>Full Path</h3><pre class="report-pre">${filePath}</pre>`;
  details.appendChild(pathDiv);
}

// ─────────────────────────────────────────────────────────────
// REPORT
// ─────────────────────────────────────────────────────────────
function buildReport(result) {
  const container = $('report-content');
  const { risk, files, heuristic, timestamp, drivePath } = result;

  const LEVEL_COLOR = { SAFE: 'success', SUSPICIOUS: 'medium', DANGEROUS: 'critical' };

  container.innerHTML = `
    <div class="card" style="background:linear-gradient(135deg,#0d1526,#0f1e38);border-color:var(--border-glow);">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
        <div>
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.1em;color:var(--text-muted);margin-bottom:4px;">Overall Risk Assessment</div>
          <div style="font-size:36px;font-weight:900;font-family:var(--font-mono);color:${risk?.color || 'var(--accent-green)'};">
            ${risk?.icon || ''} ${risk?.score ?? '—'} / 100
          </div>
          <span class="badge ${LEVEL_COLOR[risk?.level] || 'safe'}" style="margin-top:8px;font-size:13px;padding:4px 14px;">${risk?.level || 'UNKNOWN'}</span>
        </div>
        <div style="text-align:right;">
          <div class="text-sm text-muted">Drive Analyzed</div>
          <div class="text-mono" style="color:var(--accent-cyan);font-size:13px;">${drivePath}</div>
          <div class="text-sm text-muted" style="margin-top:6px;">Scan Time</div>
          <div class="text-mono" style="font-size:12px;">${fmtDate(timestamp)}</div>
        </div>
      </div>
    </div>

    <div class="stat-grid">
      ${statBlock('Total Files', files?.length || 0, '')}
      ${statBlock('Flagged Files', heuristic?.flagged?.length || 0, 'danger')}
      ${statBlock('Executables', files?.filter(f=>f.isExecutable).length || 0, 'warning')}
      ${statBlock('Hidden Files', files?.filter(f=>f.isHidden).length || 0, '')}
      ${statBlock('Critical Flags', risk?.stats?.criticalFlags || 0, 'danger')}
      ${statBlock('High Flags',     risk?.stats?.highFlags     || 0, 'warning')}
    </div>

    <div class="card">
      <div class="card-title"><span class="icon">⚠️</span> Threat Summary</div>
      ${(risk?.reasons || []).slice(0, 20).map(r => `
        <div class="flag-item ${r.severity}" style="margin-bottom:8px;">
          <span class="flag-icon">⚠️</span>
          <div class="flag-body">
            <div style="display:flex;gap:8px;align-items:center;">
              <div class="flag-title">${r.rule}</div>
              <span class="badge ${r.severity}">${r.severity}</span>
            </div>
            <div class="flag-file">${r.file}</div>
            <div class="flag-reason">${r.reason}</div>
          </div>
        </div>
      `).join('') || '<div class="text-muted text-sm" style="padding:12px;">No threats found.</div>'}
    </div>

    <div class="report-block">
      <h3>Raw JSON Data</h3>
      <pre class="report-pre">${JSON.stringify({ risk, stats: risk?.stats, timestamp, drivePath }, null, 2)}</pre>
    </div>
  `;
}

function statBlock(label, val, cls) {
  return `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value ${cls}">${val}</div></div>`;
}

// ─────────────────────────────────────────────────────────────
// EXPORT
// ─────────────────────────────────────────────────────────────
async function doExport() {
  if (!State.scanResult) { showToast('warning', 'No Data', 'Run a scan first.'); return; }
  const success = await window.electronAPI.exportReport(State.scanResult);
  if (success) showToast('success', 'Report Exported', 'JSON report saved successfully.');
  else showToast('info', 'Cancelled', 'Export was cancelled.');
}

$('btn-export').addEventListener('click',  doExport);
$('btn-export2').addEventListener('click', doExport);

// ─────────────────────────────────────────────────────────────
// BADGE HELPERS
// ─────────────────────────────────────────────────────────────
function updateFileBadge(count) {
  const b = $('badge-files');
  b.textContent = count;
  b.style.display = count > 0 ? 'inline-block' : 'none';
}

function updateFlagBadge(count) {
  const b = $('badge-flags');
  b.textContent = count;
  b.style.display = count > 0 ? 'inline-block' : 'none';
  if (count > 0) b.style.background = 'var(--danger)';
}

// ─────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────
function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function fmtDate(iso) {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleString(); } catch (_) { return iso; }
}

function getFileEmoji(file) {
  if (file.isExecutable) return '⚙️';
  if (file.isArchive)    return '📦';
  if (file.isDocument)   return '📄';
  if (file.isHidden)     return '👁️';
  if (file.isSymlink)    return '🔗';
  return '📋';
}

// ─────────────────────────────────────────────────────────────
// INIT
// ─────────────────────────────────────────────────────────────
async function init() {
  addLog('USB Dead Drop Analyzer started.', 'ok');
  addLog('Detecting connected USB drives...', 'info');
  await refreshDrives();
  addLog('Ready. Start monitoring or run a manual scan.', 'ok');
}

init();
