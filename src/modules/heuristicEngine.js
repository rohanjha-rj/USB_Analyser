const path = require('path');
const fs = require('fs');

/**
 * HEURISTIC RULES
 * Each rule: { id, name, severity, check(file) => boolean, reason }
 */
const RULES = [
  {
    id: 'AUTORUN_FILE',
    name: 'Autorun File Detected',
    severity: 'critical',
    weight: 30,
    check: (f) => path.basename(f.name).toLowerCase() === 'autorun.inf',
    reason: 'autorun.inf can force execution of malware when USB is inserted.'
  },
  {
    id: 'DOUBLE_EXTENSION',
    name: 'Double Extension (Disguised File)',
    severity: 'high',
    weight: 25,
    check: (f) => f.hasDoubleExt === true,
    reason: 'File uses a fake extension to hide its true type (e.g. invoice.pdf.exe).'
  },
  {
    id: 'HIDDEN_EXECUTABLE',
    name: 'Hidden Executable',
    severity: 'high',
    weight: 22,
    check: (f) => f.isHidden && f.isExecutable,
    reason: 'An executable file is hidden — common malware concealment technique.'
  },
  {
    id: 'ROOT_EXECUTABLE',
    name: 'Executable in Root Directory',
    severity: 'medium',
    weight: 15,
    check: (f, rootPath) => {
      const rel = path.relative(rootPath || '/', f.path);
      return f.isExecutable && !rel.includes(path.sep);
    },
    reason: 'Executables placed at root of USB may be used for autorun attacks.'
  },
  {
    id: 'SUSPICIOUS_NAME',
    name: 'Suspicious Filename',
    severity: 'high',
    weight: 20,
    check: (f) => f.isSuspiciousName,
    reason: 'Filename matches known malware or credential-harvesting patterns.'
  },
  {
    id: 'ZERO_BYTE_EXE',
    name: 'Zero-Byte Executable',
    severity: 'medium',
    weight: 12,
    check: (f) => f.isExecutable && f.size === 0,
    reason: 'Zero-byte executable files may be placeholders or dropper stubs.'
  },
  {
    id: 'SYMLINK',
    name: 'Symbolic Link Found',
    severity: 'medium',
    weight: 10,
    check: (f) => f.isSymlink,
    reason: 'Symlinks can redirect access to sensitive files outside the USB.'
  },
  {
    id: 'LARGE_HIDDEN_FILE',
    name: 'Large Hidden File',
    severity: 'medium',
    weight: 12,
    check: (f) => f.isHidden && f.size > 10 * 1024 * 1024, // > 10MB
    reason: 'A hidden file larger than 10MB may contain encrypted payloads.'
  },
  {
    id: 'SCRIPT_FILE',
    name: 'Script File Detected',
    severity: 'low',
    weight: 8,
    check: (f) => ['.ps1', '.vbs', '.bat', '.cmd', '.sh', '.wsf', '.hta'].includes(f.ext),
    reason: 'Script files can execute commands on the host system.'
  },
  {
    id: 'ARCHIVE_WITH_EXE_NAME',
    name: 'Archive Masquerading as Executable',
    severity: 'medium',
    weight: 14,
    check: (f) => {
      if (!f.isArchive) return false;
      const suspNames = ['setup', 'install', 'update', 'patch', 'crack', 'keygen'];
      const base = path.basename(f.name, f.ext).toLowerCase();
      return suspNames.some(s => base.includes(s));
    },
    reason: 'Archive named like a software installer may contain malicious payloads.'
  },
  {
    id: 'CREDENTIAL_FILE',
    name: 'Potential Credential File',
    severity: 'high',
    weight: 18,
    check: (f) => {
      const keyWords = ['password', 'credential', 'secret', 'token', 'apikey', 'private_key', '.pem', '.key', '.pfx', '.p12'];
      const lower = f.name.toLowerCase();
      return keyWords.some(k => lower.includes(k));
    },
    reason: 'File may contain passwords, API keys, or private keys.'
  },
  {
    id: 'HIDDEN_ARCHIVE',
    name: 'Hidden Archive',
    severity: 'medium',
    weight: 11,
    check: (f) => f.isHidden && f.isArchive,
    reason: 'A hidden archive may contain concealed malicious files.'
  },
  {
    id: 'MACRO_DOCUMENT',
    name: 'Macro-Enabled Document',
    severity: 'medium',
    weight: 13,
    check: (f) => ['.xlsm', '.docm', '.pptm', '.xlsb'].includes(f.ext),
    reason: 'Macro-enabled Office documents can execute arbitrary VBA code.'
  },
  {
    id: 'NEWLY_CREATED',
    name: 'Very Recently Created File',
    severity: 'low',
    weight: 5,
    check: (f) => {
      if (!f.createdAt) return false;
      const age = Date.now() - new Date(f.createdAt).getTime();
      return age < 3 * 60 * 60 * 1000; // < 3 hours old
    },
    reason: 'File created within the last 3 hours — may indicate recent malware drop.'
  },
  {
    id: 'YARA_SUSPICIOUS_STRINGS',
    name: 'Suspicious Strings (YARA)',
    severity: 'critical',
    weight: 35,
    check: (f) => {
      // Only scan small suspect files (under 5MB)
      if (f.size === 0 || f.size > 5 * 1024 * 1024) return false;
      if (!f.isExecutable && !['.ps1', '.bat', '.cmd', '.sh', '.vbs', '.js', '.hta'].includes(f.ext)) return false;
      
      try {
        const BUF_SIZE = 4096 * 4; // read up to 16KB for signatures
        const fd = fs.openSync(f.path, 'r');
        const buf = Buffer.alloc(BUF_SIZE);
        const bytesRead = fs.readSync(fd, buf, 0, BUF_SIZE, 0);
        fs.closeSync(fd);
        
        const content = buf.toString('utf8', 0, bytesRead).toLowerCase();
        const signatures = [
          'wscript.shell',
          'powershell.exe -enc',
          'invoke-expression',
          'iex (new-object',
          'net.webclient).downloadstring',
          'cmd.exe /c',
          '/bin/bash -i',
          'nc -e /bin/sh',
          'amsiutils',
          'virtualallocex'
        ];
        
        for (const sig of signatures) {
          if (content.includes(sig)) return true;
        }
      } catch (err) {
        // e.g. permission denied or missing file
      }
      return false;
    },
    reason: 'File contains recognizable malicious strings or payload delivery mechanisms (YARA match).'
  }
];

/**
 * Runs all heuristic rules against a list of scanned files.
 * @param {Array} files
 * @param {string} [rootPath]
 * @returns {Array} flagged items: { file, flags: [{rule, reason, severity}] }
 */
function runHeuristicAnalysis(files, rootPath) {
  const flagged = [];
  const summary = { critical: 0, high: 0, medium: 0, low: 0 };

  for (const file of files) {
    const flags = [];
    for (const rule of RULES) {
      try {
        if (rule.check(file, rootPath)) {
          flags.push({
            ruleId: rule.id,
            name: rule.name,
            severity: rule.severity,
            weight: rule.weight,
            reason: rule.reason
          });
          summary[rule.severity] = (summary[rule.severity] || 0) + 1;
        }
      } catch (_) {}
    }

    if (flags.length > 0) {
      flagged.push({ file, flags });
    }
  }

  return { flagged, summary, rulesApplied: RULES.length };
}

module.exports = { runHeuristicAnalysis, RULES };
