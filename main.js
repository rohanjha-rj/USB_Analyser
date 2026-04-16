const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const { detectUSBDrives, startUSBMonitoring } = require('./src/modules/usbDetector');
const { scanFiles } = require('./src/modules/fileScanner');
const { runHeuristicAnalysis } = require('./src/modules/heuristicEngine');
const { extractMetadata } = require('./src/modules/metadataAnalyzer');
const { calculateRiskScore } = require('./src/modules/riskScoring');

let mainWindow;
let usbMonitorInterval = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0a0e1a',
    titleBarStyle: 'hidden',
    frame: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (usbMonitorInterval) clearInterval(usbMonitorInterval);
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ──────────────────────────────────────────────
// IPC: Window Controls
// ──────────────────────────────────────────────
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.on('window-close', () => mainWindow?.close());

// ──────────────────────────────────────────────
// IPC: USB Detection
// ──────────────────────────────────────────────
ipcMain.handle('detect-usb', async () => {
  try {
    return await detectUSBDrives();
  } catch (err) {
    console.error('[USB Detection Error]', err);
    return [];
  }
});

ipcMain.handle('start-usb-monitoring', async () => {
  if (usbMonitorInterval) return;
  let previousDrives = await detectUSBDrives();

  usbMonitorInterval = setInterval(async () => {
    const currentDrives = await detectUSBDrives();
    const prevPaths = previousDrives.map(d => d.mountpoints?.[0]?.path || '');
    const currPaths = currentDrives.map(d => d.mountpoints?.[0]?.path || '');

    // Detect new insertions
    for (const drive of currentDrives) {
      const mp = drive.mountpoints?.[0]?.path || '';
      if (mp && !prevPaths.includes(mp) && drive.isUSB) {
        mainWindow?.webContents.send('usb-inserted', drive);
      }
    }

    // Detect removals
    for (const drive of previousDrives) {
      const mp = drive.mountpoints?.[0]?.path || '';
      if (mp && !currPaths.includes(mp)) {
        mainWindow?.webContents.send('usb-removed', drive);
      }
    }

    previousDrives = currentDrives;
  }, 2000);

  return true;
});

ipcMain.handle('stop-usb-monitoring', () => {
  if (usbMonitorInterval) {
    clearInterval(usbMonitorInterval);
    usbMonitorInterval = null;
  }
  return true;
});

// ──────────────────────────────────────────────
// IPC: File Scanning
// ──────────────────────────────────────────────
ipcMain.handle('scan-usb', async (event, drivePath) => {
  try {
    return await scanFiles(drivePath, (progress) => {
      mainWindow?.webContents.send('scan-progress', progress);
    });
  } catch (err) {
    console.error('[Scan Error]', err);
    return { error: err.message, files: [] };
  }
});

// ──────────────────────────────────────────────
// IPC: Heuristic Analysis
// ──────────────────────────────────────────────
ipcMain.handle('run-heuristic', async (event, files) => {
  try {
    return runHeuristicAnalysis(files);
  } catch (err) {
    console.error('[Heuristic Error]', err);
    return [];
  }
});

// ──────────────────────────────────────────────
// IPC: Metadata
// ──────────────────────────────────────────────
ipcMain.handle('extract-metadata', async (event, filePath) => {
  try {
    return await extractMetadata(filePath);
  } catch (err) {
    console.error('[Metadata Error]', err);
    return { error: err.message };
  }
});

// ──────────────────────────────────────────────
// IPC: Risk Scoring
// ──────────────────────────────────────────────
ipcMain.handle('calculate-risk', async (event, analysisResults) => {
  try {
    return calculateRiskScore(analysisResults);
  } catch (err) {
    console.error('[Risk Score Error]', err);
    return { score: 0, level: 'Unknown', reasons: [] };
  }
});

// ──────────────────────────────────────────────
// IPC: Full Scan Pipeline
// ──────────────────────────────────────────────
ipcMain.handle('full-scan', async (event, drivePath) => {
  try {
    mainWindow?.webContents.send('scan-status', { stage: 'scanning', message: 'Scanning files...' });
    const scanResult = await scanFiles(drivePath, (progress) => {
      mainWindow?.webContents.send('scan-progress', progress);
    });

    mainWindow?.webContents.send('scan-status', { stage: 'heuristic', message: 'Running heuristic analysis...' });
    const heuristicResults = runHeuristicAnalysis(scanResult.files);

    mainWindow?.webContents.send('scan-status', { stage: 'metadata', message: 'Extracting metadata...' });
    const metadataResults = [];
    for (const file of scanResult.files.slice(0, 100)) {
      try {
        const meta = await extractMetadata(file.path);
        metadataResults.push({ path: file.path, ...meta });
      } catch (_) {}
    }

    mainWindow?.webContents.send('scan-status', { stage: 'scoring', message: 'Calculating risk score...' });
    const riskResult = calculateRiskScore({ files: scanResult.files, heuristic: heuristicResults });

    mainWindow?.webContents.send('scan-status', { stage: 'done', message: 'Analysis complete.' });

    return {
      drivePath,
      files: scanResult.files,
      totalFiles: scanResult.totalFiles,
      heuristic: heuristicResults,
      metadata: metadataResults,
      risk: riskResult,
      timestamp: new Date().toISOString()
    };
  } catch (err) {
    console.error('[Full Scan Error]', err);
    return { error: err.message };
  }
});

// ──────────────────────────────────────────────
// IPC: Browse for folder (manual selection)
// ──────────────────────────────────────────────
ipcMain.handle('browse-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select USB Drive or Folder to Analyze'
  });
  if (result.canceled) return null;
  return result.filePaths[0];
});

// ──────────────────────────────────────────────
// IPC: Export Report
// ──────────────────────────────────────────────
ipcMain.handle('export-report', async (event, reportData) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Analysis Report',
    defaultPath: `USB_Report_${Date.now()}.json`,
    filters: [{ name: 'JSON Report', extensions: ['json'] }]
  });

  if (result.canceled) return false;

  fs.writeFileSync(result.filePath, JSON.stringify(reportData, null, 2));
  shell.showItemInFolder(result.filePath);
  return true;
});
