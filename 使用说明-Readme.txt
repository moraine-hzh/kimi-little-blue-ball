Kimi 小蓝球桌宠 2.2.4 使用说明  |  User Guide（个人非官方作品 / Unofficial Fan Project）
===========================================

【中文版】

一、运行与压缩包版本选择
1. 发布页同时提供两种 zip（内容与设置完全通用，任选其一）：
   - KimiLittleBlueBall-Win11-x64-v版本号.zip：纯英文路径骨架（压缩包内全部是 ASCII 文件名，任何系统/解压工具都不会乱码）。解压后顶层 4 项为 KimiLittleBlueBall.exe、README.txt（中英双语说明）、CreateShortcut.bat（创建英文桌面快捷方式）和 app\。
   - Kimi小蓝球桌宠-Win11-x64-v版本号.zip：中文友好骨架。解压后顶层 4 项为 Kimi小蓝球桌宠.exe、使用说明-Readme.txt（本说明）、创建桌面快捷方式.bat 和 app\。
   - app\ 文件夹里都是程序本体和许可文件（英文包内为 KimiLittleBlueBall.exe，中文包内为 Kimi小蓝球桌宠.exe，都是未修改 PE 的官方 Electron 只改文件名）。请保持整目录原样，不要单独把根目录启动器拷到别处运行。
2. 先在旧版托盘右键「退出小蓝球」，再把新 zip 解压到全新的空文件夹（不要直接覆盖旧目录）。
3. 未购买代码签名证书，首次若弹 Windows SmartScreen，确认来源后点「更多信息」→「仍要运行」；Release 说明里有官方构建的 SHA-256 可核对，也可以从源码自行打包。
4. 同一时刻只运行一只；彻底退出请用右键菜单或托盘菜单底部的「退出小蓝球 / Quit little blue ball」。若移动了解压目录，请在菜单里把「开机自动启动」关掉再开一次。

二、日常操作与快捷键
- 左键上半部分＝摸头；左键下半部分＝戳身体；双击＝跳跃撒粒子。连续快戳会经历预警 → 生气回怼 → 消气。
- 按住拖拽；滚轮调大小（64～440，预设无圆点、标题显示准确数值）；右键菜单/托盘菜单操作；双击托盘图标叫回桌面。
- 快捷键：Ctrl+Shift+K 关闭鼠标穿透并恢复；Ctrl+Shift+H 显示/隐藏；窗口聚焦时 Space 跳跃、Esc 收起气泡。

三、中英文界面切换
- 菜单底部「语言 Language」一键切换中文 / English，立即生效并记忆。首次无设置时中文系统默认中文、其他语言系统默认英文；手动切换后永久以你的选择为准。
- 中文 528 句保留；英文为 4 种短句风格（Gentle / Co-worker / Study Buddy / Sassy）共 264 句，单句 ≤33 字符，气泡完整不省略。日志超 2MB 会自动轮转为 pet.log.old，渲染异常崩溃会自动恢复。

四、自定义台词
- 菜单「台词风格 / Line style」→ 勾选「启用自定义台词」生效；「打开自定义台词文件」编辑保存后自动重载。
- `#` 为注释；`[分类名]` 不区分大小写；不写标题默认进 click；只有填了句子的分类覆盖内置，空分类用当前风格内置句。支持分类：pat, click, jump, double, idle, drag, warning, angry, recover, themeLight, themeDark, tiny, huge, workStart, workDone, workAlert。
- 每句最多 48 个字符（emoji 不会切出半个乱码），每类最多 120 句；中英文界面下自定义句都按原文显示。

五、蓝球工位（Kimi Code）与安全隐私边界
- 菜单「蓝球工位（Kimi Code）/ Blue Ball Desk」勾选开启；CLI 已开着请先输入 /reload。关闭会自动卸载本桌宠 Hook、关闭本地 UDP 端口并隐藏额度胶囊。非标准内联 hooks 表不改写。
- Hook 边界：只增删含 --kimi-ball-pet-hook 标记项（修改前自动备份，不动你原有 hooks 和配置）；脚本无 stdout/stderr、退出码恒为 0、200ms 硬退出，绝不阻塞 Kimi Code；仅向 127.0.0.1 本机 UDP 发送以下 9 个白名单字段（字符串最长 80 字符）：notification_type, finish_reason, stop_hook_active, severity, is_steer, session_id, hook_event_name, reason, tool_name。绝不外传 prompt（输入文字）、response_text（模型回复）、session_title（会话标题）或工具命令内容。
- 额度边界：只读凭据 access_token 与 expires_at（只读检查注销状态），绝不读/用 refresh_token，绝不写凭据文件或在 .kimi-code 建文件；若 .kimi-code/device_id 已存在会只读复用作为 X-Msh-Device-Id 请求头发给官方接口（保持与 Kimi Code 一致的限流桶），绝不写该文件。只请求 api.kimi.com / api.kimi.ai 官方 /usages 接口、拒绝重定向、非官方自定义地址不发令牌；过期令牌不发网络请求；本地只缓存非敏感百分比与更新时间。手动刷新 3 秒冷却、429 限流自动退避属正常现象。

六、非官方定位与许可声明
- 本桌宠为个人非官方作品，与月之暗面（Moonshot AI）无官方背书、赞助或关联。转载或公开发布请保留本声明与全部许可文件。
- 蓝球形象 kimi_avatar_default.riv 来自 MoonshotAI/kimi-code（MIT，© Moonshot AI），未改色、未拉伸、未改结构；许可原文见 app\LICENSE-MoonshotAI.txt。第三方声明见 app\THIRD_PARTY_NOTICES.md（Rive © Rive MIT、Koffi MIT 等）。本项目代码为 MIT 许可。
- 未修改 Electron EXE 的 PE 资源或图标；根目录蓝球图标启动器为独立原生 C 小程序（Zig 0.17.1 编译，源码与重建命令见 README）。

