# Puts the Unity project on this PC (Documents\Anthropomorphic), or brings it up to date. Copy-paste line: unity/README.md.
# An update replaces the game's own files and keeps what Unity made on this PC, so it opens quickly again.
# For the tests: ANTHRO_FOLDER (where to), ANTHRO_ZIP (a zip on this PC), ANTHRO_BRANCH (another version).
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # (its bar makes downloads many times slower)

$folder = if ($env:ANTHRO_FOLDER) { $env:ANTHRO_FOLDER } else { Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Anthropomorphic' }
$branch = if ($env:ANTHRO_BRANCH) { $env:ANTHRO_BRANCH } else { 'main' }
$project = Join-Path $folder 'unity\Anthropomorphic'
$known = Test-Path (Join-Path $project 'ProjectSettings\ProjectVersion.txt')
if ((Test-Path $folder) -and -not $known -and (Get-ChildItem $folder -Force | Select-Object -First 1)) {
  throw "$folder already holds something else. Move or rename it, then run this again."
}
if (Test-Path (Join-Path $project 'Temp\UnityLockfile')) {
  Write-Host 'If the project is open in Unity, close Unity first (then press Enter here).' -ForegroundColor Yellow
  if (-not $env:ANTHRO_ZIP) { Read-Host | Out-Null }
}

$work = Join-Path ([IO.Path]::GetTempPath()) ('anthropomorphic-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $work | Out-Null
try {
  $zip = $env:ANTHRO_ZIP
  if (-not $zip) {
    Write-Host 'Downloading (about a minute)...'
    $zip = Join-Path $work 'project.zip'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest "https://codeload.github.com/ksotox/LLMModel/zip/refs/heads/$branch" -OutFile $zip -UseBasicParsing
  }
  Write-Host 'Unpacking...'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, (Join-Path $work 'files'))
  $from = (Get-ChildItem (Join-Path $work 'files') -Directory | Select-Object -First 1).FullName
  if (-not (Test-Path (Join-Path $from 'unity\Anthropomorphic\Packages\manifest.json'))) { throw 'The download has no Unity project in it.' }

  # Only these folders are the download's; everything Unity made (Library, Assets\Generated, its settings) stays.
  function Copy-Folder($path, [string[]]$except) {
    $more = if ($except) { @('/XD') + ($except | ForEach-Object { Join-Path $folder "$path\$_" }) + @('/XF') + ($except | ForEach-Object { "$_.meta" }) + @('UniversalRenderPipelineGlobalSettings.asset*', 'packages-lock.json') } else { @() }
    & robocopy (Join-Path $from $path) (Join-Path $folder $path) /MIR /NFL /NDL /NJH /NJS /NP @more | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copying $path failed (robocopy $LASTEXITCODE). Is the project still open in Unity?" }
  }
  Copy-Folder 'public\assets\realism' @()
  Copy-Folder 'unity\Anthropomorphic\Assets' @('Generated')
  Copy-Folder 'unity\Anthropomorphic\Packages' @('none')
  if (-not $known) { Copy-Folder 'unity\Anthropomorphic\ProjectSettings' @() }
  $global:LASTEXITCODE = 0 # (robocopy says 1 for "copied")
  Write-Host "Done. In Unity Hub: Projects > Add > Add project from disk, and choose:" -ForegroundColor Green
  Write-Host "  $project"
} finally {
  Remove-Item $work -Recurse -Force
}
