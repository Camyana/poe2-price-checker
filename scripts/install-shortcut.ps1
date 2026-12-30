<#
Adds "PoE2 Buddy" to the Start menu, or removes it.

  npm run install-shortcut     # create it, or refresh it after moving the repo
  npm run uninstall-shortcut   # remove it

The shortcut runs scripts\launch.cjs with the repo's own Electron, so no
console window opens and the app is rebuilt first if the source changed.
A shortcut to this folder under the app's old name (PoE2 Price Checker) goes.

-Refresh only repairs a shortcut that already starts something in this folder,
and never adds one. electron-dev.mjs uses it after making a new renamed copy of
Electron, since Electron points the shortcut at its own exe when the app shows
a notification (see scripts\bare-start.mjs).
#>
param([switch]$Remove, [switch]$Refresh)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
# %APPDATA%\Microsoft\Windows\Start Menu\Programs, for this user only.
$programs = [Environment]::GetFolderPath('Programs')
$link = Join-Path $programs 'PoE2 Buddy.lnk'
$oldLink = Join-Path $programs 'PoE2 Price Checker.lnk'
$electron = Join-Path $root 'node_modules\electron\dist\electron.exe'
$shell = New-Object -ComObject WScript.Shell

if ($Refresh) {
  if (-not (Test-Path -LiteralPath $link)) { return }
  $modules = (Join-Path $root 'node_modules') + '\'
  if (-not $shell.CreateShortcut($link).TargetPath.StartsWith($modules, [StringComparison]::OrdinalIgnoreCase)) { return }
}

# The old name's shortcut, only when it starts this folder: an installed copy's has the same name.
if ((Test-Path -LiteralPath $oldLink) -and ($shell.CreateShortcut($oldLink).TargetPath -eq $electron)) {
  Remove-Item -LiteralPath $oldLink
  Write-Host "Removed $oldLink"
}

if ($Remove) {
  if (Test-Path -LiteralPath $link) {
    Remove-Item -LiteralPath $link
    Write-Host "Removed $link"
  } else {
    Write-Host "No shortcut at $link"
  }
  return
}

if (-not (Test-Path -LiteralPath $electron)) {
  throw "Electron is not installed at $electron. Run npm install first."
}

$icon = Join-Path $root 'assets\icon.ico'

$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $electron
$shortcut.Arguments = '"' + (Join-Path $root 'scripts\launch.cjs') + '"'
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Path of Exile 2 price-check overlay'
$shortcut.Save()

Write-Host "Start menu shortcut: $link"
Write-Host "Launches: $root"
