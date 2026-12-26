[CmdletBinding()]
param(
    [string]$Executable = 'target/release/focivelo.exe',
    [string]$Destination
)

$ErrorActionPreference = 'Stop'
$binary = (Resolve-Path -LiteralPath $Executable).Path
if (!$Destination) {
    $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($binary).ProductVersion
    if ($version -notmatch '^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$') {
        throw 'Informe -Destination para um executável sem versão de produto.'
    }
    $Destination = "output/distribuicao/Focivelo-$version-Windows-x64-portable.zip"
}
$zip = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $zip) {
    throw "O arquivo de destino já existe. Escolha outro caminho com -Destination."
}
Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem
New-Item -ItemType Directory -Path (Split-Path -Parent $zip) -Force | Out-Null
$stream = [IO.File]::Open($zip, [IO.FileMode]::CreateNew)
try {
    $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $true)
    try {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $binary, 'Focivelo.exe') | Out-Null
        $archive.CreateEntry('portable.flag') | Out-Null
        $readme = $archive.CreateEntry('LEIA-ME.txt')
        $writer = [IO.StreamWriter]::new($readme.Open(), [Text.UTF8Encoding]::new($true))
        try {
            $writer.WriteLine(@'
Focivelo portátil
Extraia o ZIP para uma pasta em que você tenha permissão de gravação.
Abra Focivelo.exe. O WebView2 Runtime precisa estar instalado no Windows.
Os dados são criados na pasta Focivelo-dados, ao lado do executável.
Para mover ou copiar os dados, encerre o Focivelo antes de mover a pasta inteira.
'@)
        } finally {
            $writer.Dispose()
        }
    } finally {
        $archive.Dispose()
    }
} finally {
    $stream.Dispose()
}
Get-FileHash -LiteralPath $zip -Algorithm SHA256
