// AZWAH Chromium writes ERROR and FATAL lines (never page console messages, which are INFO) to chrome_debug.log in the
// profile's browser folder. A renderer "Aw, Snap! STATUS_BREAKPOINT" is usually a CHECK failure whose FATAL line names
// the source file and line. Only those lines are reported, with URLs, paths and long numbers removed, so the report
// carries no browsing history or identifying data.
import fs from 'node:fs';
import path from 'node:path';

export const NATIVE_LOG_ARGS = Object.freeze(['--enable-logging', '--log-level=2']);
const CRASH = /Check failed|FATAL|NOTREACHED|Fatal error/;

export function scrubCrashLine(line) {
  return String(line)
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
    .replace(/[A-Za-z]:\\[^\s:]+/g, '<path>')
    .replace(/\b\d{6,}\b/g, '<n>')
    .trim()
    .slice(0, 300);
}

export function nativeCrashLines(nativeDir, maxBytes = 512 * 1024) {
  const file = path.join(nativeDir, 'chrome_debug.log');
  let text;
  try {
    const { size } = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    try {
      const length = Math.min(size, maxBytes);
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, size - length);
      text = buffer.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch { return []; }
  return [...new Set(text.split(/\r?\n/).filter(l => CRASH.test(l)).map(scrubCrashLine))].slice(-20);
}
