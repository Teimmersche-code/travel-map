[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]+(-[a-z0-9]+)*$')][string]$Name,
    [Parameter(Mandatory)][string[]]$Source,
    [Parameter(Mandatory)][string]$Bounds,
    [switch]$NoDeploy
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$project = 'travel-map-ba5ce'
if ($Name -cnotmatch '^[a-z0-9]+(-[a-z0-9]+)*$') { throw 'Use a lowercase place name.' }
$Source = @($Source | ForEach-Object { $_.Split(',') })
if ($Source.Count -lt 1 -or $Source.Count -gt 4 -or @($Source | Where-Object { $_ -cnotmatch '^[a-z0-9-]+(/[a-z0-9-]+)*$' }).Count) {
    throw 'Specify 1 to 4 Geofabrik extract names or paths.'
}
if (!$NoDeploy) {
    $firebase = (Get-Command firebase.cmd -ErrorAction Stop).Source
    $projects = & $firebase projects:list --json --non-interactive
    if ($LASTEXITCODE -ne 0 -or $project -notin (($projects -join "`n" | ConvertFrom-Json).result.projectId)) {
        throw 'Firebase CLI must be signed in with access to travel-map-ba5ce.'
    }
}
$java = (Get-Command java -CommandType Application).Source
$version = & $java --version
if ($LASTEXITCODE -ne 0 -or $version[0] -notmatch '^(?:openjdk|java) (\d+)' -or [int]$Matches[1] -lt 21) {
    throw 'Java 21 or later is required.'
}
$culture = [Globalization.CultureInfo]::InvariantCulture
$bbox = @($Bounds.Split(',') | ForEach-Object {
    [double]::Parse($_, [Globalization.NumberStyles]::Float, $culture)
})
if ($bbox.Count -ne 4 -or ($bbox | Where-Object { [double]::IsNaN($_) }) -or
    $bbox[0] -lt -180 -or $bbox[2] -gt 180 -or $bbox[1] -lt -85.051129 -or $bbox[3] -gt 85.051129 -or
    $bbox[0] -ge $bbox[2] -or $bbox[1] -ge $bbox[3]) {
    throw 'Bounds must specify west,south,east,north in Web Mercator coverage.'
}

$cache = Join-Path $env:LOCALAPPDATA 'travel-map'
$output = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../dist-tiles'))
$sourcePaths = @(switch ($Source) {
    'japan' { 'asia/japan' }
    'bayern' { 'europe/germany/bayern' }
    default { if ($_.Contains('/')) { $_ } else { "europe/$_" } }
})
if (@($sourcePaths | Sort-Object -Unique).Count -ne $sourcePaths.Count) {
    throw 'Select distinct extracts to merge.'
}
$osmosis = Join-Path $cache 'tools/osmosis-0.49.2/bin/osmosis.bat'
if ($sourcePaths.Count -gt 1 -and !(Test-Path -LiteralPath $osmosis -PathType Leaf)) {
    throw "A multi-source build requires Osmosis 0.49.2 at $osmosis."
}
$jar = Join-Path $cache 'planetiler-0.10.2.jar'
$jarDigest = 'f310bd0413e2e4512b27f4046d418664e8e1d3bf31603c2a70e23de06c167e4d'

# Allow room for inputs, a merged extract and Planetiler scratch files.
$drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($cache))
if ($drive.AvailableFreeSpace -lt 8GB) { throw 'At least 8 GiB of free scratch space is required.' }

function Get-CachedFile([string]$Url, [string]$Path, [string]$Sha256) {
    $file = Get-Item -LiteralPath $Path -ErrorAction SilentlyContinue
    if ($file -and $file.Length -gt 0 -and ($Sha256 -or $file.LastWriteTimeUtc -gt [datetime]::UtcNow.AddDays(-7))) {
        if (!$Sha256 -or (Get-FileHash -LiteralPath $Path).Hash -eq $Sha256) { return }
    }
    $partial = "$Path.partial"
    if (!$Sha256 -and (Test-Path -LiteralPath $partial -PathType Leaf)) {
        # A resumed "-latest" download may straddle two Geofabrik releases.
        # Promote it only after comparing the complete file to the published checksum.
        & curl.exe --fail --silent --show-error --location --retry 2 --continue-at - --output $partial $Url
        if ($LASTEXITCODE -eq 0) {
            $checksum = & curl.exe --fail --silent --show-error --location "$Url.md5"
            if ($LASTEXITCODE -eq 0 -and "$checksum" -match '^([a-fA-F0-9]{32})\s' -and
                (Get-FileHash -LiteralPath $partial -Algorithm MD5).Hash -eq $Matches[1]) {
                Move-Item -Force -LiteralPath $partial -Destination $Path
                return
            }
        }
    }
    & curl.exe --fail --silent --show-error --location --retry 2 --output $partial $Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed: $Url" }
    if ($Sha256 -and (Get-FileHash -LiteralPath $partial).Hash -ne $Sha256) {
        throw "Checksum mismatch: $Url"
    }
    Move-Item -Force -LiteralPath $partial -Destination $Path
}

