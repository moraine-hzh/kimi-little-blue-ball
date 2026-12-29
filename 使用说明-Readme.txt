Kimi 小蓝球桌宠 2.2.3 使用说明  |  User Guide（个人非官方作品 / Unofficial Fan Project）
===========================================

【中文版】

一、运行与替换
1. 先在旧版托盘右键「退出小蓝球」，再把压缩包解压到一个全新的空文件夹（不要直接覆盖旧目录）。
2. 解压后顶层只有 4 项：
   - Kimi小蓝球桌宠.exe   双击启动（带蓝球图标的独立小启动器，无黑框）。
   - 使用说明-Readme.txt         本双语说明（上中文、下英文）。
   - 创建桌面快捷方式.bat 可选，双击在桌面生成带蓝球图标的快捷方式。
   - app\               完整运行库与本体（含许可文件与 app\README.md）。请保持整目录原样，不要只把根目录启动器单独拷走。
3. 本软件未购买代码签名证书，首次运行如出现 Windows SmartScreen，请确认来源后点「更多信息」→「仍要运行」；也可从源码自行打包。
4. 同一时刻只运行一只；重复启动会把已在桌面的蓝球叫出来。彻底退出请用右键菜单或托盘菜单底部的「退出小蓝球 / Quit little blue ball」。
5. 若移动或重命名了解压文件夹，请在菜单里把「开机自动启动」关掉再开一次，使自启路径指向新位置。

二、日常操作与快捷键
- 左键点上半部分：摸头；左键点下半部分：戳身体；双击：跳跃并撒小蓝点。
- 连续快速戳它会经历「不耐烦预警 → 生气回怼 → 自动消气」（生气与消气台词即使关闭普通说话气泡也会显示）。
- 按住拖拽移动；鼠标滚轮调整大小（64～440，五档预设不带单选圆点，标题实时显示准确数值）。
- 右键蓝球或右键托盘图标：打开主菜单；双击托盘图标：叫回桌面。
- 快捷键：Ctrl+Shift+K 关闭鼠标穿透并恢复交互；Ctrl+Shift+H 显示 / 隐藏；窗口聚焦时 Space 跳跃、Esc 收起气泡。

三、中英文界面切换
- 菜单底部点击「语言 Language: 中文 → English」切英文；英文菜单同一位置点击「语言 Language: English → 中文」切回中文，立即生效并自动记忆。
- 首次启动（还没有设置文件时）按系统语言自动选默认界面：中文（含繁体）系统默认中文，其他语言系统默认英文；一旦你手动切换过，就以你的选择为准，之后启动和升级都不再改。
- 切换后菜单、气泡、关于弹窗、额度胶囊与提示、专注计时、Kimi Code 工位与权限提醒、启动欢迎/升级气泡全部跟随语言。
- 中文台词 528 句保持不变；英文台词为独立编写的 4 种短句风格：Gentle / Co-worker / Study Buddy / Sassy，各 16 类共 264 句（单句不超过 33 字符，气泡内完整显示不省略）。

四、自定义台词
1. 菜单「台词风格 / Line style」里：勾选「启用自定义台词」生效；点「打开自定义台词文件」编辑，保存后自动重载（也可点「重新加载台词文件」）。
2. 文件格式（UTF-8 文本）：
   - 以 # 开头的行是注释，空行忽略；[分类名] 标题不区分大小写；不写标题或标题前的句子归入 click。
   - 启用后只有填了句子的分类覆盖内置台词，留空的分类仍使用当前台词风格的内置句子；自定义台词在中英文两种界面下都按你写的原文显示。
   - 支持 16 个分类名：pat, click, jump, double, idle, drag, warning, angry, recover, themeLight, themeDark, tiny, huge, workStart, workDone, workAlert。
   - 每句最多 48 个字符（超长部分自动截去，emoji 不会切出半个乱码；建议写短句观感最佳），每类最多收录 120 句。
   - 示例：
     [pat]
     今天也辛苦啦，摸摸头！
     [angry]
     再戳我要收版权费了！

