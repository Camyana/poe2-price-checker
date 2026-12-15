<#
Adds "PoE2 Price Checker" to the Start menu, or removes it.

  npm run install-shortcut     # create it, or refresh it after moving the repo
  npm run uninstall-shortcut   # remove it

The shortcut runs scripts\launch.cjs with the repo's own Electron, so no
console window opens and the app is rebuilt first if the source changed.
It also turns assets\icon.png into assets\icon.ico for the shortcut's icon.
#>
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
# %APPDATA%\Microsoft\Windows\Start Menu\Programs, for this user only.
$programs = [Environment]::GetFolderPath('Programs')
$link = Join-Path $programs 'PoE2 Price Checker.lnk'

if ($Remove) {
  if (Test-Path -LiteralPath $link) {
    Remove-Item -LiteralPath $link
    Write-Host "Removed $link"
  } else {
    Write-Host "No shortcut at $link"
  }
  return
}

$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path -LiteralPath $electron)) {
  throw "Electron is not installed at $electron. Run npm install first."
}

# Writes a multi-size .ico (PNG entries, Windows Vista and later) from one image.
function Write-Icon([string]$Source, [string]$Target, [int[]]$Sizes) {
  Add-Type -AssemblyName System.Drawing
  $sourceBytes = [System.IO.File]::ReadAllBytes($Source)
  $stream = New-Object System.IO.MemoryStream (, $sourceBytes)
  $image = [System.Drawing.Image]::FromStream($stream)
  $entries = New-Object 'System.Collections.Generic.List[byte[]]'
  try {
    foreach ($size in $Sizes) {
      if ($size -eq $image.Width -and $size -eq $image.Height) {
        $entries.Add($sourceBytes)
        continue
      }
      $bitmap = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      # Mirror the edges while sampling so the resize leaves no faint border.
      $attributes = New-Object System.Drawing.Imaging.ImageAttributes
      $attributes.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
      $graphics.DrawImage($image, (New-Object System.Drawing.Rectangle 0, 0, $size, $size),
        0, 0, $image.Width, $image.Height, [System.Drawing.GraphicsUnit]::Pixel, $attributes)
      $graphics.Dispose()
      $png = New-Object System.IO.MemoryStream
      $bitmap.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
      $bitmap.Dispose()
      $entries.Add($png.ToArray())
    }
  } finally {
    $image.Dispose()
  }

  $writer = New-Object System.IO.BinaryWriter ([System.IO.File]::Create($Target))
  try {
    $writer.Write([uint16]0)               # reserved
    $writer.Write([uint16]1)               # type: icon
    $writer.Write([uint16]$entries.Count)
    $offset = 6 + 16 * $entries.Count
    for ($i = 0; $i -lt $entries.Count; $i++) {
      $dimension = if ($Sizes[$i] -ge 256) { 0 } else { $Sizes[$i] }  # 0 means 256
      $writer.Write([byte]$dimension)      # width
      $writer.Write([byte]$dimension)      # height
      $writer.Write([byte]0)               # palette size
      $writer.Write([byte]0)               # reserved
      $writer.Write([uint16]1)             # colour planes
      $writer.Write([uint16]32)            # bits per pixel
      $writer.Write([uint32]$entries[$i].Length)
      $writer.Write([uint32]$offset)
      $offset += $entries[$i].Length
    }
    foreach ($entry in $entries) { $writer.Write($entry) }
  } finally {
    $writer.Dispose()
  }
}

$icon = Join-Path $root 'assets\icon.ico'
Write-Icon (Join-Path $root 'assets\icon.png') $icon @(16, 20, 24, 32, 40, 48, 64, 256)

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $electron
$shortcut.Arguments = '"' + (Join-Path $root 'scripts\launch.cjs') + '"'
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Path of Exile 2 price-check overlay'
$shortcut.Save()

Write-Host "Start menu shortcut: $link"
Write-Host "Launches: $root"
