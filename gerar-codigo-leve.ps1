$ErrorActionPreference = 'Stop'
$root = 'D:\projeto Daggo 0.0.1'
$stage = Join-Path $env:TEMP 'daggo-codigo-leve'
$zip = Join-Path ([Environment]::GetFolderPath('Desktop')) 'daggo-codigo-leve.zip'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage | Out-Null
$extensions = @('.html','.js','.mjs','.css','.json','.md','.bat','.webmanifest','.svg','.txt','.example','.gitignore')
$excludedDirs = @('node_modules','data','assets','Files','icons','fotos','bandeiras','dist','.git')
Get-ChildItem -Path $root -Recurse -File | Where-Object {
  $relative = $_.FullName.Substring($root.Length).TrimStart('\')
  $parts = $relative -split '\\'
  $inExcluded = $false
  foreach ($part in $parts) { if ($excludedDirs -contains $part) { $inExcluded = $true } }
  (-not $inExcluded) -and ($_.Name -ne '.env') -and ($_.Name -ne 'relatorio-daggo.txt') -and ($extensions -contains $_.Extension.ToLower())
} | ForEach-Object {
  $relative = $_.FullName.Substring($root.Length).TrimStart('\')
  $dest = Join-Path $stage $relative
  New-Item -ItemType Directory -Path (Split-Path $dest) -Force | Out-Null
  Copy-Item $_.FullName $dest -Force
}
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal
$size = [math]::Round((Get-Item $zip).Length / 1MB, 2)
Write-Host "Pronto: $zip ($size MB)"
Write-Host 'Envie esse arquivo para o Muse no WhatsApp.'
Read-Host 'Aperte Enter para fechar'