五、蓝球工位（Kimi Code 联动）与隐私边界
- 在菜单「蓝球工位（Kimi Code）/ Blue Ball Desk」勾选开启；若 Kimi Code CLI 已经开着，请在 CLI 里输入 /reload 加载状态 Hook。取消勾选会自动卸载本桌宠 Hook、关闭本地端口并隐藏额度胶囊。
- 状态联动：开工、完成、权限待确认、失败提醒会反映到蓝球动作、气泡与额度胶囊（菜单可手动刷新额度，接口有限流冷却属正常现象）。非标准内联 hooks 配置不会被强行改写。
- Hook 安全边界：只增删带 --kimi-ball-pet-hook 标记的本桌宠配置（修改前自动备份，不动你自己的其他 hooks 和配置）；Hook 脚本输出为空、退出码恒为 0、200ms 内强制退出，绝不阻塞或拦截 Kimi Code；只向本机 127.0.0.1 发送白名单元数据，绝不向桌宠或网络外传你的输入文字（prompt）、模型回复、会话标题或工具命令内容。
- 额度读取边界：只读凭据文件中的 access_token 与 expires_at（并只读检查注销状态），绝不读取或使用 refresh_token，绝不写入凭据文件或在 Kimi Code 目录建文件；只请求 api.kimi.com / api.kimi.ai 官方 /usages 接口，拒绝重定向，非官方自定义接口地址绝不发送令牌；令牌过期不发请求，本地缓存只存非敏感的百分比与更新时间。

六、非官方定位与许可声明
- 本桌宠为个人非官方作品，与月之暗面（Moonshot AI）无官方背书、赞助或关联。若你在网站或仓库公开发布，请保留本声明及全部许可文件，不要暗示官方出品或官方联名。
- 蓝球形象与动画来自 MoonshotAI 开源仓库 kimi-code（文件 kimi_avatar_default.riv，MIT License，© Moonshot AI），蓝球未改色、未做非等比拉伸、未改结构。其 MIT 许可原文见 app\LICENSE-MoonshotAI.txt。
- 第三方组件声明与许可见 app\THIRD_PARTY_NOTICES.md（含 Rive 运行时 © Rive MIT、Koffi MIT 等）；本项目代码以 MIT 许可发布（见 app\LICENSE-本项目代码.txt 或源码根目录 LICENSE）。
- 未修改 Electron 本体的 PE 资源或图标（app\Kimi小蓝球桌宠.exe 保持原样）；根目录带蓝球图标的 EXE 是独立编译的原生启动器。

七、数据保存位置
- 设置、语言选择、自定义台词和非敏感额度缓存保存在 %APPDATA%\KimiBallPet\（自定义台词文件为其中的 自定义台词.txt）。卸载桌宠直接删除解压文件夹并退出程序即可（如需清理设置再删上述目录）。


===========================================

English Version (Unofficial Fan Project — Not Affiliated with Moonshot AI)
===========================================

1. Run & Upgrade
- Fully quit any old instance via tray right-click "Quit little blue ball", then extract this zip into a brand-new empty folder (do not overwrite an old folder).
- The top level has exactly 4 items:
  - Kimi小蓝球桌宠.exe  — double-click to launch (small native launcher with the blue-ball icon, no console window).
  - 使用说明-Readme.txt        — this bilingual guide (Chinese above, English below).
  - 创建桌面快捷方式.bat — optional, creates a blue-ball desktop shortcut.
  - app\               — the complete Electron runtime, app files, licenses and app\README.md. Keep this folder intact; do not copy the root launcher alone elsewhere.
- The app is not code-signed: if Windows SmartScreen appears, verify your source and click "More info" -> "Run anyway", or build from source yourself.
- Only one instance runs at a time; launching again brings the existing pet to the foreground. Use the bottom menu item (or tray menu) to quit completely.
- If you move/rename the folder, toggle "Launch at Windows startup" off and on once so it points to the new path.

2. Controls & Shortcuts
- Left-click upper half: head pat; lower half: poke; double-click: jump with particles.
- Rapid repeated pokes trigger staged warning -> angry retorts -> cool-down (angry/cool-down lines still show even when normal speech bubbles are off).
- Hold & drag to move smoothly; mouse wheel to resize (64–440; presets have no radio dots and the menu title always shows the exact current size).
- Right-click the ball or tray icon for the menu; double-click tray icon to restore the pet.
- Shortcuts: Ctrl+Shift+K exits click-through; Ctrl+Shift+H shows/hides the pet; when the pet window is focused, Space jumps and Esc hides the bubble.

