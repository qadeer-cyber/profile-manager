// Part 5: opt-in canvas readback protection. The Chromium patch is checked structurally here; its behaviour is
// verified in Windows CI against a built browser (docs/privacy-threat-model.md, canvas gate D).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const patch = fs.readFileSync(new URL('../native-chromium/canvas-noise.patch', import.meta.url), 'utf8');
const launcher = fs.readFileSync(new URL('../server/browser-runtime/azwah-native.js', import.meta.url), 'utf8');

test('the canvas patch is a full-index, additions-only change to four known files', () => {
  assert.doesNotMatch(patch, /\r/);
  const files = [...patch.matchAll(/^diff --git a\/(\S+) b\/\1\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/gm)].map(m => m[1]);
  assert.deepEqual(files.sort(), [
    'content/browser/renderer_host/render_process_host_impl.cc',
    'third_party/blink/renderer/core/html/canvas/html_canvas_element.cc',
    'third_party/blink/renderer/core/html/canvas/html_canvas_element.h',
    'third_party/blink/renderer/modules/canvas/canvas2d/base_rendering_context_2d.cc',
  ]);
  assert.equal([...patch.matchAll(/^diff --git /gm)].length, 4);
  const removed = patch.split('\n').filter(line => line.startsWith('-') && !line.startsWith('---'));
  assert.deepEqual(removed, [], 'no upstream line is removed');
});