[IO.Directory]::CreateDirectory($cache) | Out-Null
[IO.Directory]::CreateDirectory($output) | Out-Null
# Planetiler and the manifest writer share a workspace across runs.
$lock = [IO.File]::Open((Join-Path $cache 'build.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    $manifest = Join-Path $output 'manifest.json'
    $regions = if (Test-Path -LiteralPath $manifest) {
        Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
    }
    Get-CachedFile "https://github.com/onthegomap/planetiler/releases/download/v0.10.2/planetiler.jar" $jar $jarDigest
    $inputs = foreach ($sourcePath in $sourcePaths) {
        $path = Join-Path $cache ($sourcePath.Replace('/', '_') + '.osm.pbf')
        Get-CachedFile "https://download.geofabrik.de/$sourcePath-latest.osm.pbf" $path
        $path
    }
    $osm = @($inputs)[0]
    if ($sourcePaths.Count -gt 1) {
        $hashes = foreach ($path in $inputs) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash }
        $digest = [Security.Cryptography.SHA256]::Create()
        try {
            $key = [BitConverter]::ToString($digest.ComputeHash([Text.Encoding]::ASCII.GetBytes(($hashes -join '-')))).Replace('-', '')
        } finally { $digest.Dispose() }
        $osm = Join-Path $cache "osmosis-0.49.2-$key.osm.pbf"
        if ((Test-Path -LiteralPath $osm -PathType Leaf) -and (Get-Item -LiteralPath $osm).Length -gt 0) {
            Write-Host "Reusing merged PBF: $osm"
        } else {
            $timer = [Diagnostics.Stopwatch]::StartNew()
            $partial = "$osm.partial"
            $mergeArgs = @('--read-pbf', "file=$($inputs[0])")
            foreach ($inputPath in $inputs[1..($inputs.Count - 1)]) {
                $mergeArgs += @('--read-pbf', "file=$inputPath", '--merge', 'conflictResolutionMethod=version')
            }
            & $osmosis @mergeArgs --write-pbf "file=$partial"
            if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $partial -PathType Leaf) -or (Get-Item -LiteralPath $partial).Length -eq 0) {
                throw 'Osmosis merge failed. Stopping before tile generation.'
            }
            Move-Item -Force -LiteralPath $partial -Destination $osm
            Write-Host "Merged PBF: $((Get-Item -LiteralPath $osm).Length) bytes in $($timer.Elapsed)."
        }
    }
    $staged = Join-Path $output "$Name.building.pmtiles"
    Push-Location -LiteralPath $cache
    try {
        $timer = [Diagnostics.Stopwatch]::StartNew()
        & $java '-Xmx2g' -jar $jar --download --force "--osm-path=$osm" "--bounds=$Bounds" "--output=$staged"
        if ($LASTEXITCODE -ne 0) { throw "Planetiler exited with code $LASTEXITCODE." }
        Write-Host "Planetiler elapsed: $($timer.Elapsed)."
    } finally {
        Pop-Location
    }
    $file = Get-Item -LiteralPath $staged
    if ($file.Length -lt 127) { throw 'Planetiler produced an incomplete PMTiles archive.' }
    if ($file.Length -gt 50000000) {
        [IO.File]::Delete($staged)
        throw 'Archive exceeds 50 MB. Reduce the bounds or split the region.'
    }
    $stream = [IO.File]::OpenRead($staged)
    try {
        $header = [byte[]]::new(8)
        if ($stream.Read($header, 0, 8) -ne 8 -or [Text.Encoding]::ASCII.GetString($header, 0, 7) -cne 'PMTiles' -or $header[7] -ne 3) {
            throw 'Planetiler output has an invalid PMTiles v3 header.'
        }
    } finally { $stream.Dispose() }
    $region = [ordered]@{
        name = $Name
        file = "$Name.pmtiles"
        bbox = $bbox
        sizeBytes = $file.Length
        builtAt = [datetime]::UtcNow.ToString('o', $culture)
    }
    $entries = @($regions | Where-Object { $_ -and $_.name -ne $Name }) + @($region)
    $json = ConvertTo-Json -InputObject $entries -Depth 4
    [IO.File]::WriteAllText("$manifest.partial", $json, [Text.UTF8Encoding]::new($false))
    $dest = Join-Path $output $region.file
    $backup = Join-Path $cache ([guid]::NewGuid().ToString() + '.pmtiles')
    $hadPrevious = Test-Path -LiteralPath $dest
    if ($hadPrevious) { [IO.File]::Replace($staged, $dest, $backup) }
    else { [IO.File]::Move($staged, $dest) }
    try {
        Move-Item -Force -LiteralPath "$manifest.partial" -Destination $manifest
    } catch {
        if ($hadPrevious) { Move-Item -Force -LiteralPath $backup -Destination $dest }
        else { [IO.File]::Delete($dest) }
        throw
    }
    if ($hadPrevious) { [IO.File]::Delete($backup) }
    Write-Host "$Name packaged: $($file.Length) bytes."
    if (!$NoDeploy) {
        Push-Location -LiteralPath $repo
        try {
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
            & npm.cmd test
            if ($LASTEXITCODE -ne 0) { throw 'Tests failed.' }
            $tiles = Join-Path $repo 'dist/tiles'
            [IO.Directory]::CreateDirectory($tiles) | Out-Null
            foreach ($entry in $entries) {
                if ($entry.file -cnotmatch '^[a-z0-9]+(-[a-z0-9]+)*\.pmtiles$') { throw 'Invalid manifest filename.' }
                $archive = Get-Item -LiteralPath (Join-Path $output $entry.file)
                if ($archive.Length -ne $entry.sizeBytes -or $archive.Length -gt 50000000) { throw 'Invalid archive size.' }
                Copy-Item -LiteralPath $archive.FullName -Destination $tiles
            }
            Copy-Item -LiteralPath $manifest -Destination $tiles
            if ((Get-Content .firebaserc -Raw | ConvertFrom-Json).projects.default -ne $project -or
                (Get-Content firebase.json -Raw | ConvertFrom-Json).hosting.site -ne $project) { throw 'Unexpected Firebase project or Hosting site.' }
            & $firebase deploy --only hosting --project $project --non-interactive
            if ($LASTEXITCODE -ne 0) { throw 'Hosting deployment failed.' }
        } finally { Pop-Location }
    }
} finally {
    $lock.Dispose()
}
