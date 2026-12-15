// Text helpers for the update card (Settings → Updates).
export const mib = bytes => (bytes / 1048576).toFixed(1) + ' MB';

export function speedText(bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '';
  return bytesPerSecond >= 1048576 ? (bytesPerSecond / 1048576).toFixed(1) + ' MB/s' : Math.max(1, Math.round(bytesPerSecond / 1024)) + ' KB/s';
}

export function etaText(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec baqi`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min baqi`;
  return `${Math.floor(seconds / 3600)} ghanta ${Math.round((seconds % 3600) / 60)} min baqi`;
}

// Release notes: the bullets under a "Kya naya hai" line (Roman Urdu summary), else every bullet. `full` keeps the whole text.
export function parseNotes(text) {
  const lines = String(text || '').split(/\r?\n/);
  const bullets = list => list.filter(l => /^\s*[-*]\s+/.test(l)).map(l => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean);
  const start = lines.findIndex(l => /^\s*#*\s*kya naya hai\b/i.test(l));
  if (start >= 0) {
    const rest = lines.slice(start + 1);
    // The summary ends at the first blank or non-bullet line after its bullets began.
    const first = rest.findIndex(l => /^\s*[-*]\s+/.test(l));
    const end = first < 0 ? -1 : rest.findIndex((l, i) => i > first && !/^\s*[-*]\s+/.test(l));
    const summary = bullets(end < 0 ? rest : rest.slice(0, end));
    if (summary.length) return { summary, urdu: true, full: text || '' };
  }
  return { summary: bullets(lines).slice(0, 12), urdu: false, full: text || '' };
}
