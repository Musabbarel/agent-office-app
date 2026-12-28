# Installs Agent Office on Windows (PowerShell 5.1 and 7), without administrator rights.
#   irm https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.ps1 | iex
# Options (e.g. `& ([scriptblock]::Create((irm ...))) -NoBrowser` or `.\install.ps1 -Uninstall`):
#   -NoBrowser  do not open the office afterwards
#   -Uninstall  remove Agent Office and what it set up
[CmdletBinding()]
param(
  [switch]$NoBrowser,
  [switch]$Uninstall,
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs
)

& {
  param([bool]$NoBrowserFlag, [bool]$UninstallFlag, [string[]]$Rest)
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'

  foreach ($arg in $Rest) {
    if ($null -eq $arg -or $arg -eq '') { continue }
    switch ($arg) {
      '--no-browser' { $NoBrowserFlag = $true }
      '--uninstall' { $UninstallFlag = $true }
      default { throw "agent-office: unknown option: $arg" }
    }
  }

  if ($env:OS -ne 'Windows_NT') {
    throw 'agent-office: this installer supports Windows only; use install.sh on Linux and macOS'
  }

  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $repo = 'Musabbarel/agent-office-app'
  $baseUrl = if ($env:AGENT_OFFICE_BASE_URL) {
    $env:AGENT_OFFICE_BASE_URL.TrimEnd('/', '\')
  } else {
    "https://github.com/$repo/releases/latest/download"
  }

  $localAppData = if ($env:LOCALAPPDATA) {
    $env:LOCALAPPDATA
  } elseif ($HOME) {
    Join-Path $HOME 'AppData\Local'
  } else {
    throw 'agent-office: LOCALAPPDATA is not set'
  }
  $dest = Join-Path $localAppData 'agent-office'
  $binDir = Join-Path $dest 'bin'

  function Normalize-PathEntry([string]$Entry) {
    return $Entry.Trim().Trim('"').TrimEnd('\', '/').ToLowerInvariant()
  }

  function Update-UserPath([string]$Dir, [bool]$Add) {
    $wanted = Normalize-PathEntry $Dir
    $sessionParts = @($env:Path -split ';' | Where-Object { $_.Trim() -ne '' })
    if ($Add) {
      if (-not ($sessionParts | Where-Object { (Normalize-PathEntry $_) -eq $wanted })) {
        $env:Path = "$Dir;$env:Path"
      }
    } else {
      $env:Path = ($sessionParts | Where-Object { (Normalize-PathEntry $_) -ne $wanted }) -join ';'
    }

    if ($env:AGENT_OFFICE_SKIP_USER_PATH -eq '1') { return }
    $reg = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    if ($null -eq $reg) { return }
    try {
      $raw = [string]$reg.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
      $parts = @($raw -split ';' | Where-Object { $_.Trim() -ne '' })
      $has = [bool]($parts | Where-Object { (Normalize-PathEntry $_) -eq $wanted })
      if ($Add -and -not $has) {
        $next = (@($parts) + @($Dir)) -join ';'
        $reg.SetValue('Path', $next, [Microsoft.Win32.RegistryValueKind]::ExpandString)
      } elseif (-not $Add -and $has) {
        $kept = @($parts | Where-Object { (Normalize-PathEntry $_) -ne $wanted })
        if ($kept.Count -gt 0) {
          $reg.SetValue('Path', ($kept -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
        } else {
          $reg.DeleteValue('Path', $false)
        }
      }
    } finally {
      $reg.Close()
    }
  }

  function Remove-Tree([string]$Path) {
    for ($i = 0; $i -lt 10 -and (Test-Path -LiteralPath $Path); $i++) {
      try {
        Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction Stop
        return
      } catch {
        if ($i -eq 9) { throw }
        Start-Sleep -Milliseconds 200
      }
    }
  }

  if ($UninstallFlag) {
    $mainJs = Join-Path $dest 'dist\cli\main.js'
    if (Test-Path -LiteralPath $mainJs) {
      $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
      if ($nodeCmd) {
        & $nodeCmd.Source $mainJs deinit --purge
        if ($LASTEXITCODE -ne 0) { Write-Host 'Could not remove the hooks; see above.' }
      }
      Update-UserPath -Dir $binDir -Add $false
      Remove-Tree $dest
      Write-Host "Removed $dest"
    } else {
      Update-UserPath -Dir $binDir -Add $false
      Write-Host 'Agent Office is not installed.'
    }
    return
  }

  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  $nodeOk = $false
  if ($nodeCmd) {
    & $nodeCmd.Source -e "const [a, b] = process.versions.node.split('.').map(Number); process.exit(a > 22 || (a === 22 && b >= 1) ? 0 : 1)" 2>$null
    $nodeOk = ($LASTEXITCODE -eq 0)
  }
  if (-not $nodeOk) {
    $found = if ($nodeCmd) { " (found $((& $nodeCmd.Source -v 2>$null)))" } else { '' }
    Write-Host "Agent Office needs Node.js 22.1 or newer$found."
    Write-Host 'Get it with winget (winget install OpenJS.NodeJS.LTS) or from https://nodejs.org/en/download, open a new terminal and run this again.'
    throw 'agent-office: Node.js 22.1 or newer is required'
  }

  function Fetch-ReleaseFile([string]$FileName, [string]$Folder) {
    $outFile = Join-Path $Folder $FileName
    if ($baseUrl -match '^file://') {
      $src = Join-Path ([uri]$baseUrl).LocalPath $FileName
      if (-not (Test-Path -LiteralPath $src)) { throw "agent-office: could not find $FileName in $baseUrl" }
      Copy-Item -LiteralPath $src -Destination $outFile -Force
      return
    }
    if (Test-Path -LiteralPath $baseUrl) {
      $src = Join-Path $baseUrl $FileName
      if (-not (Test-Path -LiteralPath $src)) { throw "agent-office: could not find $FileName in $baseUrl" }
      Copy-Item -LiteralPath $src -Destination $outFile -Force
      return
    }
    try {
      Invoke-WebRequest -Uri "$baseUrl/$FileName" -OutFile $outFile -UseBasicParsing
      return
    } catch {
      if (-not $env:AGENT_OFFICE_BASE_URL -and (Get-Command gh -ErrorAction SilentlyContinue)) {
        & gh release download -R $repo -p $FileName -D $Folder --clobber
        if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $outFile)) { return }
      }
      throw "agent-office: could not download $FileName from $baseUrl"
    }
  }

  function Download-Verified([string]$FileName, [string]$Folder) {
    Write-Host "Downloading $FileName"
    Fetch-ReleaseFile -FileName $FileName -Folder $Folder
    if ($env:AGENT_OFFICE_SUMS) {
      # Set by `agent-office update`: the signed list counts, not the checksum next to the download.
      $sumText = [string](Get-Content -LiteralPath $env:AGENT_OFFICE_SUMS |
        Where-Object { $_ -match ('^[0-9a-f]{64}  ' + [regex]::Escape($FileName) + '$') } | Select-Object -First 1)
      if (-not $sumText) { throw "agent-office: $FileName is not in the signed list of this release; nothing was installed" }
    } else {
      Fetch-ReleaseFile -FileName "$FileName.sha256" -Folder $Folder
      $sumText = (Get-Content -LiteralPath (Join-Path $Folder "$FileName.sha256") -Raw).Trim()
    }
    if ($sumText -notmatch '^([0-9a-fA-F]{64})\s+') {
      throw "agent-office: invalid checksum file for $FileName"
    }
    $expected = $Matches[1].ToLowerInvariant()
    $actual = (Get-FileHash -LiteralPath (Join-Path $Folder $FileName) -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $expected) {
      throw "agent-office: checksum of $FileName does not match; nothing was installed"
    }
  }

  $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("agent-office-" + [System.Guid]::NewGuid().ToString('N'))
  [void](New-Item -ItemType Directory -Path $tmp -Force)
  Push-Location
  try {
    Fetch-ReleaseFile -FileName 'latest.txt' -Folder $tmp
    $version = (Get-Content -LiteralPath (Join-Path $tmp 'latest.txt') -Raw).Trim()
    if ($version -notmatch '^[0-9.]+$' -or $version -eq '') {
      throw "agent-office: unexpected version number: $version"
    }

    $archive = "agent-office-$version-windows.zip"
    Download-Verified -FileName $archive -Folder $tmp

    if (Test-Path -LiteralPath $dest) {
      $pkg = Join-Path $dest 'package.json'
      $isOurs = (Test-Path -LiteralPath $pkg) -and ((Get-Content -LiteralPath $pkg -Raw) -match '"name"\s*:\s*"agent-office"')
      if (-not $isOurs) {
        throw "agent-office: $dest exists and is not an Agent Office installation"
      }
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $unpack = Join-Path $tmp 'unpack'
    [System.IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $tmp $archive), $unpack)
    $staged = Join-Path $unpack "agent-office-$version"
    if (-not (Test-Path -LiteralPath (Join-Path $staged 'dist\cli\main.js'))) {
      throw "agent-office: invalid archive layout in $archive"
    }

    $stagedBin = Join-Path $staged 'bin'
    [void](New-Item -ItemType Directory -Path $stagedBin -Force)
    $shimContent = "@echo off`r`nnode ""%~dp0..\dist\cli\main.js"" %*`r`n"
    [System.IO.File]::WriteAllText((Join-Path $stagedBin 'agent-office.cmd'), $shimContent, [System.Text.Encoding]::ASCII)

    [void](New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force)
    $destNew = "$dest.new"
    if (Test-Path -LiteralPath $destNew) { Remove-Tree $destNew }
    Move-Item -LiteralPath $staged -Destination $destNew
    # An update while the office runs: stop it first, then move the old folder aside in one step, so that a file
    # still in use leaves the old installation whole.
    $destOld = "$dest.old"
    if (Test-Path -LiteralPath $destOld) { Remove-Tree $destOld }
    if (Test-Path -LiteralPath $dest) {
      $oldMain = Join-Path $dest 'dist\cli\main.js'
      if (Test-Path -LiteralPath $oldMain) { & $nodeCmd.Source $oldMain stop }
      Set-Location -LiteralPath $tmp
      [System.IO.Directory]::Move($dest, $destOld)
    }
    Move-Item -LiteralPath $destNew -Destination $dest
    if (Test-Path -LiteralPath $destOld) {
      try { Remove-Tree $destOld } catch { Write-Host "Could not remove $destOld; delete it later." }
    }

    Update-UserPath -Dir $binDir -Add $true
    Write-Host "Installed $dest"
  } finally {
    Pop-Location
    if (Test-Path -LiteralPath $tmp) { Remove-Tree $tmp }
  }

  $initArgs = @('init') + $(if ($NoBrowserFlag) { @('--no-browser') } else { @() })
  & $nodeCmd.Source (Join-Path $dest 'dist\cli\main.js') @initArgs
  if ($LASTEXITCODE -ne 0) {
    throw 'agent-office: init failed'
  }
} -NoBrowserFlag ([bool]$NoBrowser) -UninstallFlag ([bool]$Uninstall) -Rest $ExtraArgs
