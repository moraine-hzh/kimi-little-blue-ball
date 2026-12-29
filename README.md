# Kimi 小蓝球桌宠 — 个人非官方 Windows 11 桌面宠物 | Kimi Little Blue Ball

> **非官方声明**：个人非官方作品，与月之暗面（Moonshot AI）无官方背书、赞助或关联。
> **Unofficial notice**: Fan-made project, not endorsed by, sponsored by, or affiliated with Moonshot AI.

![Kimi Little Blue Ball preview](docs/preview.gif)

## 中文版说明（中文用户请看这里）

个人非官方桌面宠物，与月之暗面（Moonshot AI）无官方背书、赞助或关联。蓝球动画来自 MoonshotAI 开源仓库 `kimi-code` 的 `kimi_avatar_default.riv`（MIT），未改色、未拉伸、未改结构；Electron 本体 EXE 的 PE 资源和图标未改动（只改文件名），根目录蓝球图标 EXE 是独立的原生 C 启动器。

### 下载与压缩包选择
- **下载地址**：[GitHub Releases 最新版](https://github.com/moraine-hzh/kimi-little-blue-ball/releases/latest)。
- 每次发布提供两种 zip（功能和设置完全通用，任选其一）：
  - `KimiLittleBlueBall-Win11-x64-vX.Y.Z.zip`：根目录为 `KimiLittleBlueBall.exe`、`README.txt`（中英说明）、`CreateShortcut.bat` 和 `app/`。**整个压缩包内全部是纯英文/ASCII 路径**，任何系统或解压工具都不会出现中文文件名乱码，海外用户首选。
  - `KimiChinese-Win11-x64-vX.Y.Z.zip`：外层 zip 名纯英文（避免 GitHub 把中文附件名改成点号），压缩包内根目录为中文 `Kimi小蓝球桌宠.exe`、`使用说明-Readme.txt`、`创建桌面快捷方式.bat` 和 `app/`。
- 每次发布附 `SHA256SUMS.txt`（或由 CI 自动写入正文）用于核对下载完整性。

### 安装运行与快捷键
1. 先在旧版托盘右键彻底「退出小蓝球」，把新 zip 解压到一个**全新的空文件夹**（不要覆盖旧目录，保持 `app/` 与根启动器在一起，不要单独拷走启动器）。
2. 双击根目录启动器 EXE（英文包是 `KimiLittleBlueBall.exe`，中文包是 `Kimi小蓝球桌宠.exe`）。未签名遇到 SmartScreen 点「更多信息」→「仍要运行」，或从源码自行打包。
3. **切换中英文**：菜单底部 `语言 Language` 一键切换并永久记忆。首次无设置时中文系统默认中文、其他语言系统默认英文。手动切换一次后即使系统语言改变也始终以你的选择为准。
- 快捷键：`Ctrl+Shift+K` 关闭鼠标穿透；`Ctrl+Shift+H` 显示/隐藏；窗口聚焦时 `Space` 跳跃、`Esc` 收起气泡。

### 主要功能
- **官方原版动画**：本地用 `@rive-app/canvas` 2.61 渲染 `kimi_avatar_default.riv`，运行时本地打包不会自动升级漂移。
- **互动与桌面表现**：摸头、戳身体、双击跳跃撒粒子、`SetWindowPos` 平滑拖拽与惯性、滚轮 64～440 缩放、视线跟随、分阶段不耐烦/生气/消气、跟随显示器刷新率的追光标、空闲 30fps / 活跃满帧省电调度。
- **双语台词库**：中文原版 528 句保留；独立英文短句库 4 风格（`Gentle` / `Co-worker` / `Study Buddy` / `Sassy`）共 264 句（单句 ≤33 字符气泡完整显示）；支持 16 分类自定义台词（每句 ≤48 字符，emoji 安全截断）。
- **蓝球工位（Kimi Code）**：官方 9 类 Hooks 状态联动 + 只读套餐额度胶囊。

### 安全与隐私明细
- **Hook 不阻塞、不外传内容**：只增删含 `--kimi-ball-pet-hook` 标记的项（改前备份、不动你原有配置），脚本空 stdout/stderr、退出码恒 0、200ms 硬退出，只向 `127.0.0.1` 本机 UDP 发送 **9 个白名单字段**（字符串截断至 80 字符）：`notification_type`、`finish_reason`、`stop_hook_active`、`severity`、`is_steer`、`session_id`（会话 UUID，非聊天内容）、`hook_event_name`、`reason`、`tool_name`（仅工具名不含命令参数）。绝不外传 `prompt`、`response_text`、`session_title` 或工具命令内容。
- **额度读取边界**：只读凭据 `access_token` 和 `expires_at`（只读检查注销状态），绝不读/用 `refresh_token`，绝不写凭据文件或在 `.kimi-code` 建文件；若 `.kimi-code/device_id` 已存在会**只读复用**作为 `X-Msh-Device-Id` 请求头发给官方接口保持限流桶一致（绝不写该文件）。只请求 `api.kimi.com` / `api.kimi.ai` 官方 `/usages`，拒绝重定向，非官方自定义地址不发令牌，过期令牌不发网络请求，本地只缓存非敏感百分比与时间（429 退避 60s、网络错误退避 20s、手动 3s 冷却）。
- **测试隔离与运行健壮性**：测试 IPC 仅在 `KIMI_PET_TEST=1` 注册，preload 仅测试模式暴露测试桥，`test-actions.js` 不进入正式包 `app.asar`（构建时自动断言）；日志超 2MB 自动轮转为 `pet.log.old`；渲染异常崩溃（非主动退出/手动结束）限频自动恢复（每分钟最多 2 次）。

### 构建、测试、依赖与启动器复现
```bash
npm ci
npm run test:unit
npm start
# Linux Xvfb 下跑完整 Electron GUI 端到端测试（CI 自动运行）：
xvfb-run -a -s "-screen 0 1600x1000x24 -ac" npm run test:e2e
# 打包 Windows x64 两个 zip + SHA256SUMS.txt + RELEASE_BODY.md：
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node scripts/build-windows.mjs
```
- **Koffi 3.6.0**：在 `package.json` 声明版本（供 lockfile 与 Dependabot 追踪），预编译文件 vendor 在 `native-runtime/node_modules`（单测强制校验两处版本一致，升级时需同步 vendor）；Windows 打包自动剔除 Linux 版 Koffi，只发 Windows 二进制。依赖由 `package-lock.json` 锁定，请用 `npm ci`。
- **CI 工作流**：`.github/workflows/ci.yml` 每次 push/PR 自动跑双平台单测与 Linux E2E；`release.yml` 推送 `v*` 标签（必须与版本号一致）自动测试、打包、写哈希并发 Release。另有 `SECURITY.md`、Dependabot 与 Issue 模板。
- **原生启动器可复现构建**：`native-launcher/launcher-win-x64.exe`（126,976 字节）用 **Zig 0.17.1** 编译，预编译 SHA-256 为 `49342273633614b7891ad7eaeb3d088e852fa4340b40e11c89f81349aca01589`。同版本 Zig 连续构建已实测字节级完全一致。重建方式（在 `native-launcher/` 目录下执行，或设 `ZIG=/path/to/zig`）：
  ```bash
  ZIG=/path/to/zig-0.17.1/zig bash native-launcher/build.sh
  # 等价直接命令：
  zig cc -target x86_64-windows-gnu -municode -O2 -s -static \
    launcher.c icon.rc -Wl,--subsystem,windows \
    -o launcher-win-x64.exe -luser32 -lkernel32
  ```

### 许可与非官方声明
- 本项目代码：MIT 许可（见 `LICENSE`）。蓝球素材来自 `MoonshotAI/kimi-code`（© Moonshot AI，MIT，全文见 `LICENSE-MoonshotAI.txt` 与 `THIRD_PARTY_NOTICES.md`）。Kimi 相关名称与商标归权利人所有。二次发布或转载时请保留非官方声明与许可文件。详细中文用户说明见 `使用说明-Readme.txt`（上中文、下英文）。

---

## English Version (Detailed Guide)

## Downloads (two layouts, same app)

Every release provides two zip variants plus `SHA256SUMS.txt` (and CI-built releases also carry auto-generated checksums in the release notes):

| Variant | Root layout | Best for |
| --- | --- | --- |
| `KimiLittleBlueBall-Win11-x64-vX.Y.Z.zip` | `KimiLittleBlueBall.exe`, `README.txt` (bilingual guide), `CreateShortcut.bat`, `app/` | **International users** — **100% ASCII file paths** inside the entire zip, so no extractor or shortcut can garble non-ASCII names |
| `KimiChinese-Win11-x64-vX.Y.Z.zip` (ASCII outer name for GitHub; Chinese inner root) | `Kimi小蓝球桌宠.exe`, `使用说明-Readme.txt`, `创建桌面快捷方式.bat`, `app/` | Chinese-friendly desktop names inside |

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
