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

const finalDirName = 'Kimi小蓝球桌宠';
const bundleDir = path.join(outDir, '_bundle');
const bundlePkg = path.join(bundleDir, finalDirName);
fs.rmSync(bundleDir, { recursive: true, force: true });
fs.mkdirSync(bundlePkg, { recursive: true });
fs.renameSync(unpacked, path.join(bundlePkg, 'app'));

// Root launcher is a separate tiny native GUI EXE (with blue-ball icon); Electron EXE untouched.
const launcherPrebuilt = path.join(root, 'native-launcher', 'launcher-win-x64.exe');
if (!fs.existsSync(launcherPrebuilt)) throw new Error('Prebuilt launcher missing: native-launcher/launcher-win-x64.exe');
fs.copyFileSync(launcherPrebuilt, path.join(bundlePkg, 'Kimi小蓝球桌宠.exe'));
fs.copyFileSync(path.join(root, '使用说明-Readme.txt'), path.join(bundlePkg, '使用说明-Readme.txt'));
fs.copyFileSync(path.join(root, 'assets/创建桌面快捷方式.bat'), path.join(bundlePkg, '创建桌面快捷方式.bat'));

// Enforce clean root invariant: 3 user-facing files + 1 app/ folder, nothing else at top level.
const rootEntries = fs.readdirSync(bundlePkg).sort();
const expectedRoot = ['Kimi小蓝球桌宠.exe', 'app', '使用说明-Readme.txt', '创建桌面快捷方式.bat'].sort();
if (JSON.stringify(rootEntries) !== JSON.stringify(expectedRoot)) {
  throw new Error(`Unexpected bundle root entries: ${rootEntries.join(', ')}`);
}

const zipPath = path.join(outDir, 'Kimi小蓝球桌宠-Win11-x64.zip');
fs.rmSync(zipPath, { force: true });

await new Promise((resolve, reject) => {
  const output = fs.createWriteStream(zipPath);
  const archive = archiver('zip', { zlib: { level: 9 } });
  output.on('close', resolve);
  output.on('error', reject);
  archive.on('error', reject);
  archive.pipe(output);
  archive.directory(bundleDir, false);
  archive.finalize();
});

fs.rmSync(packagerOut, { recursive: true, force: true });
fs.rmSync(bundleDir, { recursive: true, force: true });
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
console.log(`ZIP: ${zipPath}`);
console.log(`SHA256: ${sha256}`);
