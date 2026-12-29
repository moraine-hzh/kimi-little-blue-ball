import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packager = require('@electron/packager');
const archiver = require('archiver');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const outArgIndex = process.argv.indexOf('--out');
const outDir = outArgIndex >= 0 ? path.resolve(process.argv[outArgIndex + 1]) : path.join(root, 'dist');
const packagerOut = path.join(outDir, '_packager');

fs.rmSync(packagerOut, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const electronVersion = pkg.devDependencies.electron;
if (process.env.GITHUB_REF_NAME && /^v/.test(process.env.GITHUB_REF_NAME) && process.env.GITHUB_REF_NAME !== `v${pkg.version}`) {
  throw new Error(`Release tag ${process.env.GITHUB_REF_NAME} does not match package.json version ${pkg.version}`);
}
console.log(`Packaging Windows x64 with Electron ${electronVersion}...`);

await packager({
  dir: root,
  out: packagerOut,
  name: 'KimiBallPet',
  executableName: 'KimiBallPet',
  platform: 'win32',
  arch: 'x64',
  version: electronVersion,
  overwrite: true,
  asar: true,
  prune: false,
  icon: undefined,
  // Koffi loads native .node addons; native-runtime must live outside app.asar.
  extraResource: [path.join(root, 'native-runtime')],
  ignore: [
    /^\/node_modules($|\/)/,
    /^\/native-runtime($|\/)/,
    /^\/native-launcher($|\/)/,
    /^\/dist($|\/)/,
    /^\/build($|\/)/,
    /^\/scripts($|\/)/,
    /^\/test($|\/)/,
    /^\/\.git($|\/)/,
    /^\/\.gitignore$/,
    /^\/启动调试\.bat$/,
    /^\/一键打包Windows\.bat$/,
    /^\/README\.md$/,
    /^\/使用说明-Readme\.txt$/,
    /^\/SECURITY\.md$/,
    /^\/docs($|\/)/,
    /^\/\.github($|\/)/,
    /^\/src\/main\/test-actions\.js$/,
    /^\/assets\/CreateShortcutEnglish\.bat$/,
  ],
  download: process.env.ELECTRON_MIRROR ? { mirror: process.env.ELECTRON_MIRROR } : undefined,
});

const unpacked = path.join(packagerOut, 'KimiBallPet-win32-x64');
// Keep only the Windows x64 prebuilt addon in the Windows package.
fs.rmSync(path.join(unpacked, 'resources', 'native-runtime', 'node_modules', '@koromix', 'koffi-linux-x64'), { recursive: true, force: true });
for (const libFile of ['koffi.lib']) {
  fs.rmSync(path.join(unpacked, 'resources', 'native-runtime', 'node_modules', '@koromix', 'koffi-win32-x64', 'win32_x64', libFile), { force: true });
}
// Advanced slimming (v2.1.7):
// 1) Keep only zh-CN and en-US locales (pet UI supports 中文 & English; Chromium falls back to en-US).
// 2) Remove WebGPU/Dawn D3D shader compilers dxcompiler.dll + dxil.dll (we render via Rive 2D Canvas,
//    desktop compositor uses d3dcompiler_47.dll which is kept). SwiftShader/Vulkan & EGL/GLES kept.
const localesDir = path.join(unpacked, 'locales');
const keepLocales = new Set(['en-US.pak', 'zh-CN.pak']);
for (const f of fs.readdirSync(localesDir)) {
  if (f.toLowerCase().endsWith('.pak') && !keepLocales.has(f)) {
    fs.rmSync(path.join(localesDir, f), { force: true });
  }
}
for (const webgpuDll of ['dxcompiler.dll', 'dxil.dll']) {
  fs.rmSync(path.join(unpacked, webgpuDll), { force: true });
}
const remainLocales = fs.readdirSync(localesDir).filter((f) => f.endsWith('.pak')).sort();
if (JSON.stringify(remainLocales) !== JSON.stringify(['en-US.pak', 'zh-CN.pak'])) {
  throw new Error(`Unexpected remaining locales: ${remainLocales.join(', ')}`);
}
for (const required of ['d3dcompiler_47.dll', 'libEGL.dll', 'libGLESv2.dll', 'vk_swiftshader.dll', 'icudtl.dat', 'resources.pak']) {
  if (!fs.existsSync(path.join(unpacked, required))) throw new Error(`Required Electron runtime file missing: ${required}`);
}
if (fs.existsSync(path.join(unpacked, 'dxcompiler.dll')) || fs.existsSync(path.join(unpacked, 'dxil.dll'))) {
  throw new Error('WebGPU shader DLLs still present');
}
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(unpacked, 'LICENSE-本项目代码.txt'));
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(unpacked, 'LICENSE-Project.txt'));
fs.copyFileSync(path.join(root, 'assets/icon.ico'), path.join(unpacked, 'app.ico'));
const exePath = path.join(unpacked, 'Kimi小蓝球桌宠.exe');
fs.renameSync(path.join(unpacked, 'KimiBallPet.exe'), exePath);

