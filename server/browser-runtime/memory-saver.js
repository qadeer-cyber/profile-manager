// Chromium Memory Saver for AZWAH Chromium profiles. Chromium keeps it in "Local State" (a browser-wide pref, one per
// user-data-dir, so one per AZWAH profile): performance_tuning.high_efficiency_mode.state, where 0 = off and 2 = on
// (components/performance_manager/public/user_tuning/prefs.h, MemorySaverModeState). With it on, Chromium unloads tabs
// that have been in the background for a while; they reload when clicked. Only the profile's own setting is written:
// a profile without the setting is left exactly as it is, so existing profiles never change silently.
import fs from 'node:fs';
import path from 'node:path';

export const MEMORY_SAVER_ON = 2;
export const MEMORY_SAVER_OFF = 0;

export function applyMemorySaver(dir, setting) {
  if (setting !== 'on' && setting !== 'off') return false;
  const root = path.resolve(dir);
  const file = path.join(root, 'Local State');
  let state = {};
  if (fs.existsSync(file)) {
    try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return false; }
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  }
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {});
  const tuning = obj(state.performance_tuning);
  const mode = obj(tuning.high_efficiency_mode);
  const want = setting === 'on' ? MEMORY_SAVER_ON : MEMORY_SAVER_OFF;
  if (mode.state === want) return true;
  mode.state = want;
  tuning.high_efficiency_mode = mode;
  state.performance_tuning = tuning;
  fs.mkdirSync(root, { recursive: true });
  const tmp = file + '.pm-tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
  return true;
}
