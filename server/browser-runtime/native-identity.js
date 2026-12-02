// Per-profile hardware and graphics identity for AZWAH Chromium (identity.patch). Values are realistic for a Windows
// desktop and derived from the profile id, so a profile keeps the same identity on every launch while different
// profiles differ. Only Windows desktop GPUs (Direct3D 11 through ANGLE, as Chrome on Windows reports them) are used,
// because the browser really runs on Windows.
import { createHash } from 'node:crypto';

export const WINDOWS_GPUS = Object.freeze([
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (Intel)', 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (Intel)', 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (Intel)', 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (AMD)', 'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ['Google Inc. (AMD)', 'ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)'],
].map(Object.freeze));
const CORES = Object.freeze([4, 6, 8, 8, 12, 16]);
// Common Windows desktop and laptop screens.
const SCREENS = Object.freeze(['1920x1080', '1920x1080', '1366x768', '1536x864', '2560x1440', '1600x900', '1440x900']);
const MEMORY = Object.freeze([4, 8, 8]);
// Client-hint Windows platform versions (10.0.0 is Windows 10; 13.0.0 and later are Windows 11 releases).
const PLATFORM_VERSIONS = Object.freeze(['10.0.0', '15.0.0', '19.0.0']);
// Fonts of a standard Windows 10/11 installation, plus common optional fonts (Office and others) of which each profile
// shows its own subset. Lower case, as the browser compares them.
export const WINDOWS_BASE_FONTS = Object.freeze(['arial', 'arial black', 'bahnschrift', 'calibri', 'cambria', 'cambria math',
  'candara', 'comic sans ms', 'consolas', 'constantia', 'corbel', 'courier new', 'ebrima', 'franklin gothic medium', 'gabriola',
  'gadugi', 'georgia', 'impact', 'ink free', 'javanese text', 'leelawadee ui', 'lucida console', 'lucida sans unicode',
  'malgun gothic', 'marlett', 'microsoft himalaya', 'microsoft jhenghei', 'microsoft new tai lue', 'microsoft phagspa',
  'microsoft sans serif', 'microsoft tai le', 'microsoft yahei', 'microsoft yi baiti', 'mingliu-extb', 'mongolian baiti',
  'ms gothic', 'mv boli', 'myanmar text', 'nirmala ui', 'palatino linotype', 'segoe mdl2 assets', 'segoe print', 'segoe script',
  'segoe ui', 'segoe ui emoji', 'segoe ui historic', 'segoe ui symbol', 'segoe ui variable', 'simsun', 'sitka', 'sylfaen',
  'symbol', 'tahoma', 'times new roman', 'trebuchet ms', 'verdana', 'webdings', 'wingdings', 'yu gothic']);
export const WINDOWS_OPTIONAL_FONTS = Object.freeze(['agency fb', 'algerian', 'book antiqua', 'bookman old style', 'bodoni mt',
  'broadway', 'calibri light', 'castellar', 'century', 'century gothic', 'garamond', 'gill sans mt', 'harrington',
  'lucida bright', 'lucida handwriting', 'monotype corsiva', 'onyx', 'papyrus', 'perpetua', 'rockwell', 'stencil', 'tw cen mt']);
// Typical desktop and laptop counts of microphones, cameras and speakers/headphones.
const MEDIA_COUNTS = Object.freeze(['1,1,1', '1,1,2', '2,1,1', '1,0,1', '2,1,2', '1,1,3'].map(String));
const GPU_FAMILY = { NVIDIA: ['nvidia', 'turing'], Intel: ['intel', 'gen-12lp'], AMD: ['amd', 'gcn-5'] };

// `epoch` is the profile's "fingerprint generation" (0 until the user asks for a new one). Generation 0 keeps the values
// profiles already have; a higher generation gives the profile a different, equally stable fingerprint.
const generation = epoch => (Number.isInteger(epoch) && epoch > 0 ? '\n' + epoch : '');

// Persistent per-profile noise seeds for canvas, ClientRects and audio. They are fixed for a profile (and generation), so a
// returning visitor sees the same fingerprint on every launch, as a real browser would; the browser still combines each
// seed with the site, so values differ between sites. Derived, never stored.
export function noiseSeedsFor(profileId, epoch = 0) {
  const seed = name => createHash('sha256').update(`azwah-noise-${name}\n${profileId}${generation(epoch)}`).digest('hex').slice(0, 32);
  return { canvas: seed('canvas'), rects: seed('rects'), audio: seed('audio'), media: seed('media') };
}

