param(
  [Parameter(Mandatory = $true)][string]$OutPath,
  [string]$ProcessName = '',
  [string]$WindowMatch = '',
  [int]$SettleMs = 320,
  [switch]$NoHide
)

$ErrorActionPreference = 'Stop'

function Write-Result($obj) {
  [pscustomobject]$obj | ConvertTo-Json -Compress -Depth 4
}

try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
} catch {
  Write-Result @{ ok = $false; stage = 'load'; error = $_.Exception.Message }
  exit 1
}

$code = @"
using System;
using System.Runtime.InteropServices;
public static class ShotWin32 {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint f, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseDesktop(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool GetUserObjectInformation(IntPtr h, int idx, System.Text.StringBuilder buf, int len, out int need);
}
"@
try {
  if (-not ('ShotWin32' -as [type])) { Add-Type -TypeDefinition $code }
  [void][ShotWin32]::SetProcessDPIAware()
} catch {
  Write-Result @{ ok = $false; stage = 'win32'; error = $_.Exception.Message }
  exit 1
}

# 先判断当前输入桌面：锁屏/屏保时截不到，提前给出明确原因
$deskName = ''
try {
  $hd = [ShotWin32]::OpenInputDesktop(0, $false, 0x0001)
  if ($hd -ne [IntPtr]::Zero) {
    $sb = New-Object System.Text.StringBuilder 256
    $need = 0
    if ([ShotWin32]::GetUserObjectInformation($hd, 2, $sb, 512, [ref]$need)) { $deskName = $sb.ToString() }
    [void][ShotWin32]::CloseDesktop($hd)
  }
} catch { }

if ($deskName -ne '' -and $deskName -ne 'Default') {
  Write-Result @{ ok = $false; stage = 'desktop'; error = "input desktop is $deskName (screen locked or screensaver running)"; desktop = $deskName }
  exit 2
}

$hwnd = [IntPtr]::Zero
$wasMinimized = $false

if (-not $NoHide) {
  try {
    $candidates = @(Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
    if ($ProcessName -ne '') {
      $candidates = @($candidates | Where-Object { $_.ProcessName -eq $ProcessName })
    }
    if ($WindowMatch -ne '') {
      $candidates = @($candidates | Where-Object { $_.MainWindowTitle -like $WindowMatch })
    }
    if ($candidates.Count -gt 0) {
      $hwnd = $candidates[0].MainWindowHandle
      $wasMinimized = [ShotWin32]::IsIconic($hwnd)
      if (-not $wasMinimized) {
        [void][ShotWin32]::ShowWindow($hwnd, 6)
        Start-Sleep -Milliseconds $SettleMs
      }
    }
  } catch { }
}

$shotWidth = 0
$shotHeight = 0
$failMessage = ''

try {
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bmp = New-Object System.Drawing.Bitmap($vs.Width, $vs.Height)
  try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.CopyFromScreen($vs.X, $vs.Y, 0, 0, $bmp.Size)
    } finally { $g.Dispose() }
    $dir = Split-Path -Parent $OutPath
    if ($dir -and -not (Test-Path -LiteralPath $dir)) {
      New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $shotWidth = $bmp.Width
    $shotHeight = $bmp.Height
  } finally { $bmp.Dispose() }
} catch {
  $failMessage = $_.Exception.Message
} finally {
  if ($hwnd -ne [IntPtr]::Zero -and -not $wasMinimized) {
    try { [void][ShotWin32]::ShowWindow($hwnd, 9) } catch { }
  }
}

if ($failMessage -ne '') {
  Write-Result @{ ok = $false; stage = 'capture'; error = $failMessage }
  exit 3
}

$bytes = 0
try { $bytes = (Get-Item -LiteralPath $OutPath).Length } catch { }

Write-Result @{
  ok     = $true
  path   = $OutPath
  width  = $shotWidth
  height = $shotHeight
  bytes  = $bytes
}
