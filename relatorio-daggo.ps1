$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$out = Join-Path $root 'relatorio-daggo.txt'
$lines = New-Object System.Collections.Generic.List[string]

function Add-Line($text = '') { $lines.Add([string]$text) }
function Add-Section($title) {
  Add-Line ''
  Add-Line ('=' * 80)
  Add-Line $title
  Add-Line ('=' * 80)
}
function Add-Listing($path, $recursive = $false) {
  Add-Line "PASTA: $path"
  if (-not (Test-Path $path)) { Add-Line '(nao existe)'; return }
  $items = if ($recursive) {
    Get-ChildItem $path -Recurse -Force | Where-Object { $_.FullName -notmatch '\\node_modules(\\|$)' }
  } else {
    Get-ChildItem $path -Force
  }
  $items | Sort-Object FullName | ForEach-Object {
    $kind = if ($_.PSIsContainer) { 'PASTA' } else { 'ARQUIVO' }
    $size = if ($_.PSIsContainer) { '' } else { $_.Length }
    Add-Line ("{0}`t{1}`t{2}" -f $kind, $size, $_.FullName)
  }
}
function Add-FileContent($path) {
  Add-Line "ARQUIVO: $path"
  if (Test-Path $path) { Get-Content $path | ForEach-Object { Add-Line $_ } }
  else { Add-Line '(nao existe)' }
}
function Add-Search($title, $paths, $pattern) {
  Add-Section $title
  $found = Select-String -Path $paths -Pattern $pattern
  if (-not $found) { Add-Line '(nenhum resultado)'; return }
  $found | ForEach-Object { Add-Line ("{0}:{1}: {2}" -f $_.Path, $_.LineNumber, $_.Line.Trim()) }
}

Add-Line 'RELATORIO DO PROJETO DAGGO'
Add-Line "Gerado em: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
Add-Line "Pasta analisada: $root"
Add-Line 'Seguranca: este relatorio NAO le o conteudo do .env nem dos arquivos de dados.'

Add-Section '1. ESTRUTURA PRINCIPAL'
Add-Listing $root
Add-Listing (Join-Path $root 'backend')
Add-Listing (Join-Path $root 'backend\data') $true
Add-Listing (Join-Path $root 'desktop')
Add-Listing (Join-Path $root 'icons') $true
Add-Listing (Join-Path $root 'assets') $true
Add-Listing (Join-Path $root 'ERP') $true
Add-Listing (Join-Path $root 'Files') $true

Add-Section '2. PACKAGE.JSON DO BACKEND E DO DESKTOP'
Add-FileContent (Join-Path $root 'backend\package.json')
Add-FileContent (Join-Path $root 'desktop\package.json')

Add-Section '3. MAIN.JS DO DESKTOP'
Add-FileContent (Join-Path $root 'desktop\main.js')

Add-Section '4. SERVICE WORKER E ATUALIZACAO PWA'
Add-FileContent (Join-Path $root 'sw.js')
Add-FileContent (Join-Path $root 'pwa-update.js')

Add-Search '5. MANIFEST, SERVICE WORKER E INSTALACAO NOS HTML' @('*.html') 'manifest|serviceWorker|theme-color|apple-mobile-web-app|beforeinstallprompt'
Add-Search '6. OFFLINE, CACHE E ARMAZENAMENTO NO PDV E ENTREGADOR' @('pdv.js','entregador.js') 'localStorage|indexedDB|serviceWorker|navigator\.onLine|addEventListener\(.online|addEventListener\(.offline|CACHE|cache'
Add-Search '7. FILA DE SINCRONIZACAO E PROTECAO CONTRA DUPLICACAO' @('pdv.js','entregador.js','backend\*.mjs') 'outbox|fila|pendente|pending|queue|sincroniz|syncQueue|clientId|uuid|idempot|randomUUID'
Add-Search '8. CHAMADAS DE API NO PDV E ENTREGADOR' @('pdv.js','entregador.js') 'fetch\(|/api/|API_|apiUrl|baseUrl|localhost|127\.0\.0\.1'
Add-Search '9. ROTAS DE API NO BACKEND' @('backend\*.mjs') '/api/|pathname|req\.url|request\.url|method'
Add-Search '10. IMPORTS E DEPENDENCIAS DO BACKEND' @('backend\*.mjs') '^import |require\('

Add-Section '11. NOMES DAS VARIAVEIS DE AMBIENTE USADAS NO BACKEND (SEM VALORES)'
$envNames = Select-String -Path 'backend\*.mjs' -Pattern 'process\.env\.([A-Z0-9_]+)' -AllMatches |
  ForEach-Object { $_.Matches } | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
if ($envNames) { $envNames | ForEach-Object { Add-Line $_ } } else { Add-Line '(nenhuma encontrada)' }

Add-Search '12. ONDE O BACKEND LE E GRAVA DADOS' @('backend\*.mjs') 'readFile|writeFile|appendFile|createReadStream|createWriteStream|dataDir|DATA_|database|sqlite|json'
Add-Search '13. LOGIN, TOKEN E PERMISSOES' @('pdv.js','entregador.js','backend\*.mjs') 'token|authorization|login|senha|password|permiss|role'

$lines | Set-Content -Path $out -Encoding UTF8
Write-Host "Relatorio criado: $out"
Start-Process notepad.exe $out
