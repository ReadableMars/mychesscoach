$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BuildIconPath = Join-Path $ProjectRoot 'build\icon.ico'

if (-not (Test-Path $BuildIconPath)) {
  Write-Warning "build\icon.ico bulunamadi; once 'npm run generate:icon' veya 'npm run desktop:build' calistirin."
} else {
  $icoBytes = [System.IO.File]::ReadAllBytes($BuildIconPath)
  if ($icoBytes.Length -lt 4096 -or $icoBytes[0] -ne 0 -or $icoBytes[1] -ne 0 -or $icoBytes[2] -ne 1 -or $icoBytes[3] -ne 0) {
    Write-Warning "build\icon.ico gecersiz gorunuyor ($($icoBytes.Length) bayt)."
  }
}

$Candidates = @(
  (Join-Path $ProjectRoot 'release\win-unpacked\MyChessCoach.exe'),
  (Join-Path $ProjectRoot 'release\MyChessCoach.exe'),
  (Join-Path $env:LOCALAPPDATA 'MyChessCoach\MyChessCoach.exe')
)

$ExePath = $Candidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $ExePath) {
  Write-Error "MyChessCoach.exe bulunamadi. Once 'npm run desktop:build' calistirin."
  exit 1
}

$DesktopPath = [Environment]::GetFolderPath('Desktop')
$ShortcutPath = Join-Path $DesktopPath 'MyChessCoach.lnk'

$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = $ExePath
$Shortcut.WorkingDirectory = Split-Path -Parent $ExePath
$Shortcut.Description = 'MyChessCoach — Liquid Glass Satranc Acilis Antrenoru'
$Shortcut.IconLocation = "$ExePath,0"
$Shortcut.Save()

# Notify Windows Shell to refresh icon cache immediately
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellNotifyHelper {
  [DllImport("shell32.dll", CharSet = CharSet.Auto, SetLastError = true)]
  public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@
[ShellNotifyHelper]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host "[OK] Masaustu kisayolu olusturuldu ve Shell ikon onbellegi yenilendi: $ShortcutPath" -ForegroundColor Green
Write-Host "     Hedef: $ExePath" -ForegroundColor Cyan
Write-Host "     Ikon : $ExePath,0" -ForegroundColor Cyan
