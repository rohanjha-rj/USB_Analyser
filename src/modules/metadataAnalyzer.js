const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const os = require('os');

/**
 * Extracts metadata for a single file.
 * @param {string} filePath
 * @returns {Object}
 */
async function extractMetadata(filePath) {
  const stat = fs.statSync(filePath);
  const ext  = path.extname(filePath).toLowerCase();

  const base = {
    path:        filePath,
    name:        path.basename(filePath),
    extension:   ext,
    sizeBytes:   stat.size,
    sizeMB:      (stat.size / (1024 * 1024)).toFixed(3),
    createdAt:   stat.birthtime.toISOString(),
    modifiedAt:  stat.mtime.toISOString(),
    accessedAt:  stat.atime.toISOString(),
    isReadOnly:  isReadOnly(stat),
    permissions: (stat.mode & 0o777).toString(8),
    inode:       stat.ino,
    hardLinks:   stat.nlink
  };

  // Platform-specific extended metadata
  const extended = await getExtendedMetadata(filePath, ext);

  return { ...base, ...extended };
}

function isReadOnly(stat) {
  const writeFlags = 0o222;
  return (stat.mode & writeFlags) === 0;
}

async function getExtendedMetadata(filePath, ext) {
  const platform = os.platform();
  const result = {};

  if (platform === 'win32') {
    try {
      const info = await getWindowsAttributes(filePath);
      Object.assign(result, info);
    } catch (_) {}
  }

  // For PE executables, try to extract basic header info via hex
  if (['.exe', '.dll', '.com'].includes(ext)) {
    try {
      result.peHeader = await readPEHeader(filePath);
    } catch (_) {}
  }

  return result;
}

function getWindowsAttributes(filePath) {
  return new Promise((resolve) => {
    const escaped = filePath.replace(/'/g, "''");
    const cmd = `powershell -NoProfile -Command "(Get-Item '${escaped}' -ErrorAction SilentlyContinue).Attributes"`;
    exec(cmd, { timeout: 5000 }, (err, stdout) => {
      if (err || !stdout) return resolve({});
      resolve({ windowsAttributes: stdout.trim() });
    });
  });
}

/**
 * Reads first 64 bytes of a file and checks for PE header (MZ magic).
 */
async function readPEHeader(filePath) {
  return new Promise((resolve) => {
    const buf = Buffer.alloc(64);
    const fd  = fs.open(filePath, 'r', (err, fdNum) => {
      if (err) return resolve({ valid: false });
      fs.read(fdNum, buf, 0, 64, 0, (readErr) => {
        fs.close(fdNum, () => {});
        if (readErr) return resolve({ valid: false });
        const magic = buf.slice(0, 2).toString('hex');
        resolve({
          magic,
          isPEFile: magic === '4d5a', // MZ
          firstBytes: buf.slice(0, 16).toString('hex')
        });
      });
    });
  });
}

/**
 * Gets entropy of file (high entropy = possibly encrypted/packed)
 * Optional: call this for small-medium files only
 */
function calculateEntropy(filePath, maxBytes = 65536) {
  try {
    const stat = fs.statSync(filePath);
    const readSize = Math.min(stat.size, maxBytes);
    const buffer = Buffer.alloc(readSize);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buffer, 0, readSize, 0);
    fs.closeSync(fd);

    const freq = new Array(256).fill(0);
    for (let i = 0; i < buffer.length; i++) freq[buffer[i]]++;

    let entropy = 0;
    for (let i = 0; i < 256; i++) {
      const p = freq[i] / buffer.length;
      if (p > 0) entropy -= p * Math.log2(p);
    }

    return parseFloat(entropy.toFixed(4));
  } catch (_) {
    return null;
  }
}

module.exports = { extractMetadata, calculateEntropy };