// All Electron runtime files stay TOGETHER inside the single `app/` subfolder.
// Electron locates its DLLs/locales/resources relative to its own EXE directory, so
// moving the whole folder intact preserves runtime behavior 100%.
fs.copyFileSync(path.join(root, 'assets/icon.ico'), path.join(unpacked, '小蓝球图标.ico'));
fs.copyFileSync(path.join(root, 'LICENSE-MoonshotAI.txt'), path.join(unpacked, 'LICENSE-MoonshotAI.txt'));
fs.copyFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(unpacked, 'THIRD_PARTY_NOTICES.md'));
fs.copyFileSync(path.join(root, 'README.md'), path.join(unpacked, 'README.md')); // bilingual README alongside licenses
fs.copyFileSync(path.join(root, 'assets/CreateShortcut.ps1'), path.join(unpacked, 'CreateShortcut.ps1'));

// Verify production app.asar never includes the test-only action module or CI/test docs.
const requireFromPackager = createRequire(require.resolve('@electron/packager'));
const asar = requireFromPackager('@electron/asar');
const packedAsar = path.join(unpacked, 'resources', 'app.asar');
const asarFiles = asar.listPackage(packedAsar);
if (asarFiles.some((f) => f.includes('test-actions') || f.startsWith('/node_modules/') || f.startsWith('/.github/'))) {
  throw new Error(`Forbidden entry inside production app.asar: ${asarFiles.filter((f) => f.includes('test-actions') || f.startsWith('/node_modules/'))}`);
}

