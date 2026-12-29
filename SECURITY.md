# Security Policy / 安全策略

## Supported Versions / 支持版本
Only the latest published release receives fixes. / 仅最新发布的版本提供修复。

## Reporting a Vulnerability / 如何报告漏洞

**English**: Please use **GitHub → Security → Advisories → "Report a vulnerability"** (Private Vulnerability Reporting) to report privately to the maintainer. Do **not** open a public issue for exploitable vulnerabilities before a fix is available. This is an unofficial personal project maintained on a best-effort basis.

Please include:
- App version and Windows build number
- Reproduction steps and affected component (hooks installer, OAuth/quota reader, local UDP bridge, IPC, native bridge)
- Proof-of-concept details if available — **never** paste real `access_token`, `refresh_token`, credential files, or personal prompt contents.

**中文**：请通过 GitHub 仓库的 **Security → Advisories → Report a vulnerability（私密漏洞报告）** 私下提交，修复前请勿发公开 Issue。请写明版本号、影响模块（Hook 装卸、额度读取、本地 UDP、IPC、原生桥接）与复现步骤；**切勿**粘贴真实令牌、凭据文件或私人聊天内容。个人非官方项目，维护者会尽力回复和处理。

## Scope Notes / 安全边界说明
This project intentionally:
- Never reads or uses `refresh_token` and never writes OAuth credential files.
- Only queries official `api.kimi.com` / `api.kimi.ai` `/usages` endpoints, refuses redirects and custom base URLs for tokens.
- Only reads an existing `.kimi-code/device_id` file (never creates one) and sends it as `X-Msh-Device-Id` to the official usages endpoint.
- Hook scripts run non-blocking (exit code 0, empty stdout/stderr, 200 ms hard exit) and send only 9 whitelisted metadata fields over local UDP.
