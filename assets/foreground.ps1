# Reports which window is in front, so the overlays can step aside while
# another app has focus. Runs as a long-lived helper and prints one
# tab-separated line whenever the foreground window changes:
#   <process id>\t<process name>\t<window title>
# A process id of 0 means no window has focus (mid alt-tab, lock screen).
# It exits on its own once the app (-ParentPid) is gone.
param([int]$ParentPid = 0, [int]$IntervalMs = 200)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Poe2pcForeground {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);

  static string Clean(string s) {
    return s.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ');
  }

  static bool Alive(int pid) {
    try {
      using (Process p = Process.GetProcessById(pid)) return !p.HasExited;
    } catch {
      return false;
    }
  }

  public static void Run(int parentPid, int intervalMs) {
    IntPtr last = new IntPtr(-1);
    int ticks = 0;
    while (true) {
      IntPtr hwnd = GetForegroundWindow();
      if (hwnd != last) {
        last = hwnd;
        uint pid = 0;
        string name = "";
        string title = "";
        if (hwnd != IntPtr.Zero) {
          GetWindowThreadProcessId(hwnd, out pid);
          StringBuilder text = new StringBuilder(256);
          GetWindowText(hwnd, text, text.Capacity);
          title = text.ToString();
          try {
            using (Process p = Process.GetProcessById((int)pid)) name = p.ProcessName;
          } catch { }
        }
        Console.Out.WriteLine(pid + "\t" + Clean(name) + "\t" + Clean(title));
        Console.Out.Flush();
      }
      // Every couple of seconds, make sure the app is still there.
      if (parentPid > 0 && ++ticks * intervalMs >= 2000) {
        ticks = 0;
        if (!Alive(parentPid)) return;
      }
      Thread.Sleep(intervalMs);
    }
  }
}
'@

[Poe2pcForeground]::Run($ParentPid, $IntervalMs)