function assertRootInvariant(bundlePkg, expectedRoot) {
  const rootEntries = fs.readdirSync(bundlePkg).sort();
  const expected = [...expectedRoot].sort();
  if (JSON.stringify(rootEntries) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected bundle root entries: ${rootEntries.join(', ')}`);
  }
}

function listAllFiles(dir, base = dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listAllFiles(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out;
}

function assertAllAsciiPaths(dir, label) {
  const nonAscii = listAllFiles(dir).filter((rel) => /[^\x20-\x7E]/.test(rel));
  if (nonAscii.length) throw new Error(`${label} contains non-ASCII paths: ${nonAscii.slice(0, 5).join(', ')}`);
}

function zipFolder(bundleDir, zipPath) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });
    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(bundleDir, false);
    archive.finalize();
  });
}

const sha256File = (filePath) => crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
const launcherPrebuilt = path.join(root, 'native-launcher', 'launcher-win-x64.exe');
if (!fs.existsSync(launcherPrebuilt)) throw new Error('Prebuilt launcher missing: native-launcher/launcher-win-x64.exe');

const stagingRoot = path.join(outDir, '_staging');
fs.rmSync(stagingRoot, { recursive: true, force: true });
const zhBundle = path.join(stagingRoot, 'zh', 'Kimi小蓝球桌宠');
const enBundle = path.join(stagingRoot, 'en', 'KimiLittleBlueBall');
fs.mkdirSync(zhBundle, { recursive: true });
fs.mkdirSync(enBundle, { recursive: true });

// 1) Chinese-friendly bundle (root Chinese EXE + bilingual guide)
fs.cpSync(unpacked, path.join(zhBundle, 'app'), { recursive: true });
fs.copyFileSync(launcherPrebuilt, path.join(zhBundle, 'Kimi小蓝球桌宠.exe'));
fs.copyFileSync(path.join(root, '使用说明-Readme.txt'), path.join(zhBundle, '使用说明-Readme.txt'));
fs.copyFileSync(path.join(root, 'assets/创建桌面快捷方式.bat'), path.join(zhBundle, '创建桌面快捷方式.bat'));
assertRootInvariant(zhBundle, ['Kimi小蓝球桌宠.exe', 'app', '使用说明-Readme.txt', '创建桌面快捷方式.bat']);

// 2) International bundle: 100% ASCII paths everywhere inside the zip (no filename garbling on any OS)
fs.cpSync(unpacked, path.join(enBundle, 'app'), { recursive: true });
fs.renameSync(path.join(enBundle, 'app', 'Kimi小蓝球桌宠.exe'), path.join(enBundle, 'app', 'KimiLittleBlueBall.exe'));
fs.rmSync(path.join(enBundle, 'app', '小蓝球图标.ico'), { force: true });
fs.rmSync(path.join(enBundle, 'app', 'LICENSE-本项目代码.txt'), { force: true });
fs.copyFileSync(launcherPrebuilt, path.join(enBundle, 'KimiLittleBlueBall.exe'));
fs.copyFileSync(path.join(root, '使用说明-Readme.txt'), path.join(enBundle, 'README.txt'));
fs.copyFileSync(path.join(root, 'assets/CreateShortcutEnglish.bat'), path.join(enBundle, 'CreateShortcut.bat'));
assertRootInvariant(enBundle, ['KimiLittleBlueBall.exe', 'README.txt', 'CreateShortcut.bat', 'app']);
assertAllAsciiPaths(enBundle, 'English bundle');

const zipEnPath = path.join(outDir, `KimiLittleBlueBall-Win11-x64-v${pkg.version}.zip`);
// Outer zip name MUST be pure ASCII: GitHub Releases rewrites non-ASCII asset filenames (e.g. to "Kimi.-...").
// Inside the zip the Chinese root folder and launcher names are preserved unchanged.
const zipZhPath = path.join(outDir, `KimiChinese-Win11-x64-v${pkg.version}.zip`);
fs.rmSync(zipEnPath, { force: true });
fs.rmSync(zipZhPath, { force: true });
await zipFolder(path.join(stagingRoot, 'en'), zipEnPath);
await zipFolder(path.join(stagingRoot, 'zh'), zipZhPath);

const sums = [
  `${sha256File(zipEnPath)}  ${path.basename(zipEnPath)}`,
  `${sha256File(zipZhPath)}  ${path.basename(zipZhPath)}`,
];
const sumsPath = path.join(outDir, 'SHA256SUMS.txt');
fs.writeFileSync(sumsPath, sums.join('\n') + '\n', 'utf8');

const releaseBody = [
  `# Kimi 小蓝球桌宠 v${pkg.version}（个人非官方 Windows 11 桌宠）`,
  '',
  '个人非官方作品，使用 MoonshotAI 官方蓝球动画 \`kimi_avatar_default.riv\`（MIT）。**与月之暗面（Moonshot AI）无官方背书、赞助或关联。**',
  '',
  '## 下载哪个 zip',
  `- **国际纯路径版（海外首选）** — \`KimiLittleBlueBall-Win11-x64-v${pkg.version}.zip\`：压缩包内部全部是纯英文/ASCII 路径，任何系统解压都不乱码。`,
  `- **中文友好版** — \`KimiChinese-Win11-x64-v${pkg.version}.zip\`：外层 zip 名用纯英文是因为 GitHub 会自动把非英文附件名改成点号；解压后内部仍是中文目录和 \`Kimi小蓝球桌宠.exe\` 启动器，内容与英文包完全通用。`,
  '',
  '---',
  '',
  '## English Version',
  '',
  'Unofficial fan project using the official \`kimi_avatar_default.riv\` from \`MoonshotAI/kimi-code\` (MIT). **Not endorsed by, sponsored by, or affiliated with Moonshot AI.**',
  '',
  '### Downloads',
  `- **International (recommended overseas)** — \`KimiLittleBlueBall-Win11-x64-v${pkg.version}.zip\`: **100% ASCII file paths** inside the zip. Root contains \`KimiLittleBlueBall.exe\`, \`README.txt\` (bilingual guide), \`CreateShortcut.bat\`, and \`app/\`.`,
  `- **Chinese-friendly** — \`KimiChinese-Win11-x64-v${pkg.version}.zip\`: ASCII outer filename (GitHub renames non-ASCII asset names); inside the zip the Chinese folder and \`Kimi小蓝球桌宠.exe\` launcher are unchanged.`,
  '',
  '## Quick Start',
  '1. Fully exit any older pet from its tray menu first.',
  '2. Extract the zip into a **brand-new empty folder** (keep \`app/\` together with the root launcher).',
  '3. Double-click the launcher EXE at the root. Unsigned personal build: on SmartScreen click **More info → Run anyway** after checking the SHA-256 below.',
  '',
  '## SHA-256 Checksums',
  '```text',
  ...sums,
  '```',
  '',
  'License: MIT for project code; blue ball asset © Moonshot AI under MIT (all license files inside \`app/\`).',
  '',
].join('\n');
fs.writeFileSync(path.join(outDir, 'RELEASE_BODY.md'), releaseBody, 'utf8');

fs.rmSync(packagerOut, { recursive: true, force: true });
fs.rmSync(stagingRoot, { recursive: true, force: true });

console.log(`ZIP (international, 100% ASCII paths): ${zipEnPath}`);
console.log(`ZIP (Chinese-friendly): ${zipZhPath}`);
console.log(`Production asar verified without test-actions / CI files (${asarFiles.length} entries).`);
console.log('SHA256SUMS:\n' + sums.join('\n'));