test('the canvas patch is original code, keeps the sandbox, and changes only readbacks', () => {
  const added = patch.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++')).join('\n');
  assert.doesNotMatch(added, /\bbrave\b|farbl|Mozilla Public License|\bMPL\b/i);
  assert.doesNotMatch(added, /no-sandbox|NoSandbox/);
  assert.match(added, /"azwah-canvas-seed"/);
  assert.match(added, /source_buffer == kBackBuffer/, 'toDataURL only for script readback, not the displayed buffer');
  assert.match(added, /AzwahApplyCanvasNoise\(\s*\+?\s*image_data_pixmap/, 'getImageData');
});

test('AZWAH passes a fresh secret only when the profile opts in, and refuses a build without the patch', () => {
  assert.match(launcher, /canvasReadback === 'prototype'/);
  assert.match(launcher, /AZWAH_NATIVE_CANVAS_UNSUPPORTED/);
  assert.match(launcher, /if \(canvasProtection\) args\.push\(`--azwah-canvas-seed=\$\{seeds\.canvas\}`\);/);
  assert.doesNotMatch(launcher, /seed=\$\{randomUUID/, 'no per-launch random seed is passed any more');
  assert.match(launcher, /canvasPatchSha256/);
});

test('identity patch: additions only, four known files, switches passed to renderers', () => {
  const identity = fs.readFileSync(new URL('../native-chromium/identity.patch', import.meta.url), 'utf8');
  const files = [...identity.matchAll(/^diff --git a\/(\S+) b\/\1\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, [
    'content/browser/renderer_host/render_process_host_impl.cc',
    'third_party/blink/renderer/core/frame/navigator_concurrent_hardware.cc',
    'third_party/blink/renderer/core/frame/navigator_device_memory.cc',
    'third_party/blink/renderer/modules/webgl/webgl_rendering_context_base.cc',
  ]);
  assert.deepEqual(identity.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---')), []);
  for (const s of ['azwah-device-memory', 'azwah-hardware-concurrency', 'azwah-webgl-renderer', 'azwah-webgl-vendor']) assert.ok(identity.includes(`+      "${s}",`), s);
});

test('per-profile identity is stable for a profile, differs between profiles and stays within real values', async () => {
  const { nativeIdentityFor, nativeIdentityArgs, WINDOWS_GPUS } = await import('../server/browser-runtime/native-identity.js');
  assert.deepEqual(nativeIdentityFor('profile-a'), nativeIdentityFor('profile-a'));
  const many = Array.from({ length: 40 }, (_, i) => nativeIdentityFor('p' + i));
  assert.ok(new Set(many.map(x => JSON.stringify(x))).size > 10, 'profiles differ');
  for (const x of many) {
    assert.ok([4, 6, 8, 12, 16].includes(x.hardwareConcurrency));
    assert.ok([4, 8].includes(x.deviceMemory));
    assert.ok(WINDOWS_GPUS.some(([v, r]) => v === x.webglVendor && r === x.webglRenderer));
  }
  const args = nativeIdentityArgs(nativeIdentityFor('profile-a'));
  assert.equal(args.length, 4);
  assert.ok(args.every(a => a.startsWith('--azwah-')));
});

test('hardware identity setting: stored only when on, refused values rejected, launcher refuses a build without it', async () => {
  const { validateAdvancedSettings } = await import('../server/advanced-settings.js');
  assert.equal(validateAdvancedSettings({ experimental: { hardwareIdentity: 'prototype' } }).experimental.hardwareIdentity, 'prototype');
  assert.equal('hardwareIdentity' in validateAdvancedSettings({ experimental: { hardwareIdentity: 'off' } }).experimental, false);
  assert.throws(() => validateAdvancedSettings({ experimental: { hardwareIdentity: 'yes' } }));
  assert.match(launcher, /AZWAH_NATIVE_IDENTITY_UNSUPPORTED/);
  assert.match(launcher, /identityPatchSha256/);
});

test('AZWAH Chromium proxy profiles never send WebRTC UDP outside the proxy', () => {
  assert.match(launcher, /proxy \? chromiumPolicyArgs\(\{ mode: 'disable_non_proxied_udp' \}\)/);
  assert.match(launcher, /args\.push\(\.\.\.webrtcArgs\)/);
});

test('audio-screen patch: additions only, four known files, audio once per buffer, screen bounded', () => {
  const p = fs.readFileSync(new URL('../native-chromium/audio-screen.patch', import.meta.url), 'utf8');
  const files = [...p.matchAll(/^diff --git a\/(\S+) b\/\1\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, [
    'content/browser/renderer_host/render_process_host_impl.cc',
    'third_party/blink/renderer/core/frame/screen.cc',
    'third_party/blink/renderer/modules/webaudio/audio_buffer.cc',
    'third_party/blink/renderer/modules/webaudio/audio_buffer.h',
  ]);
  assert.deepEqual(p.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---')), []);
  assert.match(p, /\+  bool azwah_audio_noised_ = false;/);
  assert.match(p, /azwah_width >= 800 && azwah_width <= 7680/);
  assert.match(launcher, /AZWAH_NATIVE_AUDIO_UNSUPPORTED/);
});

test('gpu-fonts patch: known files, font list only for named families, WebGPU follows the identity', async () => {
  const p = fs.readFileSync(new URL('../native-chromium/gpu-fonts.patch', import.meta.url), 'utf8');
  const files = [...p.matchAll(/^diff --git a\/(\S+) b\/\1\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, [
    'content/browser/renderer_host/render_process_host_impl.cc',
    'third_party/blink/renderer/modules/webgpu/gpu_adapter_info.cc',
    'third_party/blink/renderer/platform/fonts/font_cache.cc',
  ]);
  const removed = p.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---'));
  assert.deepEqual(removed, ['-      power_preference_(power_preference) {}'], 'only the empty constructor body is replaced');
  assert.match(p, /creation_params\.Family\(\) != font_family_names::kSystemUi/);
  const { nativeIdentityFor, nativeIdentityArgs, WINDOWS_BASE_FONTS } = await import('../server/browser-runtime/native-identity.js');
  const id = nativeIdentityFor('fonts-profile');
  for (const font of WINDOWS_BASE_FONTS) assert.ok(id.fonts.includes(font), font);
  assert.ok(['nvidia', 'intel', 'amd'].includes(id.webgpuVendor));
  assert.ok(id.webglVendor.toLowerCase().includes(id.webgpuVendor), 'WebGPU and WebGL name the same vendor');
  const args = nativeIdentityArgs(id, { screen: true, gpuFonts: true });
  assert.ok(args.some(a => a.startsWith('--azwah-font-allowlist=arial,')));
  assert.equal(nativeIdentityArgs(id).length, 4, 'older builds get only the original four switches');
});

test('rects-webgl-ua patch: known files, ClientRects scaled, WebGL readback uses the canvas seed, client hints from switches', async () => {
  const p = fs.readFileSync(new URL('../native-chromium/rects-webgl-ua.patch', import.meta.url), 'utf8');
  const files = [...p.matchAll(/^diff --git a\/(\S+) b\/\1\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, [
    'components/embedder_support/user_agent_utils.cc',
    'content/browser/renderer_host/render_process_host_impl.cc',
    'third_party/blink/renderer/core/dom/element.cc',
    'third_party/blink/renderer/core/dom/range.cc',
    'third_party/blink/renderer/core/geometry/dom_rect_list.cc',
    'third_party/blink/renderer/modules/webgl/webgl_rendering_context_base.cc',
  ]);
  const removed = p.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---'));
  assert.equal(removed.length, 3, 'only the three rect return lines are replaced');
  assert.match(p, /\+      "azwah-rects-seed",/);
  assert.match(p, /HTMLCanvasElement::AzwahCanvasNoiseSeed\(Host\(\)->GetTopExecutionContext\(\)\)/);
  assert.match(p, /"azwah-ua-platform-version"/);
  const { nativeIdentityFor, nativeIdentityArgs } = await import('../server/browser-runtime/native-identity.js');
  const id = nativeIdentityFor('hints-profile');
  assert.ok(['10.0.0', '15.0.0', '19.0.0'].includes(id.platformVersion));
  const args = nativeIdentityArgs(id, { clientHints: true });
  assert.ok(args.includes(`--azwah-ua-platform-version=${id.platformVersion}`));
  assert.ok(args.includes('--azwah-ua-chrome-brand'));
  assert.match(launcher, /if \(canvasProtection && rectsUa\) args\.push\(`--azwah-rects-seed=/);
  assert.match(launcher, /!isPackaged\(\) && process\.env\.AZWAH_NATIVE_TEST_EXTRA_ARGS/, 'test-only switches never in a packaged app');
});

test('media/WebRTC patch: three known files, only four upstream lines replaced, switches reach renderers', async () => {
  const media = fs.readFileSync(new URL('../native-chromium/media-webrtc.patch', import.meta.url), 'utf8');
  assert.doesNotMatch(media, /\r/);
  const files = [...media.matchAll(/^diff --git a\/(\S+) b\/\1\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, [
    'content/browser/renderer_host/render_process_host_impl.cc',
    'third_party/blink/renderer/modules/mediastream/media_devices.cc',
    'third_party/blink/renderer/modules/peerconnection/rtc_peer_connection_handler.cc',
  ]);
  const removed = media.split('\n').filter(l => l.startsWith('-') && !l.startsWith('---'));
  assert.equal(removed.length, 4, 'only the four local-description and candidate call sites are replaced');
  for (const s of ['azwah-media-devices', 'azwah-media-seed', 'azwah-webrtc-public-ip']) assert.ok(media.includes(`+      "${s}",`), s);
  const added = media.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).join('\n');
  assert.doesNotMatch(added, /no-sandbox|NoSandbox|\bbrave\b/i);
  assert.match(added, /typ srflx/);
});

test('native identity: media counts are stable per profile, valid, and passed with the seed only when the build has the patch', async () => {
  const { nativeIdentityFor, nativeIdentityArgs } = await import('../server/browser-runtime/native-identity.js');
  const a = nativeIdentityFor('profile-a');
  assert.deepEqual(nativeIdentityFor('profile-a'), a);
  assert.match(a.mediaDevices, /^[0-4],[0-4],[0-4]$/);
  assert.ok(!nativeIdentityArgs(a).some(x => x.startsWith('--azwah-media')));
  const args = nativeIdentityArgs(a, { media: true, mediaSeed: 'ab12' });
  assert.ok(args.includes(`--azwah-media-devices=${a.mediaDevices}`) && args.includes('--azwah-media-seed=ab12'));
  assert.match(launcher, /mediaWebrtcPatchSha256/);
  assert.match(launcher, /--azwah-webrtc-public-ip=\$\{location\.ip\}/);
});

test('canvas noise sets a keyed low bit instead of flipping it, so reading a protected image again cannot undo or change it', () => {
  const c = fs.readFileSync(new URL('../native-chromium/canvas-noise.patch', import.meta.url), 'utf8');
  assert.doesNotMatch(c, /\^ 1u/, 'a flip (XOR) cancels itself when the protection is applied twice');
  assert.match(c, /keyed_bit/);
  assert.match(c, /\(bytes\[channel\] & 0xfeu\) \| keyed_bit/);
  // The same rule in JavaScript: applying it twice equals applying it once, which a flip does not satisfy.
  const keyed = (v, bit) => (v & 0xfe) | bit;
  for (let v = 0; v < 256; v++) for (const bit of [0, 1]) assert.equal(keyed(keyed(v, bit), bit), keyed(v, bit));
  assert.notEqual((5 ^ 1) ^ 1, 5 ^ 1);
});

test('ClientRects factor always moves a measured value by more than one float step, for every seed', () => {
  const patch = fs.readFileSync(new URL('../native-chromium/rects-webgl-ua.patch', import.meta.url), 'utf8');
  assert.equal((patch.match(/const double magnitude = 2e-7 \+ static_cast<double>\(\(hash >> 8\) % 1000u\) \* 1e-9;/g) || []).length, 3, 'all three copies');
  assert.doesNotMatch(patch, /hash % 2000u/, 'the old factor (about 6% of seeds left rects unchanged after float rounding, run 46438478834)');
  // The same arithmetic as the C++ (64-bit FNV-1a over the seed text, then the factor), on measured values like the live probe's.
  const factorFor = secret => {
    let hash = 1469598103934665603n;
    for (const byte of Buffer.from(secret)) hash = ((hash ^ BigInt(byte)) * 1099511628211n) & 0xffffffffffffffffn;
    const magnitude = 2e-7 + Number((hash >> 8n) % 1000n) * 1e-9;
    return (hash & 1n) ? 1 + magnitude : 1 - magnitude;
  };
  const values = [13.296875, 7.6875, 101.09375, 33.296875, 0.015625, 1024, 1919.5, 3.140625];
  const oldFactorUnchanged = secret => { let hash = 1469598103934665603n; for (const byte of Buffer.from(secret)) hash = ((hash ^ BigInt(byte)) * 1099511628211n) & 0xffffffffffffffffn; return 1 + (Number(hash % 2000n) - 999.5) * 1e-9; };
  let oldLeft = 0;
  for (let i = 0; i < 4000; i++) {
    const secret = 'seed-' + i + '-' + (i * 7919).toString(16);
    for (const v of values) {
      assert.notEqual(Math.fround(v * factorFor(secret)), v, `seed ${secret} leaves ${v} unchanged`);
      if (Math.fround(v * oldFactorUnchanged(secret)) === v) oldLeft++;
    }
  }
  assert.ok(oldLeft > 0, 'the old formula really did leave values unchanged for some seeds (this is what the test guards against)');
});

test('battery-speech patch: three files, additions only, switch-gated, launcher passes the switches only with the build feature', async () => {
  const b = fs.readFileSync(new URL('../native-chromium/battery-speech.patch', import.meta.url), 'utf8');
  assert.doesNotMatch(b, /\r/);
  const files = [...b.matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, [
    'content/browser/renderer_host/render_process_host_impl.cc',
    'third_party/blink/renderer/modules/battery/battery_manager.cc',
    'third_party/blink/renderer/modules/speech/speech_synthesis.cc']);
  assert.match(b, /\+\s*"azwah-battery",/);
  assert.match(b, /\+\s*"azwah-speech-voices",/);
  assert.doesNotMatch(b, /^\+.*\[[a-z_]+\]/m, 'no raw array subscripts (unsafe-buffer-usage)');
  const { nativeIdentityFor, nativeIdentityArgs } = await import('../server/browser-runtime/native-identity.js');
  const id = nativeIdentityFor('profile-a');
  assert.ok(!nativeIdentityArgs(id).some(x => x.startsWith('--azwah-battery')));
  const args = nativeIdentityArgs(id, { batterySpeech: true });
  assert.ok(args.includes('--azwah-battery=desktop') && args.some(x => x.startsWith('--azwah-speech-voices=Microsoft David,')));
  assert.match(launcher, /batterySpeechPatchSha256/);
});

test('workers patch: two files, worker site string equals the window schemeful site, convertToBlob is protected', () => {
  const w = fs.readFileSync(new URL('../native-chromium/workers.patch', import.meta.url), 'utf8');
  assert.doesNotMatch(w, /\r/);
  const files = [...w.matchAll(/^diff --git a\/(\S+) b\/\1\nindex [0-9a-f]{40}\.\.[0-9a-f]{40} 100644$/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, [
    'third_party/blink/renderer/core/html/canvas/html_canvas_element.cc',
    'third_party/blink/renderer/core/offscreencanvas/offscreen_canvas.cc',
  ]);
  const added = w.split('\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).join('\n');
  assert.match(added, /origin->Protocol\(\) \+ "\:\/\/" \+ host/);
  assert.match(added, /HTMLCanvasElement::AzwahApplyCanvasNoise\(\s*\+?\s*std::move\(image_bitmap\),/);
  assert.match(added, /html_canvas_element\.h/);
});

test('persistent fingerprint: seeds and identity are fixed per profile and generation, and differ across profiles and generations', async () => {
  const { nativeIdentityFor, noiseSeedsFor } = await import('../server/browser-runtime/native-identity.js');
  const a0 = noiseSeedsFor('profile-a');
  assert.deepEqual(noiseSeedsFor('profile-a'), a0, 'same profile, same seeds on every launch');
  assert.deepEqual(noiseSeedsFor('profile-a', 0), a0);
  for (const value of Object.values(a0)) assert.match(value, /^[0-9a-f]{32}$/);
  assert.equal(new Set(Object.values(a0)).size, 4, 'each surface has its own seed');
  assert.notDeepEqual(noiseSeedsFor('profile-b'), a0, 'profiles differ');
  const a1 = noiseSeedsFor('profile-a', 1);
  assert.notDeepEqual(a1, a0, 'a new generation gives new seeds');
  assert.deepEqual(noiseSeedsFor('profile-a', 1), a1, 'and they are just as stable');
  assert.deepEqual(noiseSeedsFor('profile-a', -3), a0, 'an invalid generation is generation 0');
  // Identity: generation 0 is exactly what profiles already had; later generations differ for most profiles.
  assert.deepEqual(nativeIdentityFor('profile-a'), nativeIdentityFor('profile-a', 0));
  const changed = Array.from({ length: 40 }, (_, i) => JSON.stringify(nativeIdentityFor('p' + i)) !== JSON.stringify(nativeIdentityFor('p' + i, 1))).filter(Boolean).length;
  assert.ok(changed >= 35, `a new generation changes the identity for nearly every profile (${changed}/40)`);
});

test('fingerprint generation is validated and stored only when above zero', async () => {
  const { validateAdvancedSettings } = await import('../server/advanced-settings.js');
  assert.equal(validateAdvancedSettings({ experimental: { seedEpoch: 3 } }).experimental.seedEpoch, 3);
  assert.equal('seedEpoch' in validateAdvancedSettings({ experimental: { seedEpoch: 0 } }).experimental, false);
  for (const bad of [-1, 1.5, 'x', 2_000_000]) assert.throws(() => validateAdvancedSettings({ experimental: { seedEpoch: bad } }), /seedEpoch/);
});

test('canvas noise picks the colour channel by meaning, so BGRA and RGBA read paths agree', async () => {
  const patch = (await import('node:fs')).readFileSync(new URL('../native-chromium/canvas-noise.patch', import.meta.url), 'utf8');
  assert.match(patch, /type == kBGRA_8888_SkColorType \? 2u - logical : logical/);
  assert.doesNotMatch(patch, /offset \+ static_cast<size_t>\(\(hash >> 8\) % 3u\)/);
});

test('generation 0 identities are unchanged; generation 1+ identities are internally consistent', async () => {
  const { nativeIdentityFor } = await import('../server/browser-runtime/native-identity.js');
  // Pinned: an existing profile keeps exactly the identity it had before the consistency engine.
  assert.equal(nativeIdentityFor('existing-profile').webglRenderer, nativeIdentityFor('existing-profile', 0).webglRenderer);
  const seen = new Set();
  for (let i = 0; i < 2000; i += 1) {
    const id = nativeIdentityFor(`profile-${i}`, 1 + (i % 3));
    seen.add(id.webglRenderer);
    assert.doesNotMatch(id.webglRenderer, /UHD Graphics 620|Iris|Radeon\(TM\) Graphics/, 'desktop GPUs only');
    if (id.platformVersion === '10.0.0') assert.ok(!id.fonts.includes('segoe ui variable'), 'no Windows 11 font on Windows 10');
    if (id.hardwareConcurrency >= 6) assert.equal(id.deviceMemory, 8);
    assert.equal(id.webgpuVendor, /\((NVIDIA|Intel|AMD)\)/.exec(id.webglVendor)[1].toLowerCase());
    assert.doesNotMatch(id.screen, /^(1366x768|1536x864|1440x900)$/);
    assert.deepEqual(nativeIdentityFor(`profile-${i}`, 1 + (i % 3)), id, 'stable per profile and generation');
  }
  assert.equal(seen.size, 7);
});
