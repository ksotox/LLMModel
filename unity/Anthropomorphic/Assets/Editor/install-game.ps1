# Puts a game Unity built (Builds\) on this PC like any other: its own folder, shortcuts, and an entry under Installed apps to remove it.
# Called by the menu Anthropomorphic > Install the game on this PC (GameBuilder.cs). A copy stays with the game, to remove it.
# What you set in the game is kept when it is removed. The other parameters are for the tests.
param(
  [string]$From,
  [string]$To = (Join-Path $env:LOCALAPPDATA 'Programs\Anthropomorphic Unity'),
  [string]$Desktop = [Environment]::GetFolderPath('Desktop'),
  [string]$StartMenu = [Environment]::GetFolderPath('Programs'),
  [string]$Key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AnthropomorphicUnity',
  [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$name = "Anthrop$([char]0xF3)morphic (Unity)" # (written so that every PowerShell reads it)
$exe = Join-Path $To 'Anthropomorphic.exe'
$links = @($Desktop, $StartMenu) | ForEach-Object { Join-Path $_ "$name.lnk" }

if ($Uninstall) {
  foreach ($link in $links) { if (Test-Path $link) { Remove-Item $link } }
  if (Test-Path $Key) { Remove-Item $Key }
  if (Test-Path $exe) { Remove-Item $To -Recurse -Force } # (only ever a folder with the game in it)
  return
}

if (-not (Test-Path (Join-Path $From 'Anthropomorphic.exe'))) { throw "There is no game in $From." }
if ((Test-Path $To) -and -not (Test-Path $exe) -and (Get-ChildItem $To -Force | Select-Object -First 1)) { throw "$To already holds something else." }
& robocopy $From $To /MIR /XD '*_DoNotShip' '*_ButDontShipItWithYourGame' /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying the game failed (robocopy $LASTEXITCODE). Is it still running?" }
Copy-Item $PSCommandPath (Join-Path $To 'uninstall.ps1')

$shell = New-Object -ComObject WScript.Shell
foreach ($link in $links) {
  # (WScript.Shell can't write a name with an accent everywhere: save under a plain one, then rename)
  $plain = Join-Path (Split-Path $link) 'Anthropomorphic-Unity.lnk'
  $shortcut = $shell.CreateShortcut($plain)
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $To
  $shortcut.Save()
  Move-Item $plain $link -Force
}
New-Item $Key -Force | Out-Null
$size = [int]((Get-ChildItem $To -Recurse -File | Measure-Object Length -Sum).Sum / 1KB)
$remove = "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $To 'uninstall.ps1')`" -Uninstall -To `"$To`""
Set-ItemProperty $Key -Name DisplayName -Value $name
Set-ItemProperty $Key -Name DisplayIcon -Value $exe
Set-ItemProperty $Key -Name InstallLocation -Value $To
Set-ItemProperty $Key -Name UninstallString -Value $remove
Set-ItemProperty $Key -Name EstimatedSize -Value $size -Type DWord
Set-ItemProperty $Key -Name NoModify -Value 1 -Type DWord
Set-ItemProperty $Key -Name NoRepair -Value 1 -Type DWord
$global:LASTEXITCODE = 0 # (robocopy says 1 for "copied")
Write-Output $exe