// Generation 0 keeps the identity existing profiles already have. From generation 1 on (new profiles, or after the user
// asks for a new fingerprint) the values are also consistent with each other: desktop-only GPUs with their own WebGPU
// architecture, desktop monitor sizes (the battery reports a desktop), memory that fits the core count, and no
// Windows 11-only font on a Windows 10 profile.
const CONSISTENT_GPUS = Object.freeze([
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'turing'],
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)', 'turing'],
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ampere'],
  ['Google Inc. (NVIDIA)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'turing'],
  ['Google Inc. (Intel)', 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'gen-9'],
  ['Google Inc. (Intel)', 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'gen-12lp'],
  ['Google Inc. (AMD)', 'ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)', 'gcn-4'],
].map(Object.freeze));
const DESKTOP_SCREENS = Object.freeze(['1920x1080', '1920x1080', '1920x1080', '2560x1440', '1680x1050', '1600x900', '1920x1200']);
// Desktop counts: a monitor's speakers or headphones, rarely a webcam.
const DESKTOP_MEDIA_COUNTS = Object.freeze(['1,0,1', '1,0,2', '1,1,1', '1,1,2', '2,0,2']);

export function nativeIdentityFor(profileId, epoch = 0) {
  const digest = createHash('sha256').update('azwah-native-identity\n' + String(profileId) + generation(epoch)).digest();
  const optional = WINDOWS_OPTIONAL_FONTS.filter((_, i) => digest[4 + (i % 24)] & (1 << (i % 8)));
  const platformVersion = PLATFORM_VERSIONS[digest[28] % PLATFORM_VERSIONS.length];
  if (Number.isInteger(epoch) && epoch > 0) {
    const [webglVendor, webglRenderer, webgpuArchitecture] = CONSISTENT_GPUS[digest[0] % CONSISTENT_GPUS.length];
    const hardwareConcurrency = CORES[digest[1] % CORES.length];
    const base = platformVersion === '10.0.0' ? WINDOWS_BASE_FONTS.filter(f => f !== 'segoe ui variable') : WINDOWS_BASE_FONTS;
    return { hardwareConcurrency, deviceMemory: hardwareConcurrency >= 6 ? 8 : [4, 8][digest[2] % 2], webglVendor, webglRenderer,
      screen: DESKTOP_SCREENS[digest[3] % DESKTOP_SCREENS.length], webgpuVendor: /\((NVIDIA|Intel|AMD)\)/.exec(webglVendor)[1].toLowerCase(),
      webgpuArchitecture, fonts: [...base, ...optional], platformVersion,
      mediaDevices: DESKTOP_MEDIA_COUNTS[digest[29] % DESKTOP_MEDIA_COUNTS.length] };
  }
  const [webglVendor, webglRenderer] = WINDOWS_GPUS[digest[0] % WINDOWS_GPUS.length];
  const family = /\((NVIDIA|Intel|AMD)\)/.exec(webglVendor)[1];
  return { hardwareConcurrency: CORES[digest[1] % CORES.length], deviceMemory: MEMORY[digest[2] % MEMORY.length], webglVendor, webglRenderer,
    screen: SCREENS[digest[3] % SCREENS.length], webgpuVendor: GPU_FAMILY[family][0], webgpuArchitecture: GPU_FAMILY[family][1],
    fonts: [...WINDOWS_BASE_FONTS, ...optional], platformVersion,
    mediaDevices: MEDIA_COUNTS[digest[29] % MEDIA_COUNTS.length] };
}

// Voices a standard Windows English (US) installation offers: the three Microsoft voices, and Google's network voices.
// Voices are only ever hidden, never invented; a profile whose computer has none of these keeps its own list.
export const STANDARD_SPEECH_VOICES = Object.freeze(['Microsoft David', 'Microsoft Zira', 'Microsoft Mark', 'Google']);

export function nativeIdentityArgs(identity, { screen = false, gpuFonts = false, clientHints = false, media = false, mediaSeed = '', batterySpeech = false } = {}) {
  return [
    // A plugged-in desktop (no battery information of this computer) and the standard speech voice list.
    ...(batterySpeech ? ['--azwah-battery=desktop', `--azwah-speech-voices=${STANDARD_SPEECH_VOICES.join(',')}`] : []),
    // Media device counts (microphones,cameras,speakers) and the seed of the identifiers of devices that are listed but absent.
    ...(media ? [`--azwah-media-devices=${identity.mediaDevices}`, `--azwah-media-seed=${mediaSeed}`] : []),
    ...(clientHints ? [`--azwah-ua-platform-version=${identity.platformVersion}`, '--azwah-ua-chrome-brand'] : []),
    ...(gpuFonts ? [`--azwah-font-allowlist=${identity.fonts.join(',')}`, `--azwah-webgpu-vendor=${identity.webgpuVendor}`,
      `--azwah-webgpu-architecture=${identity.webgpuArchitecture}`] : []),
    ...(screen && identity.screen ? [`--azwah-screen=${identity.screen}`] : []),
    `--azwah-hardware-concurrency=${identity.hardwareConcurrency}`,
    `--azwah-device-memory=${identity.deviceMemory}`,
    `--azwah-webgl-vendor=${identity.webglVendor}`,
    `--azwah-webgl-renderer=${identity.webglRenderer}`,
  ];
}
