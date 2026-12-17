// Launch speed: the AZWAH Chromium binary (chrome.exe + chrome.dll, hundreds of MB) was fully SHA-256 hashed on
// every profile launch. Hashing that much data off disk costs seconds on a laptop drive. We still verify, but we
// remember a successful full hash and reuse it while the file is byte-identical: same path, same byte length, same
// mtime, and the same expected hash. Any change — above all an AZWAH update that replaces the binary — changes the
// size or mtime (and usually the expected hash too), which misses the cache and forces a fresh full hash.
//
// Threat model: this check guards against a corrupt or wrong-build binary, not a privileged local attacker who can
// already rewrite any file on the machine. Keying on size+mtime+expected is the standard speed/integrity trade-off.
export function binaryVerifyFresh(record, stat, expected) {
  return !!record && !!stat
    && record.size === stat.size
    && record.mtimeMs === stat.mtimeMs
    && record.expected === expected;
}

export function binaryVerifyRecord(stat, expected) {
  return { size: stat.size, mtimeMs: stat.mtimeMs, expected };
}