七、数据保存位置
- 设置、语言选择、自定义台词和缓存保存在 %APPDATA%\KimiBallPet\（自定义台词文件名为 自定义台词.txt，日志为 pet.log）。


===========================================

English Version (Unofficial Fan Project — Not Affiliated with Moonshot AI)
===========================================

1. Run, Packages & Upgrade
- Two zip layouts are published (same app, shared settings):
  - KimiLittleBlueBall-Win11-x64-vX.Y.Z.zip — 100% ASCII file paths inside the entire zip. Root has KimiLittleBlueBall.exe, README.txt (bilingual guide), CreateShortcut.bat and app\ (with app\KimiLittleBlueBall.exe). Recommended on non-Chinese systems.
  - Kimi小蓝球桌宠-Win11-x64-vX.Y.Z.zip — Chinese-friendly root names (Kimi小蓝球桌宠.exe, 使用说明-Readme.txt, 创建桌面快捷方式.bat and app\).
  - Keep app\ intact with the root launcher; never run the launcher alone outside the folder. Electron EXEs are unmodified binaries renamed only (PE/icon resources untouched); the root launcher is a separate native binary.
- Fully exit any old pet from its tray menu before upgrading; extract to a brand-new empty folder (do not overwrite an old folder).
- Not code-signed: on Windows SmartScreen click "More info" -> "Run anyway" after checking SHA-256, or build from source. Only one instance runs at once; use "Quit little blue ball" to exit fully. If you move the folder, toggle "Launch at Windows startup" off/on once.

2. Controls & Shortcuts
- Left-click upper half: pat; lower half: poke; double-click: jump with particles. Rapid pokes trigger warning -> angry -> cool-down stages.
- Hold & drag to move; mouse wheel to resize (64–440, no radio dots, exact size in menu title); right-click ball or tray icon for menu; double-click tray icon to restore.
- Shortcuts: Ctrl+Shift+K exits click-through; Ctrl+Shift+H shows/hides; when focused, Space jumps and Esc hides bubble.

3. Language (中文 / English)
- Bottom menu item "语言 Language" switches all UI text, bubbles, About, chips and line packs immediately and persists. On a fresh install with no settings, Chinese systems default to Chinese and all others to English; once you switch manually, your choice always wins.
- 528 Chinese lines + 264 short English lines (4 styles: Gentle, Co-worker, Study Buddy, Sassy; max 33 chars each so bubbles never ellipsize). Log file rotates to pet.log.old past 2 MB; crashed renderer processes reload automatically (rate-limited).

4. Custom Lines
- In "Line style": enable "Use custom lines" and open the custom lines file to edit (auto-reloads on save, or click Reload).
- Format: # comments; [category] headers case-insensitive (unheaded lines default to click). Non-empty categories override the built-in pack; empty categories fall back. Categories: pat, click, jump, double, idle, drag, warning, angry, recover, themeLight, themeDark, tiny, huge, workStart, workDone, workAlert.
- Each line is capped at 48 characters (emoji pairs never split) and at most 120 lines per category. Custom lines show verbatim in both UI languages.

5. Blue Ball Desk (Kimi Code) & Privacy Details
- Enable from "Blue Ball Desk (Kimi Code)" menu; type /reload in an already-open Kimi Code CLI. Disabling removes our hooks, closes the local UDP port and hides the quota chip. Non-standard inline hooks tables are left untouched.
- Hook boundary: only marked --kimi-ball-pet-hook entries are added/removed (backup first; your hooks/settings untouched). Script emits no stdout/stderr, exits 0, hard-exits within 200 ms (never blocks Kimi Code). Sends ONLY these 9 whitelisted fields (strings capped at 80 chars) over local 127.0.0.1 UDP: notification_type, finish_reason, stop_hook_active, severity, is_steer, session_id, hook_event_name, reason, tool_name. Never transmits prompt text, model replies (response_text), session titles (session_title) or tool command arguments.
- Quota boundary: reads only access_token and expires_at (plus revoked status check), never reads/uses refresh_token, never writes credentials or creates files in .kimi-code. If .kimi-code/device_id already exists, it is read-only reused in the X-Msh-Device-Id header sent to official endpoints to keep rate-limit buckets consistent (file is never written). Requests go ONLY to official api.kimi.com / api.kimi.ai /usages, refuse redirects, never send tokens to custom base URLs, skip expired tokens, and cache only non-sensitive percentages/times. Manual 3s cooldown and 429 backoff are normal.

6. Non-Official Notice & Licenses
- Unofficial personal fan project, NOT endorsed by, sponsored by, or affiliated with Moonshot AI. Keep this notice and all license files when redistributing.
- Blue ball asset kimi_avatar_default.riv from MoonshotAI/kimi-code (MIT, © Moonshot AI), unmodified in color, proportions or structure. Full MIT text: app\LICENSE-MoonshotAI.txt. Third-party notices (Rive MIT, Koffi MIT, etc.): app\THIRD_PARTY_NOTICES.md. Project code is MIT licensed.

7. Data Location
- Settings, language, custom lines and non-sensitive cache live in %APPDATA%\KimiBallPet\ (custom lines file: 自定义台词.txt, log: pet.log).