3. Switching Language (中文 / English)
- Use the bottom menu item "语言 Language: 中文 → English" (or "... English → 中文" in English mode). Switching applies immediately and is saved across restarts.
- On the very first launch (no settings file yet), the default language follows your Windows preferred language: Chinese (simplified or traditional) systems default to Chinese, all other languages default to English. Once you switch manually, your saved choice always takes priority on later launches and upgrades.
- Menus, bubbles, About dialog, quota chip and tooltips, focus chip & notifications, Blue Ball Desk and permission alerts, and startup greeting/upgrade bubbles all switch language together.
- Chinese pack: 528 original lines unchanged. English packs: four freshly written short-line styles — Gentle, Co-worker, Study Buddy, Sassy — 16 categories each, 264 lines total (every line is 33 characters or fewer so it always fits fully in the bubble).

4. Custom Lines
- Under "Line style": tick "Use custom lines" to enable, and click "Open custom lines file" to edit. Saving reloads automatically (or use "Reload custom lines file").
- Format (UTF-8 text):
  - Lines starting with # are comments; blank lines are ignored. [category] headers are case-insensitive. Lines before any header belong to click.
  - Only categories with lines override the built-in lines; empty categories fall back to the selected built-in pack. Custom lines display verbatim in both Chinese and English UI modes.
  - Supported categories: pat, click, jump, double, idle, drag, warning, angry, recover, themeLight, themeDark, tiny, huge, workStart, workDone, workAlert.
  - Each line is capped at 48 characters (longer input is trimmed cleanly without splitting emoji; shorter lines look best in bubbles), and at most 120 lines are read per category.
  - Example:
    [click]
    Hi there, boss!
    [angry]
    Hey, hands off the ball!

5. Blue Ball Desk (Kimi Code) & Privacy Boundaries
- Enable from "Blue Ball Desk (Kimi Code)" in the menu. If Kimi Code CLI is already running, type /reload inside the CLI. Turning it off automatically removes this pet's hooks, closes its local UDP port and hides the quota chip.
- Status events (start, done, permission needed, failure) drive animations, bubbles and the quota chip (manual refresh is available in the menu; normal rate-limit cooldowns apply). Non-standard inline hooks tables are left untouched.
- Hook safety: only marked [[hooks]] entries containing --kimi-ball-pet-hook are added/removed (config backed up first; your own hooks and settings are never changed). The hook script produces no stdout/stderr, always exits with code 0, and hard-exits within 200 ms — it can never block or reject Kimi Code. It sends only whitelisted metadata to 127.0.0.1 and NEVER transmits your prompt text, model replies, session titles or tool command contents to the pet or over the network.
- Quota reader safety: reads only access_token and expires_at (plus read-only revoked status check) from the credential file; never reads or uses refresh_token, never writes credential files or creates files in your Kimi Code folder. Requests go ONLY to official api.kimi.com / api.kimi.ai /usages endpoints, refuse redirects, and never send tokens to custom non-official base URLs. Expired tokens make no network request; local cache holds only non-sensitive percentages and update times.

6. Non-Official Notice & Licenses
- This is an unofficial personal fan project and is NOT endorsed by, sponsored by, or affiliated with Moonshot AI. If you publish it on a website or repository, keep this disclaimer and all license files intact and never imply official release or endorsement.
- The blue ball animation asset (kimi_avatar_default.riv) comes from MoonshotAI's open-source repository kimi-code (MIT License, Copyright (c) Moonshot AI). The ball is not recolored, non-uniformly stretched or structurally altered. Full upstream MIT license text: app\LICENSE-MoonshotAI.txt.
- Third-party notices and licenses: app\THIRD_PARTY_NOTICES.md (including Rive runtime © Rive MIT, Koffi MIT). This project's own code is released under the MIT License (see app\LICENSE-本项目代码.txt or LICENSE in the source root).
- The Electron executable's PE resources and icon are unmodified (app\Kimi小蓝球桌宠.exe is untouched). The blue-ball icon EXE at the root is a separate, self-compiled tiny native launcher.

7. Where Data Is Stored
- Settings, language choice, custom lines and non-sensitive quota cache live in %APPDATA%\KimiBallPet\ (custom lines file: 自定义台词.txt inside it). To remove the app, quit it and delete its extracted folder (and optionally the folder above).
