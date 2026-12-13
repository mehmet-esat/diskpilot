# DiskPilot uçtan uca test ağacı üretir.
# Her şey %TEMP%\DiskPilot-test-e2e altında oluşturulur; gerçek kullanıcı dosyalarına dokunulmaz.
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts\make-test-tree.ps1 [-Remove]
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$root = Join-Path $env:TEMP 'DiskPilot-test-e2e'

if (-not $root.Contains('DiskPilot-test-')) { throw 'Güvenlik: kök klasör adı DiskPilot-test- içermeli.' }

if (Test-Path $root) {
    # rmdir /s junction'ları izlemez, yalnızca bağlantıyı kaldırır (PowerShell 5.1 Remove-Item -Recurse izleyebilir)
    cmd /c rmdir /s /q "\\?\$root" | Out-Null
}
if ($Remove) { "Kaldırıldı: $root"; return }

$script:expected = [long]0

function New-File([string]$rel, [long]$bytes) {
    $p = Join-Path $root $rel
    New-Item -ItemType Directory -Force (Split-Path $p) | Out-Null
    $f = [System.IO.File]::Create($p)
    $f.SetLength($bytes)   # içerik sıfır, disk üzerinde gerçek boyut
    $f.Close()
    $script:expected += $bytes
}

function New-RandomFile([string]$rel, [int]$bytes, [int]$seed) {
    $p = Join-Path $root $rel
    New-Item -ItemType Directory -Force (Split-Path $p) | Out-Null
    $rng = [System.Random]::new($seed)
    $buf = New-Object byte[] $bytes
    $rng.NextBytes($buf)
    [System.IO.File]::WriteAllBytes($p, $buf)
    $script:expected += $bytes
}

# Büyük klasörler
New-File 'Oyunlar\Oyun A\data.pak' (512MB)
New-File 'Oyunlar\Oyun A\video.bik' (96MB)
New-File 'Oyunlar\Oyun B\assets.pak' (220MB)
New-File 'Videolar\tatil.mp4' (180MB)
New-File 'Videolar\düğün 2024.mp4' (140MB)
New-File 'Projeler\site\node_modules\paket\index.js' (2MB)
New-File 'Projeler\site\src\app.ts' (12KB)
New-File 'Belgeler\Türkçe ığüşöç\rapor.docx' (340KB)

# Yinelenen dosyalar (aynı içerik, farklı konum) ve aynı boyutlu farklı içerik
New-RandomFile 'Fotoğraflar\IMG_0001.jpg' 3145728 42
New-RandomFile 'Yedek\Fotoğraflar\IMG_0001 (1).jpg' 3145728 42
New-RandomFile 'İndirilenler\IMG_0001.jpg' 3145728 42
New-RandomFile 'Fotoğraflar\IMG_0002.jpg' 3145728 43

# Sabit bağlantı (bir kez sayılmalı)
New-File 'Kurulum\büyük.iso' (300MB)
New-Item -ItemType Directory -Force (Join-Path $root 'Kurulum kopyası') | Out-Null
cmd /c mklink /H "$root\Kurulum kopyası\büyük.iso" "$root\Kurulum\büyük.iso" | Out-Null

# Junction döngüsü ve kısayol (izlenmemeli)
cmd /c mklink /J "$root\Projeler\site\geri-kök" "$root" | Out-Null
cmd /c mklink /J "$root\Oyun kısayolu" "$root\Oyunlar" | Out-Null

# Uzun yol (260+ karakter)
$deep = '\\?\' + $root
for ($i = 0; $i -lt 10; $i++) { $deep += "\uzun_klasor_adi_$i" + ('x' * 20) }
[System.IO.Directory]::CreateDirectory($deep) | Out-Null
$fs = [System.IO.File]::Create("$deep\derin.bin"); $fs.SetLength(1MB); $fs.Close()
$script:expected += 1MB

# Kilitli dosya senaryosu için ayrı dosya (test sırasında elle açık tutulur)
New-File 'Silinecek\kilitli.log' (64KB)
New-File 'Silinecek\a.tmp' (1MB)
New-File 'Silinecek\alt\b.tmp' (2MB)

"Oluşturuldu: $root"
# Hard link ikinci kez sayılmaz, junction'lar sayılmaz: beklenen toplam yalnızca oluşturulan dosyalardır
"Beklenen toplam: $script:expected bayt (" + [math]::Round($script:expected / 1MB, 1) + " MB)"
