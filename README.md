# Kimi Little Blue Ball — Unofficial Windows 11 Desktop Pet

> **Unofficial fan project.** Not endorsed by, sponsored by, or affiliated with Moonshot AI (月之暗面).
> The blue ball animation asset comes from MoonshotAI's open-source [`kimi-code`](https://github.com/MoonshotAI/kimi-code) repository (MIT License). This project is free, open source, and unofficial.

![Kimi Little Blue Ball preview](docs/preview.gif)

A tiny blue companion that lives on your Windows 11 desktop, built with Electron, Rive Canvas (`@rive-app/canvas` 2.61), and native Win32 window positioning. It also pairs with **Kimi Code** as a live status buddy with a read-only plan quota chip.

- **Download (Windows 11 x64)**: [Latest GitHub Release](https://github.com/moraine-hzh/kimi-little-blue-ball/releases/latest)
- **Language**: Full Chinese / English UI switch (menus, bubbles, About dialog, chips, work alerts, line packs).

## Features

- **Official animation asset, untouched visuals**: renders `kimi_avatar_default.riv` (`KimiAvator_homepage` state machine) locally. Never recolored, non-uniformly stretched, or structurally altered.
- **Natural desktop interactions**: head pats, body pokes, double-click particle jumps, native `SetWindowPos` smooth dragging with optional inertia, scroll-wheel resize (64–440 px), gaze following, and staged warning / angry / cool-down moods.
- **Cursor chase & roaming**: chases your mouse cursor with physics matched to your monitor's refresh rate (`Display.refreshRate`), optional free roaming, and smart idle/active frame scheduling (30 fps idle, full frame rate while active).
- **Chinese / English one-click switch**: switch from the bottom menu item (`语言 Language`). Includes the original 528 Chinese lines plus a separate **264 short-line English library** across 4 styles (`Gentle`, `Co-worker`, `Study Buddy`, `Sassy`), and supports custom lines.
- **Themes**: Moonlit (月之亮面) and Dark Side (月之暗面), with optional Windows 11 light/dark sync.
- **Blue Ball Desk (Kimi Code integration)**: official hooks for status (working / done / permission needed / failure) plus a read-only `/usages` quota chip. **Privacy-first**: hook scripts exit 0 within 200 ms with empty stdout/stderr, never block Kimi Code, and never send prompt text, model replies, session titles, or tool commands anywhere. The quota reader never reads or uses `refresh_token`, never writes credential files, and only queries official `api.kimi.com` / `api.kimi.ai` endpoints (refuses redirects and custom base URLs).

## Install & Run (from GitHub Releases)

1. Open the [Releases](https://github.com/moraine-hzh/kimi-little-blue-ball/releases/latest) page and download `KimiLittleBlueBall-Win11-x64-v2.2.3.zip` (or the Chinese-named zip — they contain the same app).
2. **Fully quit any older version** from the tray menu, then extract the new zip into a **brand-new empty folder**. Do not overwrite an old folder.
3. Top-level layout (4 clean items):
   - `Kimi小蓝球桌宠.exe` — double-click this tiny native launcher (has the blue-ball icon, no console window).
   - `使用说明-Readme.txt` — bilingual guide (Chinese on top, English below).
   - `创建桌面快捷方式.bat` — optional desktop shortcut creator.
   - `app/` — the complete Electron runtime and licenses (`app/LICENSE-MoonshotAI.txt`, `app/THIRD_PARTY_NOTICES.md`, `app/README.md`). Keep `app/` together with the root launcher.
4. **SmartScreen note**: builds are not code-signed. On first launch click **More info → Run anyway** (verify your download source / SHA-256 on the release page), or build it yourself from source below.
5. To switch language: right-click the ball → bottom item **`语言 Language: ...`** (Chinese ↔ English). Your choice is saved in `%APPDATA%\KimiBallPet\settings.json`. On the very first launch (no saved settings), Chinese systems start in Chinese and other systems start in English.

### Shortcuts
- `Ctrl+Shift+K` — exit click-through (recover mouse interaction)
- `Ctrl+Shift+H` — show / hide the pet
- `Space` — jump (when the pet window is focused); `Esc` — hide bubble

## Build & Test from Source

Requirements: Node.js 20.19.5+ (Node 22 LTS recommended) on Windows x64.

```bash
npm install
npm run test:unit
npm start
# Build Windows x64 zip into dist/ (mirror optional, helpful in CN):
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run pack:win
```

- Prebuilt Koffi 3.6.0 binaries are vendored in `native-runtime/node_modules` (outside `app.asar` via `extraResource`).
- The Electron executable's PE resources and icon are **not modified**. The blue-ball icon EXE at the bundle root is a separate tiny native C launcher (`native-launcher/launcher-win-x64.exe`).
- CI (`.github/workflows/ci.yml`) runs unit tests on Windows for every push.

## License & Attribution

- Original desktop pet code in this repository: **MIT License** (see `LICENSE`).
- Blue ball mascot Rive file (`kimi_avatar_default.riv`): from `MoonshotAI/kimi-code`, Copyright (c) Moonshot AI, MIT License. Full upstream license text is included in `LICENSE-MoonshotAI.txt` and `THIRD_PARTY_NOTICES.md`. Kimi names and trademarks belong to their respective owners; this project does not claim any official endorsement.
- Third-party runtime licenses (Rive, Koffi, etc.): see `THIRD_PARTY_NOTICES.md`.

---

## 中文版说明（中文用户请看这里）

个人非官方桌面宠物，与月之暗面（Moonshot AI）无官方背书、赞助或关联。蓝球形象与动画来自 MoonshotAI 开源仓库 `kimi-code` 的 `kimi_avatar_default.riv`（MIT），未改色、未拉伸、未改结构。

- **下载**：点上方 [Latest GitHub Release](https://github.com/moraine-hzh/kimi-little-blue-ball/releases/latest)，下载 zip 后先在旧版托盘彻底「退出小蓝球」，再解压到一个**全新的空文件夹**。
- **运行**：双击根目录带蓝球图标的 `Kimi小蓝球桌宠.exe`（根目录只有它、`使用说明-Readme.txt`、`创建桌面快捷方式.bat` 和 `app/` 文件夹四样，保持原样不要单独拆走启动器）。
- **SmartScreen 提示**：个人未签名程序首次运行可能弹提示，确认来源后点「更多信息」→「仍要运行」，也可以按上面的命令从源码自己打包。
- **切换中英文**：右键菜单底部的 `语言 Language` 一键切换，立即生效并自动记忆。中文原版 528 句保留；英文是单独写的 4 种风格共 264 句短台词，气泡内完整显示。也支持 16 个分类的自定义台词（每句最多 48 字符）。
- **蓝球工位（Kimi Code）**：菜单里一键开启官方 Hook 状态联动与额度胶囊；若 CLI 已开着需输入 `/reload`。Hook 不阻塞、不拦截，只传本机白名单状态字段，**绝不上传你的输入文字、模型回复或会话标题**；额度只读官方接口、绝不使用 `refresh_token`。
- **更多中文说明**：直接阅读压缩包根目录的 `使用说明-Readme.txt`（上中文、下英文）。

## License（许可声明）

- 本项目自有代码采用 MIT 许可（`LICENSE`）。蓝球动画素材来自 `MoonshotAI/kimi-code`（© Moonshot AI，MIT，全文见 `LICENSE-MoonshotAI.txt` 与 `THIRD_PARTY_NOTICES.md`）。若你在其他网站转载或二次发布，请保留非官方声明与这些许可文件。
