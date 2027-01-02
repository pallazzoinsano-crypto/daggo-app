#Requires -Version 5.1
<#
Gera os APKs do Daggo PDV, do Daggo Entregas e do Daggo Produção a partir do código web do projeto.
Requisitos: JDK 17+ e Android SDK (build-tools + platform) instalados nesta máquina.
Exemplo:
  powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1
  powershell -ExecutionPolicy Bypass -File mobile\build-apk.ps1 -Only pdv
#>
[CmdletBinding()]
param(
    [ValidateSet('all', 'pdv', 'entregas', 'producao')]
    [string]$Only = 'all',
    [string]$Version = '',
    [string]$OutputDir = 'D:\Daggo Instaladores\APK',
    [string]$Keystore = 'D:\Daggo Instaladores\APK\keystore\daggo-mobile.keystore',
    [string]$KeystoreAlias = 'daggo',
    [string]$KeystorePass = $env:DAGGO_KEYSTORE_PASS
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$androidSrcDir = Join-Path $PSScriptRoot 'android'

function Find-JavaHome {
    $candidates = @()
    if ($env:JAVA_HOME) { $candidates += $env:JAVA_HOME }
    $candidates += (Join-Path $env:USERPROFILE 'jdk-17.0.21.1+2')
    $candidates += 'C:\Program Files\Android\Android Studio\jbr'
    $candidates += 'C:\Program Files\Eclipse Adoptium'
    foreach ($c in $candidates) {
        if ($c -and (Test-Path -LiteralPath (Join-Path $c 'bin\javac.exe'))) { return $c }
    }
    $cmd = Get-Command javac.exe -ErrorAction SilentlyContinue
    if ($cmd) { return (Split-Path -Parent (Split-Path -Parent $cmd.Source)) }
    throw 'JDK (javac) não encontrado. Configure JAVA_HOME ou instale o JDK 17.'
}

function Find-Sdk {
    $candidates = @()
    if ($env:ANDROID_HOME) { $candidates += $env:ANDROID_HOME }
    if ($env:ANDROID_SDK_ROOT) { $candidates += $env:ANDROID_SDK_ROOT }
    $candidates += 'C:\Android\Sdk'
    foreach ($c in $candidates) {
        if ($c -and (Test-Path -LiteralPath (Join-Path $c 'platforms'))) { return $c }
    }
    throw 'Android SDK não encontrado. Configure ANDROID_HOME.'
}

function Invoke-Checked {
    param([string]$Exe, [string[]]$Arguments, [string]$Label)
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Label falhou (código $LASTEXITCODE)." }
}

$javaHome = Find-JavaHome
$sdk = Find-Sdk
$env:JAVA_HOME = $javaHome
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk

$buildToolsRoot = Join-Path $sdk 'build-tools'
$buildTools = Get-ChildItem -LiteralPath $buildToolsRoot -Directory |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'aapt2.exe') } |
    Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
if (-not $buildTools) { throw "build-tools do Android não encontrado em $buildToolsRoot" }
$buildToolsDir = $buildTools.FullName

$platform = Get-ChildItem -LiteralPath (Join-Path $sdk 'platforms') -Directory |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'android.jar') } |
    Sort-Object Name -Descending | Select-Object -First 1
if (-not $platform) { throw 'Nenhuma platform (android.jar) encontrada no Android SDK.' }
$androidJar = Join-Path $platform.FullName 'android.jar'

$env:Path = (Join-Path $javaHome 'bin') + ';' + $buildToolsDir + ';' + (Join-Path $sdk 'platform-tools') + ';' + $env:Path

$aapt2 = Join-Path $buildToolsDir 'aapt2.exe'
$zipalign = Join-Path $buildToolsDir 'zipalign.exe'
$d8 = Join-Path $buildToolsDir 'd8.bat'
$apksigner = Join-Path $buildToolsDir 'apksigner.bat'
$javac = Join-Path $javaHome 'bin\javac.exe'

if (-not (Test-Path -LiteralPath $Keystore)) {
    throw "Keystore não encontrado: $Keystore. Use o keystore estável do Daggo (não gere outro sem necessidade)."
}
if (-not $KeystorePass) {
    $passFile = Join-Path (Split-Path -Parent $Keystore) 'senha.txt'
    if (Test-Path -LiteralPath $passFile) {
        $KeystorePass = (Get-Content -LiteralPath $passFile -Raw).Trim()
    }
}
if (-not $KeystorePass) { throw 'Informe a senha do keystore em DAGGO_KEYSTORE_PASS ou no arquivo senha.txt ao lado do keystore.' }

if (-not (Test-Path -LiteralPath $OutputDir)) {
    New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
}

