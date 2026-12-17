# Taşınabilir paket: release exe'yi bir zip'e koyar (kurulum gerektirmez).
# Ön koşul: `npm run tauri build` çalıştırılmış olmalı. WebView2 çalışma zamanı gerekir
# (Windows 11'de yerleşik; Windows 10'da çoğunlukla Edge ile gelir).
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$conf = Get-Content (Join-Path $root 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json
$ver = $conf.version
$exe = Join-Path $root 'src-tauri\target\release\diskpilot.exe'
if (-not (Test-Path $exe)) { throw "Önce 'npm run tauri build' çalıştırın: $exe yok." }
$outDir = Join-Path $root 'src-tauri\target\release\bundle\portable'
New-Item -ItemType Directory -Force $outDir | Out-Null
$stage = Join-Path $outDir "DiskPilot_$ver"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory $stage | Out-Null
Copy-Item $exe (Join-Path $stage 'DiskPilot.exe')
@"
DiskPilot $ver - taşınabilir sürüm

DiskPilot.exe dosyasını çift tıklayarak çalıştırın; kurulum gerekmez.
Ayarlar ve silme geçmişi %LOCALAPPDATA%\com.diskpilot.app altında tutulur.
Gereksinim: Microsoft Edge WebView2 çalışma zamanı (Windows 11'de yerleşik).
"@ | Set-Content -Encoding utf8 (Join-Path $stage 'BENIOKU.txt')
$zip = Join-Path $outDir "DiskPilot_${ver}_x64_portable.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
Remove-Item -Recurse -Force $stage
"Oluşturuldu: $zip ({0:N1} MB)" -f ((Get-Item $zip).Length / 1MB)
