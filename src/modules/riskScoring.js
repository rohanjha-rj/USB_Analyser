/**
 * Risk Scoring Engine
 * Produces a 0–100 score based on heuristic findings.
 */

const SEVERITY_BASE = { critical: 30, high: 20, medium: 10, low: 4 };

/**
 * @param {{ files: Array, heuristic: { flagged: Array, summary: Object } }} analysisData
 * @returns {{ score: number, level: string, color: string, reasons: Array, breakdown: Object }}
 */
function calculateRiskScore(analysisData) {
  const { files = [], heuristic = {} } = analysisData;
  const { flagged = [], summary = {} } = heuristic;

  let rawScore = 0;
  const reasons = [];
  const breakdown = {};

  // ── 1. Heuristic Flag Weights ──────────────────────────────────
  for (const item of flagged) {
    for (const flag of item.flags) {
      rawScore += flag.weight;
      reasons.push({
        file: item.file.name,
        rule: flag.name,
        severity: flag.severity,
        reason: flag.reason
      });
      breakdown[flag.ruleId] = (breakdown[flag.ruleId] || 0) + 1;
    }
  }

  // ── 2. Volume Bonuses ──────────────────────────────────────────
  const execCount = files.filter(f => f.isExecutable).length;
  const hiddenCount = files.filter(f => f.isHidden).length;
  const totalCount = files.length;

  // Executable ratio bonus
  if (totalCount > 0) {
    const execRatio = execCount / totalCount;
    if (execRatio > 0.5) { rawScore += 20; reasons.push({ file: '*', rule: 'High Executable Ratio', severity: 'high', reason: `${Math.round(execRatio * 100)}% of files are executables.` }); }
    else if (execRatio > 0.25) { rawScore += 10; }
  }

  // Large number of hidden files
  if (hiddenCount > 10) {
    rawScore += 15;
    reasons.push({ file: '*', rule: 'Many Hidden Files', severity: 'medium', reason: `${hiddenCount} hidden files detected on this drive.` });
  } else if (hiddenCount > 3) {
    rawScore += 7;
  }

  // ── 3. Critical file presence (autorun) ───────────────────────
  if (summary.critical > 0) rawScore += summary.critical * SEVERITY_BASE.critical;
  if (summary.high     > 0) rawScore += summary.high     * SEVERITY_BASE.high;

  // ── 4. Normalize to 0-100 ─────────────────────────────────────
  const score = Math.min(100, Math.round(Math.max(0, rawScore)));

  // ── 5. Classify ───────────────────────────────────────────────
  let level, color, icon;
  if (score >= 70) {
    level = 'DANGEROUS'; color = '#ff3366'; icon = '🔴';
  } else if (score >= 35) {
    level = 'SUSPICIOUS'; color = '#ffaa00'; icon = '🟡';
  } else {
    level = 'SAFE'; color = '#00ff88'; icon = '🟢';
  }

  // ── 6. Stats ──────────────────────────────────────────────────
  const stats = {
    totalFiles:    files.length,
    executableFiles: execCount,
    hiddenFiles:   hiddenCount,
    flaggedFiles:  flagged.length,
    criticalFlags: summary.critical || 0,
    highFlags:     summary.high     || 0,
    mediumFlags:   summary.medium   || 0,
    lowFlags:      summary.low      || 0
  };

  return { score, level, color, icon, reasons, breakdown, stats };
}

/**
 * Returns a human-readable summary of the risk.
 */
function getRiskSummary(riskResult) {
  const { score, level, stats } = riskResult;
  const lines = [];

  lines.push(`Risk Level: ${level} (${score}/100)`);
  lines.push(`Total Files Scanned: ${stats.totalFiles}`);
  lines.push(`Flagged Files: ${stats.flaggedFiles}`);

  if (stats.criticalFlags > 0) lines.push(`⛔ ${stats.criticalFlags} CRITICAL threat(s) detected`);
  if (stats.highFlags     > 0) lines.push(`🔴 ${stats.highFlags} HIGH severity issue(s)`);
  if (stats.mediumFlags   > 0) lines.push(`🟡 ${stats.mediumFlags} MEDIUM severity issue(s)`);
  if (stats.lowFlags      > 0) lines.push(`🟢 ${stats.lowFlags} LOW severity issue(s)`);

  return lines.join('\n');
}

module.exports = { calculateRiskScore, getRiskSummary };
