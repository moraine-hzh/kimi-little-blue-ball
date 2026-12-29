#include <windows.h>

// Tiny native GUI-subsystem launcher for Kimi小蓝球桌宠 (root level).
// Starts app\Kimi小蓝球桌宠.exe with working directory app\ and exits immediately.
// Does NOT touch or wrap the official Electron binary's PE resources.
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

  const wchar_t exeRel[] = L"app\\Kimi小蓝球桌宠.exe";
  const wchar_t dirRel[] = L"app";
  const size_t exeRelLen = (sizeof(exeRel) / sizeof(wchar_t)) - 1;
  const size_t dirRelLen = (sizeof(dirRel) / sizeof(wchar_t)) - 1;
  if (i + exeRelLen + 1 >= MAX_PATH * 2) return 1;

  wchar_t target[MAX_PATH * 2];
  wchar_t workDir[MAX_PATH * 2];
  for (DWORD k = 0; k < i; k++) { target[k] = dir[k]; workDir[k] = dir[k]; }
  for (size_t k = 0; k <= exeRelLen; k++) target[i + k] = exeRel[k];
  for (size_t k = 0; k <= dirRelLen; k++) workDir[i + k] = dirRel[k];

  STARTUPINFOW si;
  PROCESS_INFORMATION pi;
  ZeroMemory(&si, sizeof(si));
  si.cb = sizeof(si);
  ZeroMemory(&pi, sizeof(pi));

  if (!CreateProcessW(target, NULL, NULL, NULL, FALSE, 0, NULL, workDir, &si, &pi)) {
    MessageBoxW(NULL,
      L"找不到程序本体 app\\Kimi小蓝球桌宠.exe。\n请确认已完整解压整个压缩包，且不要单独把 EXE 复制到别处运行。",
      L"Kimi小蓝球桌宠",
      MB_OK | MB_ICONWARNING);
    return 2;
  }
  CloseHandle(pi.hThread);
  CloseHandle(pi.hProcess);
  return 0;
}
