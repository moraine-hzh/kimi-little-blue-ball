#include <windows.h>

// Tiny native GUI-subsystem launcher (root level).
// Launches app\KimiLittleBlueBall.exe or app\Kimi小蓝球桌宠.exe (whichever exists) with
// working directory app\ and exits immediately. Works regardless of its own EXE filename.
// Does NOT touch or wrap the official Electron binary's PE resources.
static int FileExistsW(const wchar_t *path) {
  DWORD attrs = GetFileAttributesW(path);
  return (attrs != INVALID_FILE_ATTRIBUTES && !(attrs & FILE_ATTRIBUTE_DIRECTORY)) ? 1 : 0;
}

static void JoinPathW(wchar_t *out, const wchar_t *dir, DWORD dirLen, const wchar_t *rel) {
  for (DWORD k = 0; k < dirLen; k++) out[k] = dir[k];
  size_t i = 0;
  while (rel[i]) { out[dirLen + i] = rel[i]; i++; }
  out[dirLen + i] = L'\0';
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, PWSTR lpCmdLine, int nShowCmd) {
  (void)hInst; (void)hPrev; (void)lpCmdLine; (void)nShowCmd;
  wchar_t exePath[MAX_PATH * 2];
  DWORD len = GetModuleFileNameW(NULL, exePath, MAX_PATH * 2);
  if (len == 0 || len >= MAX_PATH * 2) return 1;

  wchar_t dir[MAX_PATH * 2];
  DWORD i = len;
  while (i > 0 && exePath[i - 1] != L'\\' && exePath[i - 1] != L'/') i--;
  if (i == 0) return 1;
  for (DWORD k = 0; k < i; k++) dir[k] = exePath[k];
  dir[i] = L'\0';

  wchar_t targetA[MAX_PATH * 2];
  wchar_t targetB[MAX_PATH * 2];
  wchar_t workDir[MAX_PATH * 2];
  JoinPathW(targetA, dir, i, L"app\\KimiLittleBlueBall.exe");
  JoinPathW(targetB, dir, i, L"app\\Kimi小蓝球桌宠.exe");
  JoinPathW(workDir, dir, i, L"app");

  int hasA = FileExistsW(targetA);
  int hasB = FileExistsW(targetB);
  if (!hasA && !hasB) {
    MessageBoxW(NULL,
      L"找不到程序本体 app\\KimiLittleBlueBall.exe（或 app\\Kimi小蓝球桌宠.exe）。\n请确认已完整解压整个压缩包，且不要单独把 EXE 复制到别处运行。",
      L"Kimi小蓝球桌宠",
      MB_OK | MB_ICONWARNING);
    return 2;
  }

  STARTUPINFOW si;
  PROCESS_INFORMATION pi;
  ZeroMemory(&si, sizeof(si));
  si.cb = sizeof(si);
  ZeroMemory(&pi, sizeof(pi));

  if (!CreateProcessW(hasA ? targetA : targetB, NULL, NULL, NULL, FALSE, 0, NULL, workDir, &si, &pi)) {
    MessageBoxW(NULL,
      L"启动程序本体失败。\n请确认已完整解压整个压缩包（app 文件夹完整）。",
      L"Kimi小蓝球桌宠",
      MB_OK | MB_ICONWARNING);
    return 3;
  }
  CloseHandle(pi.hThread);
  CloseHandle(pi.hProcess);
  return 0;
}
