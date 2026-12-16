# Brings Path of Exile 2's window to the front, so the keys the app sends
# next (the filter designer's "Reload in game") reach the game. Prints one line:
#   focused <process id>    the game is in front and kept the focus
#   not-running             no game window
#   no-focus <process id>   Windows did not switch to it
# -Process and -Title are regexes on the process name and window title, the
# same as isGameWindow in src/core/game-focus.ts.
param(
  [string]$Process = '^PathOfExile',
  [string]$Title = '^Path of Exile( 2)?$',
  [int]$TimeoutMs = 1500,
  [int]$SettleMs = 200
)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class Poe2pcFocus {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();

  const int SW_RESTORE = 9;

  static bool WaitFor(IntPtr hwnd, int ms) {
    int until = Environment.TickCount + ms;
    while (GetForegroundWindow() != hwnd) {
      if (Environment.TickCount - until >= 0) return false;
      Thread.Sleep(15);
    }
    return true;
  }

  public static bool Focus(IntPtr hwnd, int timeoutMs, int settleMs) {
    if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
    if (GetForegroundWindow() != hwnd) {
      // The app that started this script is in front (the player just
      // clicked it), which lets it hand the focus on.
      SetForegroundWindow(hwnd);
      if (!WaitFor(hwnd, 250)) {
        // Windows can still refuse a switch it didn't see the user ask for.
        // Sharing the input state of the window in front lets it through.
        uint front = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
        uint self = GetCurrentThreadId();
        bool joined = front != 0 && front != self && AttachThreadInput(self, front, true);
        try {
          BringWindowToTop(hwnd);
          SetForegroundWindow(hwnd);
        } finally {
          if (joined) AttachThreadInput(self, front, false);
        }
        if (!WaitFor(hwnd, timeoutMs)) return false;
      }
    }
    // Give the game a moment to take keyboard input, then make sure it still has the focus.
    Thread.Sleep(settleMs);
    return GetForegroundWindow() == hwnd;
  }
}
'@

$game = Get-Process |
  Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and ($_.ProcessName -match $Process -or ($Title -and $_.MainWindowTitle -match $Title)) } |
  Select-Object -First 1
if (-not $game) {
  'not-running'
  exit 0
}
if ([Poe2pcFocus]::Focus($game.MainWindowHandle, $TimeoutMs, $SettleMs)) {
  "focused $($game.Id)"
} else {
  "no-focus $($game.Id)"
}