$javaTemplate = [System.IO.File]::ReadAllText((Join-Path $androidSrcDir 'MainActivity.java.template'), [System.Text.Encoding]::UTF8)
$providerTemplate = [System.IO.File]::ReadAllText((Join-Path $androidSrcDir 'UpdateFileProvider.java.template'), [System.Text.Encoding]::UTF8)
$manifestTemplate = [System.IO.File]::ReadAllText((Join-Path $androidSrcDir 'AndroidManifest.xml.template'), [System.Text.Encoding]::UTF8)
$stylesXml = [System.IO.File]::ReadAllText((Join-Path $androidSrcDir 'styles.xml'), [System.Text.Encoding]::UTF8)

if (-not $Version) {
    $desktopPkgPath = Join-Path $projectRoot 'desktop\package.json'
    if (Test-Path -LiteralPath $desktopPkgPath) {
        $desktopPkg = [System.IO.File]::ReadAllText($desktopPkgPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
        $Version = [string]$desktopPkg.version
    }
}
$Version = $Version.Trim().TrimStart('v', 'V')
if ($Version -notmatch '^(\d+)\.(\d+)\.(\d+)$') {
    throw "Versão inválida: '$Version'. Use o formato MAIOR.MENOR.CORRECAO (ex.: 1.0.5) ou informe -Version."
}
$VersionName = $Version
$AndroidVersionCode = ([int]$Matches[1] * 1000000) + ([int]$Matches[2] * 10000) + ([int]$Matches[3] * 100)
if ($AndroidVersionCode -lt 1) { throw "Versão inválida para versionCode: $Version" }

$apps = @(
    [ordered]@{
        Key = 'pdv'
        Package = 'br.com.daggoquimica.pdv'
        Label = 'Daggo PDV'
        StartUrl = 'file:///android_asset/www/pdv.html'
        Icon = Join-Path $androidSrcDir 'icons\pdv-192.png'
        BaseName = 'Daggo-PDV'
        UpdateAsset = 'Daggo-PDV.apk'
        MainHtml = 'pdv.html'
        Files = @('ia.css', 'ia.js', 'pwa-update.js', 'daggo-config.js', 'icon.svg', 'pdv.html', 'pdv.css', 'pdv.js', 'manifest-pdv.webmanifest')
        Dirs = @('assets', 'icons')
    },
    [ordered]@{
        Key = 'entregas'
        Package = 'br.com.daggoquimica.entregas'
        Label = 'Daggo Entregas'
        StartUrl = 'file:///android_asset/www/entregador.html'
        Icon = Join-Path $androidSrcDir 'icons\entregas-192.png'
        BaseName = 'Daggo-Entregas'
        UpdateAsset = 'Daggo-Entregas.apk'
        MainHtml = 'entregador.html'
        Files = @('ia.css', 'ia.js', 'pwa-update.js', 'daggo-config.js', 'icon.svg', 'entregador.html', 'entregador.css', 'entregador.js', 'manifest-entregador.webmanifest')
        Dirs = @('assets', 'icons', 'vendor\leaflet')
    },
    [ordered]@{
        Key = 'producao'
        Package = 'br.com.daggoquimica.producao'
        Label = 'Daggo Produção'
        StartUrl = 'file:///android_asset/www/producao.html'
        Icon = Join-Path $androidSrcDir 'icons\producao-192.png'
        BaseName = 'Daggo-Producao'
        UpdateAsset = 'Daggo-Producao.apk'
        MainHtml = 'producao.html'
        Files = @('daggo-config.js', 'producao.html')
        Dirs = @()
    }
)

if ($Only -ne 'all') {
    $apps = @($apps | Where-Object { $_.Key -eq $Only })
}

function Copy-ProjectItem {
    param([string]$RelativePath, [string]$DestRoot)
    $src = Join-Path $projectRoot $RelativePath
    if (-not (Test-Path -LiteralPath $src)) { throw "Arquivo/pasta do projeto não encontrado: $src" }
    $target = Join-Path $DestRoot $RelativePath
    $parent = Split-Path -Parent $target
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    if ((Get-Item -LiteralPath $src).PSIsContainer) {
        Copy-Item -LiteralPath $src -Destination $parent -Recurse -Force
    } else {
        Copy-Item -LiteralPath $src -Destination $target -Force
    }
}

function Convert-HtmlForApk {
    param([string]$HtmlPath)
    $html = [System.IO.File]::ReadAllText($HtmlPath, [System.Text.Encoding]::UTF8)
    # Sem fontes externas: o app precisa abrir rápido e bonito também offline.
    $html = [regex]::Replace($html, '(?im)^[ \t]*<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>\r?\n?', '')
    # Remove ?v=NN dos arquivos locais (asset file://).
    $html = [regex]::Replace($html, '(href|src)="([^"?]+)\?v=\d+"', '$1="$2"')
    # injeta a ponte de servidor/API do APK antes dos scripts do app.
    if ($html -notmatch 'src="daggo-config\.js"') {
        $inject = '<script src="daggo-config.js"></script>'
        $anchor = '<script src="ia.js"></script>'
        if ($html.Contains($anchor)) {
            $html = $html.Replace($anchor, $inject + "`r`n  " + $anchor)
        } elseif ($html.Contains('<script')) {
            $html = $html.Replace('<script', $inject + "`r`n  <script")
        } else {
            $html = $html.Replace('</body>', $inject + "`r`n</body>")
        }
    }
    [System.IO.File]::WriteAllText($HtmlPath, $html, [System.Text.UTF8Encoding]::new($false))
}

function Add-FilesToApk {
    param([string]$ApkPath, [string]$SourceDir, [string]$EntryPrefix)
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $sourceRoot = (Get-Item -LiteralPath $SourceDir).FullName.TrimEnd('\', '/')
    $zip = [System.IO.Compression.ZipFile]::Open($ApkPath, [System.IO.Compression.ZipArchiveMode]::Update)
    try {
        $files = Get-ChildItem -LiteralPath $sourceRoot -Recurse -File
        foreach ($file in $files) {
            $relative = $file.FullName.Substring($sourceRoot.Length + 1).Replace('\', '/')
            $entryName = "$EntryPrefix/$relative"
            $entry = $zip.CreateEntry($entryName, [System.IO.Compression.CompressionLevel]::Optimal)
            $stream = $entry.Open()
            try {
                $bytes = [System.IO.File]::ReadAllBytes($file.FullName)
                $stream.Write($bytes, 0, $bytes.Length)
            } finally {
                $stream.Dispose()
            }
        }
    } finally {
        $zip.Dispose()
    }
}

function Add-DexToApk {
    param([string]$ApkPath, [string]$DexPath)
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::Open($ApkPath, [System.IO.Compression.ZipArchiveMode]::Update)
    try {
        $entry = $zip.CreateEntry('classes.dex', [System.IO.Compression.CompressionLevel]::Optimal)
        $stream = $entry.Open()
        try {
            $bytes = [System.IO.File]::ReadAllBytes($DexPath)
            $stream.Write($bytes, 0, $bytes.Length)
        } finally {
            $stream.Dispose()
        }
    } finally {
        $zip.Dispose()
    }
}

$buildRoot = Join-Path $env:TEMP 'daggo-mobile-build'
if (Test-Path -LiteralPath $buildRoot) { Remove-Item -LiteralPath $buildRoot -Recurse -Force }
New-Item -ItemType Directory -Force -Path $buildRoot | Out-Null

foreach ($app in $apps) {
    Write-Host "`n=== Gerando $($app.BaseName) $VersionName (versionCode $AndroidVersionCode) ===" -ForegroundColor Cyan
    $work = Join-Path $buildRoot $app.Key
    $srcDir = Join-Path $work 'src'
    $classesDir = Join-Path $work 'classes'
    $dexDir = Join-Path $work 'dex'
    $resDir = Join-Path $work 'res'
    $assetsDir = Join-Path $work 'assets'
    $wwwDir = Join-Path $assetsDir 'www'
    $genDir = Join-Path $work 'gen'
    foreach ($d in @($srcDir, $classesDir, $dexDir, (Join-Path $resDir 'values'), (Join-Path $resDir 'mipmap-xxxhdpi'), $wwwDir, $genDir)) {
        New-Item -ItemType Directory -Force -Path $d | Out-Null
    }

    # 1) assets web atuais do projeto
    foreach ($f in $app.Files) { Copy-ProjectItem -RelativePath $f -DestRoot $wwwDir }
    foreach ($d in $app.Dirs) { Copy-ProjectItem -RelativePath $d -DestRoot $wwwDir }
    Convert-HtmlForApk -HtmlPath (Join-Path $wwwDir $app.MainHtml)

    # 2) recursos Android
    $manifestPath = Join-Path $work 'AndroidManifest.xml'
    $manifest = $manifestTemplate.Replace('__PACKAGE__', $app.Package).Replace('__VERSION_CODE__', [string]$AndroidVersionCode).Replace('__VERSION_NAME__', $VersionName)
    [System.IO.File]::WriteAllText($manifestPath, $manifest, [System.Text.UTF8Encoding]::new($false))
    [System.IO.File]::WriteAllText((Join-Path $resDir 'values\styles.xml'), $stylesXml, [System.Text.UTF8Encoding]::new($false))
    $stringsXml = "<?xml version=`"1.0`" encoding=`"utf-8`"?>`r`n<resources>`r`n    <string name=`"app_name`">$($app.Label)</string>`r`n</resources>`r`n"
    [System.IO.File]::WriteAllText((Join-Path $resDir 'values\strings.xml'), $stringsXml, [System.Text.UTF8Encoding]::new($false))
    Copy-Item -LiteralPath $app.Icon -Destination (Join-Path $resDir 'mipmap-xxxhdpi\ic_launcher.png') -Force

    # 3) compila Java
    $subPath = $app.Package.Replace('.', '\')
    $javaDir = Join-Path $srcDir $subPath
    New-Item -ItemType Directory -Force -Path $javaDir | Out-Null
    $javaFile = Join-Path $javaDir 'MainActivity.java'
    $javaSource = $javaTemplate.Replace('__PACKAGE__', $app.Package).Replace('__START_URL__', $app.StartUrl).Replace('__UPDATE_ASSET__', $app.UpdateAsset)
    [System.IO.File]::WriteAllText($javaFile, $javaSource, [System.Text.UTF8Encoding]::new($false))
    $providerFile = Join-Path $javaDir 'UpdateFileProvider.java'
    $providerSource = $providerTemplate.Replace('__PACKAGE__', $app.Package)
    [System.IO.File]::WriteAllText($providerFile, $providerSource, [System.Text.UTF8Encoding]::new($false))
    Invoke-Checked -Exe $javac -Label 'javac' -Arguments @('-encoding', 'UTF-8', '-source', '8', '-target', '8', '-bootclasspath', $androidJar, '-classpath', $androidJar, '-d', $classesDir, $javaFile, $providerFile)

    # 4) compila recursos e monta APK base (sem dex)
    $resZip = Join-Path $work 'res.zip'
    Invoke-Checked -Exe $aapt2 -Label 'aapt2 compile' -Arguments @('compile', '--dir', $resDir, '-o', $resZip)
    $unsignedApk = Join-Path $work 'unsigned.apk'
    Invoke-Checked -Exe $aapt2 -Label 'aapt2 link' -Arguments @('link', '-o', $unsignedApk, '-I', $androidJar, '--manifest', $manifestPath, '--auto-add-overlay', $resZip)

    # 4.1) adiciona os assets web com caminhos usando "/" (o aapt2 no Windows usa "\" ao ler -A)
    Add-FilesToApk -ApkPath $unsignedApk -SourceDir $wwwDir -EntryPrefix 'assets/www'

    # 5) compila classes para dex e adiciona ao APK
    $classFiles = @(Get-ChildItem -LiteralPath $classesDir -Recurse -File -Filter '*.class' | ForEach-Object { $_.FullName })
    $d8Args = @('--release', '--min-api', '24', '--lib', $androidJar, '--output', $dexDir) + $classFiles
    Invoke-Checked -Exe $d8 -Label 'd8' -Arguments $d8Args
    $dexPath = Join-Path $dexDir 'classes.dex'
    if (-not (Test-Path -LiteralPath $dexPath)) { throw 'classes.dex não foi gerado pelo d8.' }
    Add-DexToApk -ApkPath $unsignedApk -DexPath $dexPath

    # 6) alinha e assina (v2/v3, minSdk 24)
    $alignedApk = Join-Path $work 'aligned.apk'
    Invoke-Checked -Exe $zipalign -Label 'zipalign' -Arguments @('-f', '-p', '4', $unsignedApk, $alignedApk)
    $signedApk = Join-Path $work 'signed.apk'
    if (Test-Path -LiteralPath $signedApk) { Remove-Item -LiteralPath $signedApk -Force }
    Invoke-Checked -Exe $apksigner -Label 'apksigner' -Arguments @(
        'sign', '--ks', $Keystore, '--ks-key-alias', $KeystoreAlias,
        '--ks-pass', "pass:$KeystorePass", '--key-pass', "pass:$KeystorePass",
        '--v1-signing-enabled', 'false', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
        '--out', $signedApk, $alignedApk
    )
    Invoke-Checked -Exe $apksigner -Label 'apksigner verify' -Arguments @('verify', '--verbose', '--print-certs', $signedApk) | Out-Null

    # 7) publica na pasta de instaladores
    $versioned = Join-Path $OutputDir "$($app.BaseName)-$VersionName.apk"
    $latest = Join-Path $OutputDir "$($app.BaseName).apk"
    Copy-Item -LiteralPath $signedApk -Destination $versioned -Force
    Copy-Item -LiteralPath $signedApk -Destination $latest -Force
    $size = (Get-Item -LiteralPath $versioned).Length
    Write-Host "OK: $versioned ($size bytes)" -ForegroundColor Green
    Write-Host "OK: $latest (cópia atual)" -ForegroundColor Green
}

Write-Host "`nConcluído." -ForegroundColor Green
