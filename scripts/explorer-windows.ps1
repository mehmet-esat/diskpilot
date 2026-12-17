# Açık Dosya Gezgini pencerelerini listeler (uçtan uca test için).
# Çıktı: her satırda "<hwnd>`t<klasör yolu>". -Close <hwnd> verilirse o pencereyi kapatır.
param([long]$Close = 0)
$shell = New-Object -ComObject Shell.Application
foreach ($w in @($shell.Windows())) {
  try {
    if (-not ($w.FullName -like '*explorer.exe')) { continue }
    $path = $w.Document.Folder.Self.Path
    if ($Close -ne 0) {
      if ([long]$w.HWND -eq $Close) { $w.Quit() }
    } else {
      "{0}`t{1}" -f $w.HWND, $path
    }
  } catch {}
}
