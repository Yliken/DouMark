# Set a filename only inside the save dialog of this isolated test process.
param([int]$AppProcess, [string]$DialogTitle, [string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class ExportDialog {
  public delegate bool EnumProc(IntPtr child, IntPtr param);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc fn, IntPtr param);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder name, int max);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr wp, StringBuilder text);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr wp, string text);
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static bool Save(int own, string title, string dest) {
    IntPtr dialog = FindWindow("#32770",title); uint pid;
    if(dialog == IntPtr.Zero || GetWindowThreadProcessId(dialog,out pid)==0 || pid!=own) return false;
    IntPtr filename=IntPtr.Zero;
    EnumChildWindows(dialog, (child, ignored) => {
      var cls=new StringBuilder(100); GetClassName(child,cls,100);
      if(cls.ToString()=="Edit") {
        var text=new StringBuilder(1024); SendMessage(child,13,(IntPtr)1024,text);
        if(text.ToString().StartsWith("000-source")) { filename=child; return false; }
      }
      return true;
    },IntPtr.Zero);
    var save=GetDlgItem(dialog,1);
    if(filename==IntPtr.Zero || save==IntPtr.Zero) return false;
    SendMessage(filename,12,IntPtr.Zero,dest); // WM_SETTEXT
    return PostMessage(save,0xF5,IntPtr.Zero,IntPtr.Zero); // BM_CLICK
  }
}
"@
$until = [DateTime]::UtcNow.AddSeconds(12)
do {
  if ([ExportDialog]::Save($AppProcess,$DialogTitle,$Destination)) { exit 0 }
  Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $until)
throw 'The isolated export dialog did not show the expected test filename.'
