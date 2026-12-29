# Third-Party Notices

## 1. Kimi Mascot Rive Asset & Fallback SVG

- Source: `MoonshotAI/kimi-code`
- File: `apps/desktop/src/renderer/features/assets/mascot/kimi_avatar_default.riv`
- Fallback SVG paths: `apps/desktop/src/renderer/features/KimiMascot.vue`
- Repository snapshot / commit inspected: `ad911e31486e695c4ef496067519862e6fd22c2b` (2026-12-29)
- Upstream: https://github.com/MoonshotAI/kimi-code
- License: MIT License, Copyright (c) 2026 Moonshot AI.
- Full license text is included in `LICENSE-MoonshotAI.txt`.

Kimi brand assets and trademarks remain subject to their respective brand terms. This project is an unofficial personal desktop pet and is not endorsed or sponsored by Moonshot AI.

## 2. Rive Web / Canvas Runtime (`@rive-app/canvas`)

- Version bundled: `2.61.0`
- Package: https://www.npmjs.com/package/@rive-app/canvas
- Project: https://rive.app/
- License: MIT License

MIT License

Copyright (c) 2020-2021 Rive

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## 3. Koffi (FFI bridge) and prebuilt native binaries

- Version bundled: `3.6.0`
- Packages: `koffi`, `@koromix/koffi-win32-x64` (and `@koromix/koffi-linux-x64` in the source tree for cross-platform testing only; removed from the Windows package)
- Upstream: https://koffi.dev/ and https://github.com/Koromix/koffi
- Shipped outside `app.asar` in `resources/native-runtime/node_modules/`.
- License: MIT License
- Full license text is also included verbatim at `native-runtime/node_modules/koffi/LICENSE.txt`.

MIT License

Copyright (C) 2026  Niels Martignène <niels.martignene@protonmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the “Software”), to deal in
the Software without restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

## 4. Electron and Chromium

- Electron version packaged: `40.10.2`
- Upstream: https://www.electronjs.org/ and https://www.chromium.org/
- Electron and Chromium third-party license files (`LICENSE` and `LICENSES.chromium.html`) are shipped alongside the executable by Electron's distribution.

## 5. Build-time tools

`esbuild`, `@electron/packager`, and `archiver` are devDependencies used only to bundle the Rive runtime or package Electron. Their code is not bundled into the desktop pet's runtime JavaScript except for the Rive browser runtime bundled with esbuild.
