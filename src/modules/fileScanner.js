const fs = require('fs');
const path = require('path');

const EXECUTABLE_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.wsf', '.hta',
  '.sh', '.bash', '.run', '.elf', '.dll', '.so', '.dylib',
  '.js', '.jse', '.vbe', '.pif', '.scr', '.cpl'
]);

const DOCUMENT_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.odt', '.ods', '.rtf'
]);

const ARCHIVE_EXTENSIONS = new Set([
  '.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso'
]);

const SUSPICIOUS_NAMES = new Set([
  'autorun.inf', 'autorun.bat', 'setup.exe', 'install.exe',
  'payload.exe', 'exploit.exe', 'hack.exe', 'virus.exe',
  'trojan.exe', 'backdoor.exe', 'keylogger.exe', 'ransomware.exe',
  '.env', 'credentials.txt', 'passwords.txt', 'token.txt'
]);

/**
 * Recursively scans all files in a directory.
 * @param {string} rootPath
 * @param {Function} progressCallback
 * @returns {{ files: Array, totalFiles: number, scanDuration: number }}
 */
async function scanFiles(rootPath, progressCallback = () => {}) {
  const startTime = Date.now();
  const files = [];
  let scanned = 0;
  let skipped = 0;

  async function walk(dir, depth = 0) {
    if (depth > 8) return; // prevent arbitrarily deep recursion
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      skipped++;
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      try {
        if (entry.isSymbolicLink()) {
          files.push(buildFileRecord(fullPath, entry.name, null, true));
          scanned++;
        } else if (entry.isDirectory()) {
          await walk(fullPath, depth + 1);
        } else if (entry.isFile()) {
          let stat;
          try { stat = fs.statSync(fullPath); } catch (_) { skipped++; continue; }
          files.push(buildFileRecord(fullPath, entry.name, stat, false));
          scanned++;

          if (scanned % 20 === 0) {
            progressCallback({ scanned, files: files.length });
          }
        }
      } catch (_) {
        skipped++;
      }
    }
  }

  await walk(rootPath);

  progressCallback({ scanned, files: files.length, done: true });

  return {
    files,
    totalFiles: files.length,
    skippedFiles: skipped,
    scanDuration: Date.now() - startTime
  };
}

function buildFileRecord(fullPath, name, stat, isSymlink) {
  const ext = path.extname(name).toLowerCase();
  const baseName = path.basename(name).toLowerCase();
  const isHidden = name.startsWith('.') || isWindowsHidden(fullPath);
  const isExecutable = EXECUTABLE_EXTENSIONS.has(ext);
  const isDocument = DOCUMENT_EXTENSIONS.has(ext);
  const isArchive = ARCHIVE_EXTENSIONS.has(ext);
  const hasDoubleExt = hasDoubleExtension(name);
  const isSuspiciousName = SUSPICIOUS_NAMES.has(baseName);

  return {
    path: fullPath,
    name,
    ext,
    size: stat?.size ?? 0,
    isHidden,
    isExecutable,
    isDocument,
    isArchive,
    isSymlink,
    hasDoubleExt,
    isSuspiciousName,
    createdAt: stat?.birthtime?.toISOString() ?? null,
    modifiedAt: stat?.mtime?.toISOString() ?? null,
    accessedAt: stat?.atime?.toISOString() ?? null
  };
}

function hasDoubleExtension(name) {
  // e.g. "invoice.pdf.exe" or "photo.jpg.bat"
  const parts = name.split('.');
  if (parts.length < 3) return false;
  const lastExt = '.' + parts[parts.length - 1].toLowerCase();
  const secondLastExt = '.' + parts[parts.length - 2].toLowerCase();
  return DOCUMENT_EXTENSIONS.has(secondLastExt) && EXECUTABLE_EXTENSIONS.has(lastExt);
}

function isWindowsHidden(filePath) {
  // On Windows, files can be hidden via attributes — approximation using naming
  return path.basename(filePath).startsWith('$');
}

module.exports = { scanFiles, EXECUTABLE_EXTENSIONS, DOCUMENT_EXTENSIONS };
