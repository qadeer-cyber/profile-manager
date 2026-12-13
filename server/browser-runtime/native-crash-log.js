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

// Follows chrome_debug.log from where it ended when the profile started, so only crashes of this session are reported.
// poll() returns the new scrubbed crash lines since the last poll (each line once per poll, at most 5).
export function crashLogFollower(nativeDir, { maxBytes = 512 * 1024 } = {}) {
  const file = path.join(nativeDir, 'chrome_debug.log');
  const sizeOf = () => { try { return fs.statSync(file).size; } catch { return 0; } };
  let offset = sizeOf();
  return {
    poll() {
      const size = sizeOf();
      if (size < offset) offset = 0; // the browser started a new log
      if (size === offset) return [];
      const start = Math.max(offset, size - maxBytes);
      let text = '';
      try {
        const fd = fs.openSync(file, 'r');
        try {
          const buffer = Buffer.alloc(size - start);
          fs.readSync(fd, buffer, 0, buffer.length, start);
          text = buffer.toString('utf8');
        } finally { fs.closeSync(fd); }
      } catch { return []; }
      offset = size;
      return [...new Set(text.split(/\r?\n/).filter(l => CRASH.test(l)).map(scrubCrashLine))].slice(0, 5);
    },
  };
}
