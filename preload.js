const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Window controls
  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  maximizeWindow: () => ipcRenderer.send('window-maximize'),
  closeWindow:    () => ipcRenderer.send('window-close'),

  // USB
  detectUSB:          () => ipcRenderer.invoke('detect-usb'),
  startUSBMonitoring: () => ipcRenderer.invoke('start-usb-monitoring'),
  stopUSBMonitoring:  () => ipcRenderer.invoke('stop-usb-monitoring'),

  // Scanning
  fullScan:     (drivePath) => ipcRenderer.invoke('full-scan', drivePath),
  scanUSB:      (drivePath) => ipcRenderer.invoke('scan-usb', drivePath),
  browseFolder: ()           => ipcRenderer.invoke('browse-folder'),

  // Analysis
  runHeuristic:    (files)     => ipcRenderer.invoke('run-heuristic', files),
  extractMetadata: (filePath)  => ipcRenderer.invoke('extract-metadata', filePath),
  calculateRisk:   (results)   => ipcRenderer.invoke('calculate-risk', results),

  // Report
  exportReport: (data) => ipcRenderer.invoke('export-report', data),

  // Event listeners
  onUSBInserted:    (cb) => ipcRenderer.on('usb-inserted',  (_, d) => cb(d)),
  onUSBRemoved:     (cb) => ipcRenderer.on('usb-removed',   (_, d) => cb(d)),
  onScanProgress:   (cb) => ipcRenderer.on('scan-progress', (_, d) => cb(d)),
  onScanStatus:     (cb) => ipcRenderer.on('scan-status',   (_, d) => cb(d)),
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
});
