[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]+(-[a-z0-9]+)*$')][string]$Name,
    [Parameter(Mandatory)][ValidateCount(1,2)][ValidatePattern('^[a-z0-9-]+(/[a-z0-9-]+)*$')][string[]]$Source,
    [Parameter(Mandatory)][string]$Bounds,
    [switch]$CacheOnly
)

$ErrorActionPreference = 'Stop'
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
$output = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../dist-tiles'))
$sourcePaths = @(switch ($Source) {
    'bayern' { 'europe/germany/bayern' }
    default { if ($_.Contains('/')) { $_ } else { "europe/$_" } }
})
if ($sourcePaths.Count -eq 2 -and $sourcePaths[0] -eq $sourcePaths[1]) {
    throw 'Select two distinct extracts to merge.'
}
$osmosis = Join-Path $cache 'tools/osmosis-0.49.2/bin/osmosis.bat'
if ($sourcePaths.Count -eq 2 -and !(Test-Path -LiteralPath $osmosis -PathType Leaf)) {
    throw "The two-source build requires Osmosis 0.49.2 at $osmosis."
}
$jar = Join-Path $cache 'planetiler-0.10.2.jar'
$jarDigest = 'f310bd0413e2e4512b27f4046d418664e8e1d3bf31603c2a70e23de06c167e4d'

function Get-CachedFile([string]$Url, [string]$Path, [string]$Sha256) {
    $file = Get-Item -LiteralPath $Path -ErrorAction SilentlyContinue
    if ($file -and $file.Length -gt 0 -and ($CacheOnly -or $file.LastWriteTimeUtc -gt [datetime]::UtcNow.AddDays(-7))) {
        if (!$Sha256 -or (Get-FileHash -LiteralPath $Path).Hash -eq $Sha256) { return }
    }
    if ($CacheOnly) { throw "Required file missing or invalid in local cache: $Path" }
    $partial = "$Path.partial"
    & curl.exe --fail --location --retry 2 --output $partial $Url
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
    if ($sourcePaths.Count -eq 2) {
        $hashes = foreach ($path in $inputs) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash }
        $osm = Join-Path $cache ('osmosis-0.49.2-' + ($hashes -join '-') + '.osm.pbf')
        if ((Test-Path -LiteralPath $osm -PathType Leaf) -and (Get-Item -LiteralPath $osm).Length -gt 0) {
            Write-Host "Reusing merged PBF: $osm"
        } else {
            if ($CacheOnly) { throw "Merged PBF missing or invalid in local cache: $osm" }
            $timer = [Diagnostics.Stopwatch]::StartNew()
            $partial = "$osm.partial"
            & $osmosis --read-pbf "file=$($inputs[0])" --read-pbf "file=$($inputs[1])" --merge conflictResolutionMethod=version --write-pbf "file=$partial"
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
        $downloadOption = if ($CacheOnly) { '--download=false' } else { '--download' }
        & $java '-Xmx2g' -jar $jar $downloadOption --force "--osm-path=$osm" "--bounds=$Bounds" "--output=$staged"
        if ($LASTEXITCODE -ne 0) { throw "Planetiler exited with code $LASTEXITCODE." }
        Write-Host "Planetiler elapsed: $($timer.Elapsed)."
    } finally {
        Pop-Location
    }
    $file = Get-Item -LiteralPath $staged
    if ($file.Length -lt 127) { throw 'Planetiler produced an incomplete PMTiles archive.' }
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
    $json
} finally {
    $lock.Dispose()
}
