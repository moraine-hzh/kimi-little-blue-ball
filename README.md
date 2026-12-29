# Kimi Little Blue Ball — Unofficial Windows 11 Desktop Pet

> **Unofficial fan project.** Not endorsed by, sponsored by, or affiliated with Moonshot AI (月之暗面).
> The blue ball animation asset (`kimi_avatar_default.riv`) comes from MoonshotAI's open-source [`kimi-code`](https://github.com/MoonshotAI/kimi-code) repository (MIT License). Free, open source, and unofficial.

![Kimi Little Blue Ball preview](docs/preview.gif)

A tiny blue companion on your Windows 11 desktop built with Electron, Rive Canvas (`@rive-app/canvas` 2.61), and native Win32 window positioning. It also pairs with **Kimi Code** as a status buddy with a read-only plan quota chip.

- **Download (Windows 11 x64)**: [Latest GitHub Release](https://github.com/moraine-hzh/kimi-little-blue-ball/releases/latest)
- **Interface languages**: Full Chinese / English switch (Chinese systems default to 中文 and other systems to English on a brand-new install; manual choice is saved forever).

## Downloads (two layouts, same app)

Every release provides two zip variants plus `SHA256SUMS.txt` (and CI-built releases also carry auto-generated checksums in the release notes):

| Variant | Root layout | Best for |
| --- | --- | --- |
| `KimiLittleBlueBall-Win11-x64-vX.Y.Z.zip` | `KimiLittleBlueBall.exe`, `README.txt` (bilingual guide), `CreateShortcut.bat`, `app/` | **International users** — **100% ASCII file paths** inside the entire zip, so no extractor or shortcut can garble non-ASCII names |
| `Kimi小蓝球桌宠-Win11-x64-vX.Y.Z.zip` | `Kimi小蓝球桌宠.exe`, `使用说明-Readme.txt`, `创建桌面快捷方式.bat`, `app/` | Chinese-friendly desktop names |

- `app/` inside the English zip uses `app/KimiLittleBlueBall.exe` and `app/app.ico` (pure ASCII paths); the Chinese zip uses `app/Kimi小蓝球桌宠.exe`. Both Electron EXEs are the **original unmodified Electron binary renamed only** (no PE/icon resource edits).
- The root launcher EXE is the **same prebuilt native launcher** in both zips; it auto-detects either child name inside `app/`.
- Settings, language choice, and custom lines live in `%APPDATA%\KimiBallPet\` and are shared across both layouts.

## Install & Run

1. Fully quit any older pet from its tray menu first.
2. Extract the zip into a **brand-new empty folder** (keep `app/` together with the root launcher; do not copy the launcher alone elsewhere).
3. Double-click the root launcher EXE (`KimiLittleBlueBall.exe` or `Kimi小蓝球桌宠.exe`).
4. **SmartScreen**: personal builds are not code-signed. Click **More info → Run anyway** after verifying your download source and SHA-256 checksum, or build it yourself from source.
5. Switch UI language anytime from the bottom right-click menu item **`语言 Language: ...`** (saved in `%APPDATA%\KimiBallPet\settings.json`).

### Shortcuts
- `Ctrl+Shift+K` — exit click-through (recover mouse interaction)
- `Ctrl+Shift+H` — show / hide the pet
- `Space` — jump (when pet window focused); `Esc` — hide bubble

## Features

- **Official Rive animation asset untouched**: `kimi_avatar_default.riv` (`KimiAvator_homepage` state machine) rendered locally with vendored `@rive-app/canvas` 2.61.0 (`src/renderer/vendor/rive-runtime.js` and `rive.wasm` — never auto-upgraded behind your back).
- **Playful & smooth**: head pats, body pokes, double-click particle jumps, native `SetWindowPos` dragging with optional inertia, wheel resize (64–440 px), gaze following, staged warning / angry / cool-down moods, cursor chase matched to monitor refresh rate (`Display.refreshRate`), idle/active frame throttle (30 fps idle / full frame rate when active).
- **Chinese & English line packs**: original 528 Chinese lines plus a separate 264 short-line English library (`Gentle`, `Co-worker`, `Study Buddy`, `Sassy`; max 33 characters per line), plus custom lines (up to 48 characters per line, emoji-safe trimming).
- **Blue Ball Desk (Kimi Code)**: official hooks for status (`SessionStart`, `UserPromptSubmit`, `Stop`, `StopFailure`, `Interrupt`, `PermissionRequest`, `PermissionResult`, `SessionEnd`, `SessionHeartbeat`) plus read-only plan quota chip.

## Security & Privacy Boundaries (exact details)

- **Hooks never block or leak content**: only marked `[[hooks]]` entries containing `--kimi-ball-pet-hook` are added/removed (config backed up first; user hooks and non-standard inline tables left untouched). Hook script has empty stdout/stderr, exit code 0, and a 200 ms hard exit. It sends local UDP packets to `127.0.0.1` (random port, `timingSafeEqual`-checked token).
- **Complete hook field whitelist** (strings sliced to max 80 chars): `notification_type`, `finish_reason`, `stop_hook_active`, `severity`, `is_steer`, `session_id` (session UUID, not content), `hook_event_name`, `reason`, `tool_name` (tool name only, never command arguments). `prompt`, `response_text`, and `session_title` are **never** forwarded.
- **Quota reader (`src/main/quota-reader.js`)**:
  - Reads `access_token` and `expires_at` (plus read-only `revoked_reason_code` check) from OAuth credential JSON. **Never reads or uses `refresh_token`**, never writes credential files, never creates files in `.kimi-code`.
  - **Also reads (if present, read-only)** `<kimi-code>/device_id` (1–128 bytes, format `[A-Za-z0-9-]{8,80}`) and sends it as header `X-Msh-Device-Id` so gateway rate-limit buckets match your Kimi Code device. It never creates this file and only sends it to official endpoints. Non-auth custom headers (never overriding Authorization/Host/framing headers) may be read from official environment settings.
  - Only queries `https://api.kimi.com/coding/v1/usages` or `https://api.kimi.ai/coding/v1/usages`; refuses redirects; rejects non-official base URLs (token never sent there); skips expired tokens without network requests; caches only non-sensitive percentages/reset times. Respects 429 (60 s) and network (20 s) backoffs plus 3 s manual cooldown.
- **Test isolation**: test-only IPC (`test:state`, `test:action`) is registered only when `KIMI_PET_TEST=1`, preload exposes `testAction`/`testState` only with the test flag, and `test-actions.js` (which holds test probes like arbitrary test URL fetch or bridge-token inspection) is **excluded from production `app.asar`** and asserted absent at build time.
- **Resilience**: `pet.log` rotates to `pet.log.old` when exceeding 2 MB; unexpected renderer crashes (`crashed` / `abnormal-exit` / `oom`, never clean exit or manual kill) auto-reload after 2 s, limited to at most 2 reloads per 60 seconds.

## Building, Testing, and Dependencies

Requirements: Node.js 20.19.5+ (Node 22 LTS recommended), npm. Dependencies are locked by `package-lock.json` (use `npm ci` for exact installs).

```bash
npm ci
npm run test:unit       # Pure Node unit tests (geometry, chase physics, Koffi, hooks TOML/UDP, atomic writes, quota reader, resilience, lockfile guards)
npm start               # Dev start (builds renderer via esbuild first)

# Electron GUI E2E on Linux under Xvfb (CI runs this on ubuntu-latest):
xvfb-run -a -s "-screen 0 1600x1000x24 -ac" npm run test:e2e

# Windows x64 packaging (outputs both zips + SHA256SUMS.txt + RELEASE_BODY.md into dist/):
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node scripts/build-windows.mjs
```

- **Koffi 3.6.0**: declared in `package.json` (so `package-lock.json` and Dependabot track it) and pre-vendored in `native-runtime/node_modules` for zero node-gyp builds outside `app.asar`. Unit tests assert `package.json` and vendored Koffi versions match; when bumping Koffi, sync `native-runtime/node_modules` as well. Windows packaging strips `koffi-linux-x64` so release bundles ship Windows binaries only.
- **CI workflows** (`.github/workflows/`): `ci.yml` runs unit tests on Ubuntu + Windows and full Electron E2E under Xvfb on every push/PR. `release.yml` triggers on tag push `v*` (tag must match `package.json` version), runs unit tests, builds both zips, writes SHA-256 checksums into release notes, and uploads all assets automatically to GitHub Releases.
- **Dependabot & templates**: `.github/dependabot.yml` checks npm (including Electron) and GitHub Actions weekly; `SECURITY.md` and `.github/ISSUE_TEMPLATE/` provide vulnerability reporting guidance and bug templates.

## Native launcher rebuild & verification (`native-launcher/`)

- The prebuilt `native-launcher/launcher-win-x64.exe` (126,976 bytes) is a tiny GUI-subsystem C program (`launcher.c`, `icon.rc`) compiled with **Zig 0.17.1**.
- Its SHA-256 is:
  `49342273633614b7891ad7eaeb3d088e852fa4340b40e11c89f81349aca01589`
- To rebuild with the same compiler version (`build.sh` uses `zig` on PATH or `$ZIG`):
  ```bash
  ZIG=/path/to/zig-0.17.1/zig bash native-launcher/build.sh
  ```
  Equivalent command:
  ```bash
  zig cc -target x86_64-windows-gnu -municode -O2 -s -static \
    native-launcher/launcher.c native-launcher/icon.rc -Wl,--subsystem,windows \
    -o native-launcher/launcher-win-x64.exe -luser32 -lkernel32
  ```
  (Run inside `native-launcher/` for relative paths.) With Zig **0.17.1** two consecutive builds were verified **byte-identical** (same SHA-256 above). The prebuilt binary is not code-signed; you can always compile it yourself or run the repo directly with Electron.

## License & Attribution

- Project code: **MIT License** (`LICENSE`).
- Blue ball Rive asset (`kimi_avatar_default.riv`): from `MoonshotAI/kimi-code`, Copyright (c) Moonshot AI, MIT License (`LICENSE-MoonshotAI.txt` and `THIRD_PARTY_NOTICES.md`). Kimi names and trademarks belong to their respective owners; no official endorsement is claimed.
- Third-party notices (Rive runtime MIT, Koffi MIT, etc.): `THIRD_PARTY_NOTICES.md`. Please keep these files and the non-official notice when redistributing.

---

## 中文版说明

个人非官方桌面宠物，与月之暗面（Moonshot AI）无官方背书、赞助或关联。蓝球动画来自 MoonshotAI 开源仓库 `kimi-code` 的 `kimi_avatar_default.riv`（MIT），蓝球未改色、未拉伸、未改结构；Electron 本体 EXE 的 PE 资源和图标未改动（只改文件名），根目录蓝球图标 EXE 是独立的原生 C 启动器。

- **下载**：打开 [GitHub Releases](https://github.com/moraine-hzh/kimi-little-blue-ball/releases/latest)。海外用户或担心中文文件名乱码选 `KimiLittleBlueBall-...zip`（压缩包内全部路径都是纯英文/ASCII，内含 `README.txt` 中英说明）；喜欢中文桌面名选 `Kimi小蓝球桌宠-...zip`（根目录 `Kimi小蓝球桌宠.exe` + `使用说明-Readme.txt`）。两包功能和内部数据完全通用。
- **运行**：先彻底退出旧版，再解压到全新空文件夹，双击根目录启动器 EXE。未签名遇到 SmartScreen 点「更多信息 → 仍要运行」，也可按上面命令自己从源码打包。
- **中英文切换**：菜单底部 `语言 Language` 一键切换并记忆。首次无设置时按系统语言默认（中文系统中文、其余英文）。中文 528 句原版 + 独立英文 264 短句（最长 33 字符），支持自定义台词（每句 ≤48 字符、emoji 不切半）。
- **安全与隐私明细**：Hook 只传本机 9 个白名单字段（字符串 ≤80 字符）：`notification_type, finish_reason, stop_hook_active, severity, is_steer, session_id, hook_event_name, reason, tool_name`，不传 prompt、回复正文或会话标题；Hook 脚本空输出、退出码 0、200ms 硬退出。额度读取除了读凭据 `access_token`/`expires_at`（只读检查注销态），还会在已存在时只读 `.kimi-code/device_id` 作为 `X-Msh-Device-Id` 请求头发给官方 `/usages` 接口以保持限流桶一致（绝不写该文件、绝不发非官方域名）；绝不使用 `refresh_token`。
- **测试与社区规范**：含 lockfile（`npm ci`）、单元测试与 Linux 下 Electron GUI E2E 测试（CI 自动跑），GitHub tag 推送自动构建打包发 Release 并自动写入 SHA-256；正式包不包含测试接口文件也不挂载测试 IPC。含 `SECURITY.md`（支持私密漏洞报告）、Dependabot、Issue 模板；日志超 2MB 自动轮转，渲染异常崩溃限频自动恢复。

更详细的用户说明见 `使用说明-Readme.txt`（上中文、下英文）。
