[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$cache = Join-Path $env:LOCALAPPDATA 'travel-map/style'
$public = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../public/basemap'))
$fonts = Join-Path $public 'fonts'
$sprites = Join-Path $public 'sprites'
foreach ($dir in @($cache, $fonts, $sprites)) { [IO.Directory]::CreateDirectory($dir) | Out-Null }

function Get-AssetPack([string]$Key, [string]$ETag) {
    $archive = Join-Path $cache ($Key.Replace('/', '-') + '.tar.gz')
    if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive -Algorithm MD5).Hash -ne $ETag) {
        & curl.exe --fail --location --retry 2 --output "$archive.partial" "https://assets.openfreemap.com/$Key.tar.gz"
        if ($LASTEXITCODE -ne 0) { throw "Could not download $Key." }
        if ((Get-FileHash -LiteralPath "$archive.partial" -Algorithm MD5).Hash -ne $ETag) {
            throw "The upstream asset pack changed. Check the style and asset versions together: $Key"
        }
        Move-Item -Force -LiteralPath "$archive.partial" -Destination $archive
    }
    return $archive
}

$fontPack = Get-AssetPack 'fonts/ofm' '4ce82864421c57d4df656a879c3a4dfe'
$spritePack = Get-AssetPack 'sprites/ofm_f384' '90a6dede51a15b401ea9e559b8a054bd'
& tar.exe -xzf $fontPack -C $fonts --strip-components 1 'ofm/Noto Sans Regular' 'ofm/Noto Sans Bold' 'ofm/Noto Sans Italic'
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the three Positron font stacks.' }
& tar.exe -xzf $spritePack -C $sprites --strip-components 1 'ofm_f384/ofm.json' 'ofm_f384/ofm.png' 'ofm_f384/ofm@2x.json' 'ofm_f384/ofm@2x.png'
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the Positron sprite atlases.' }

# Some distributions precompress individual glyphs for their web server.
# Static Hosting serves .pbf directly, so store the decoded protobuf bytes.
foreach ($glyph in Get-ChildItem -LiteralPath $fonts -Filter '*.pbf' -File -Recurse) {
    $stream = $glyph.OpenRead()
    try {
        if ($stream.ReadByte() -ne 0x1f -or $stream.ReadByte() -ne 0x8b) { continue }
        $stream.Position = 0
        $gzip = [IO.Compression.GzipStream]::new($stream, 'Decompress')
        $decoded = [IO.File]::Create($glyph.FullName + '.partial')
        try { $gzip.CopyTo($decoded) } finally { $decoded.Dispose(); $gzip.Dispose() }
    } finally { $stream.Dispose() }
    Move-Item -Force -LiteralPath ($glyph.FullName + '.partial') -Destination $glyph.FullName
}
foreach ($dir in @($fonts, $sprites)) {
    $measurement = Get-ChildItem -LiteralPath $dir -File -Recurse | Measure-Object -Property Length -Sum
    Write-Output "$dir : $($measurement.Count) files, $($measurement.Sum) bytes"
}
