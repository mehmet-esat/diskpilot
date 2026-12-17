//! Kaldırılmış uygulama artıkları (plan §2.5).
//!
//! Asıl gerekçe: klasörün sahibi olan uygulamanın artık bilgisayarda olmadığının gösterilmesi.
//! Kanıtlar:
//! - Kurulu uygulamalar listesinde (Programlar ve Özellikler, Mağaza paketleri, Başlat menüsü ve
//!   masaüstü kısayolları, Windows'un "çalıştırılan programlar" kayıtlarında hâlâ var olan dosyalar)
//!   eşleşen bir ad yok.
//! - Windows bu adla bir programın çalıştığını kaydetmiş ama o program dosyası artık diskte yok
//!   (en güçlü kanıt: uygulama kaldırılmış).
//! - Hiçbir çalışan program ya da hizmet klasörü kullanmıyor; son 2 günde hiçbir şey değişmemiş.
//! Yaş tek başına kanıt değildir: yalnızca "eski" olan bir klasör asla listelenmez.

use serde::Serialize;

use crate::platform;

#[derive(Debug, Clone, Default)]
pub struct Inventory {
    /// Kurulu/var olan uygulamaları gösteren normalize edilmiş adlar
    pub names: Vec<String>,
    /// Kullanımdaki yollar (çalışan süreçler, servisler) — küçük harf
    pub in_use_paths: Vec<String>,
    /// Windows'un çalıştığını kaydettiği ama artık diskte olmayan program dosyaları (küçük harf)
    pub gone_exes: Vec<String>,
    /// Taranan klasörlerde hâlâ duran program dosyalarının normalize adları: aynı adlı bir program
    /// başka bir klasörde duruyorsa "kaldırılmış" kanıtı geçersizdir.
    pub present_exes: Vec<String>,
}

pub fn normalize(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

/// Sistem, sürücü, geliştirme aracı önbellekleri ve genel klasör adları: hiçbir zaman artık sayılmaz.
const WHITELIST: &[&str] = &[
    "microsoft", "windows", "packages", "temp", "tmp", "nvidia", "nvidiacorporation", "intel", "amd", "ati",
    "realtek", "google", "adobe", "apple", "applecomputer", "oracle", "java", "packagecache", "ssh", "comms",
    "connecteddevicesplatform", "crashdumps", "d3dscache", "diagnostics", "history", "inetcache", "publishers",
    "programs", "virtualstore", "peerdistrepub", "sun", "softwaredistribution", "usoshared", "usoprivate",
    "regid199106commicrosoft", "windowsholographicdevices", "dbg", "startmenu", "templates", "applicationdata",
    "documents", "desktop", "placeholdertilelogofolder", "isolatedstorage", "commonfiles", "windowsapps",
    "internetexplorer", "modifiablewindowsapps", "referenceassemblies", "msbuild", "dotnet", "net",
    "uninstallinformation", "windowspowershell", "packagemanagement", "windowsdefender", "windowsmail",
    "windowsmediaplayer", "windowsnt", "windowsphotoviewer", "windowssidebar", "npm", "npmcache", "nodejs",
    "nuget", "pip", "pypa", "python", "cargo", "rustup", "yarn", "pnpm", "github", "git", "jetbrains", "mozilla",
    "mozillafirefox", "steam", "epicgames", "riotgames", "battlenet", "blizzardentertainment", "ubisoft",
    "electronicarts", "origin", "eadesktop", "claude", "anthropic", "openai", "diskpilot", "msi", "asus",
    "lenovo", "dell", "hp", "hewlettpackard", "acer", "samsung", "logitech", "razer", "corsair", "steelseries",
    "intelcorporation", "advancedmicrodevicesinc", "qualcomm", "mediatek", "broadcom", "dolby", "waves",
    "vmware", "virtualbox", "docker", "wsl", "lxss", "fontcache", "ssl",
    // Geliştirme araçlarının ortak önbellekleri (bir uygulamaya ait değil, araçlar yeniden kullanır)
    "electron", "electronbuilder", "tauri", "kotlin", "vitest", "matplotlib", "fontconfig", "chromium", "cef",
    "squirrel", "squirreltemp", "mainktscompiledcache", "msplaywright", "playwright", "typescript", "deno",
    "bun", "gradle", "maven", "node", "go", "pypoetry", "jupyter", "ipython", "huggingface", "torch",
    // Windows bileşenleri ve hizmetleri
    "iis", "iisexpress", "aspnet", "whesvc", "bdlogging", "sru", "wer", "comsetup",
    // Genel adlar: kime ait olduğu adından anlaşılamaz
    "backup", "backups", "cache", "caches", "config", "data", "logs", "log", "settings", "user", "users",
    "shell", "app", "apps", "common", "shared", "local", "roaming", "default", "files", "downloads",
];

/// Uygulama adlarından türeyen ama tek başına hiçbir uygulamayı belirtmeyen genel kelimeler.
/// Bunlar eşleşmede kullanılmaz; yoksa "UFC1Native" gibi klasörler "Native" kelimesi yüzünden
/// kurulu bir uygulamaya bağlanır ve artıkları hiç gösterilmezdi.
const STOP_WORDS: &[&str] = &[
    "client", "clients", "launcher", "native", "engine", "tools", "tool", "manager", "agent", "service",
    "services", "application", "applications", "install", "installer", "project", "ready", "update",
    "updater", "updates", "setup", "runtime", "runtimes", "driver", "drivers", "studio", "system", "systems",
    "software", "edition", "games", "game", "player", "helper", "plugin", "plugins", "extension",
    "extensions", "video", "audio", "media", "core", "framework", "redistributable", "package", "security",
    "express", "server", "desktop", "windows", "microsoft", "corporation", "limited", "company", "version",
    "english", "language", "components", "component", "support", "utility", "utilities", "center", "centre",
    "control", "power", "cloud", "online", "network", "device", "devices", "interop", "shared", "common",
    "library", "libraries", "x64", "x86", "64bit", "32bit", "debug", "release", "preview", "beta", "local",
    "files", "programs", "program",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Leftover {
    pub path: String,
    pub size: u64,
    pub files: u64,
    pub newest_mtime: i64,
    /// "high" (temizlikte seçili gelir) | "medium" (seçili gelmez)
    pub confidence: String,
    pub evidence: Vec<String>,
}

pub enum Decision {
    Skip,
    Candidate { confidence: &'static str, evidence: Vec<String> },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Location {
    /// %APPDATA%, %LOCALAPPDATA%
    AppData,
    /// %ProgramData%: hizmet ve sürücü verisi de tutar; en fazla orta kanıt
    ProgramData,
    /// Program Files: kaldırıcı kaydı olmayan klasör
    ProgramFiles,
}

/// Klasörün içeriğinden çıkan bilgiler.
#[derive(Debug, Clone, Default)]
pub struct Facts {
    pub newest_mtime: i64,
    /// İçinde .exe var (AppData'da ise taşınabilir bir program olabilir)
    pub has_exe: bool,
    /// Oyun kaydı ya da kayıt klasörü olabilecek içerik
    pub has_saves: bool,
    /// İçindeki program dosyalarının normalize adları (en fazla 64)
    pub exe_stems: Vec<String>,
}

const DAY_MS: i64 = 86_400_000;
/// Bu kadar yakın zamanda değişen klasör kullanımda sayılır, listelenmez.
const RECENT_DAYS: i64 = 2;
/// Program Files'ta kaldırıcı kaydı olmayan klasörün güçlü kanıt sayılması için en az bu kadar süre
/// dokunulmamış olması gerekir.
const STALE_DAYS: i64 = 30;

fn whitelisted(f: &str) -> bool {
    WHITELIST.iter().any(|w| {
        let w = normalize(w);
        w == f || (w.len() >= 5 && (f.starts_with(&w) || f.contains(&w)))
    })
}

fn matches_installed(f: &str, inv: &Inventory) -> bool {
    inv.names.iter().any(|n| {
        n.len() >= 3 && (n == f || (n.len() >= 4 && f.contains(n.as_str())) || (f.len() >= 4 && n.contains(f)))
    })
}

/// Ad düzeyinde eleme (klasör ölçülmeden önce, ucuz).
pub fn name_skip(folder_name: &str, inv: &Inventory) -> bool {
    let f = normalize(folder_name);
    f.len() < 3 || folder_name.starts_with('.') || folder_name.starts_with('{') || whitelisted(&f) || matches_installed(&f, inv)
}

/// Bu klasöre ait olup artık diskte bulunmayan bir program dosyası (Windows'un kayıtlarından).
fn gone_exe_for(folder_path: &str, f: &str, inv: &Inventory) -> Option<String> {
    let lp = format!("{}\\", folder_path.to_lowercase());
    inv.gone_exes
        .iter()
        .find(|g| {
            if g.starts_with(&lp) {
                return true;
            }
            // Program başka bir yerde kuruluydu (ör. Program Files), ayarlarını burada tutuyordu
            let stem = g.rsplit('\\').next().unwrap_or("").trim_end_matches(".exe");
            let parent = g.rsplit('\\').nth(1).unwrap_or("");
            let (s, p) = (normalize(stem), normalize(parent));
            if inv.present_exes.contains(&s) {
                return false; // aynı program başka bir klasörde hâlâ duruyor
            }
            f.len() >= 4 && (s == f || p == f || (s.len() >= 5 && f.contains(&s)) || (p.len() >= 5 && f.contains(&p)))
        })
        .cloned()
}

/// Saf karar fonksiyonu (test edilebilir).
pub fn classify(folder_path: &str, folder_name: &str, facts: &Facts, now: i64, inv: &Inventory, loc: Location) -> Decision {
    if name_skip(folder_name, inv) {
        return Decision::Skip;
    }
    let f = normalize(folder_name);
    let lp = folder_path.to_lowercase();
    if inv.in_use_paths.iter().any(|p| p.starts_with(&format!("{lp}\\")) || *p == lp) {
        return Decision::Skip;
    }
    let age_days = if facts.newest_mtime > 0 { (now - facts.newest_mtime) / DAY_MS } else { i64::MAX };
    if age_days < RECENT_DAYS {
        return Decision::Skip;
    }
    let gone = gone_exe_for(folder_path, &f, inv);

    let mut ev = vec![
        "Kurulu uygulamalar listesinde (Programlar ve Özellikler, Mağaza paketleri, Başlat menüsü ve masaüstü kısayolları) eşleşen bir uygulama yok."
            .to_string(),
        "Çalışan hiçbir program ya da Windows hizmeti bu klasörü kullanmıyor.".to_string(),
    ];
    if let Some(g) = &gone {
        ev.push(format!("Windows bu programın çalıştığını kaydetmiş ama dosyası artık yok: {g}"));
    }
    if facts.newest_mtime > 0 {
        ev.push(format!("İçindeki en yeni dosya {age_days} gün önce değişmiş."));
    }
    if loc == Location::ProgramFiles {
        ev.push("Program Files altında ve bir kaldırıcı kaydı yok.".into());
    }
    let mut cautions = Vec::new();
    if facts.has_saves {
        cautions.push("Oyun kaydı ya da kişisel ayar içeriyor olabilir; silmeden önce içine bakın.".to_string());
    }
    if facts.has_exe && loc == Location::AppData {
        cautions.push("İçinde program dosyası var; kurulum gerektirmeyen (taşınabilir) bir program olabilir.".to_string());
    }
    if loc == Location::ProgramData {
        cautions.push("ProgramData altında: hizmet ya da sürücü verisi olabilir.".to_string());
    }
    if gone.is_none() && age_days < STALE_DAYS {
        cautions.push(format!("Son {STALE_DAYS} gün içinde değişmiş; yakın zamanda kullanılmış olabilir."));
    }
    // Yaş tek başına güçlü kanıt değildir: kurulum kaydı bırakmayan bir programın ayarları da
    // uzun süre değişmeden durabilir. Güçlü kanıt = programın silindiği kayıtlardan görülüyor ya da
    // Program Files'ta kaldırıcı kaydı olmayan, uzun süredir dokunulmamış bir klasör.
    let strong_signal = gone.is_some() || (loc == Location::ProgramFiles && age_days >= STALE_DAYS);
    if !strong_signal && cautions.is_empty() {
        cautions.push("Programın kaldırıldığı Windows kayıtlarından doğrulanamadı; kurulum gerektirmeyen bir programa ait olabilir.".to_string());
    }
    let confidence = if strong_signal && cautions.is_empty() { "high" } else { "medium" };
    ev.extend(cautions);
    Decision::Candidate { confidence, evidence: ev }
}

pub fn system_inventory() -> Inventory {
    use winreg::RegKey;
    use winreg::enums::*;
    let mut names: Vec<String> = Vec::new();
    let push_path_leaves = |names: &mut Vec<String>, p: &str| {
        let p = p.trim().trim_matches('"');
        let parts: Vec<&str> = p.split('\\').filter(|s| !s.is_empty()).collect();
        for leaf in parts.iter().rev().take(2) {
            let n = normalize(leaf);
            if n.len() >= 3 && !matches!(n.as_str(), "programfiles" | "programfilesx86" | "bin" | "app" | "local" | "roaming" | "appdata") {
                names.push(n);
            }
        }
    };
    let roots = [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ];
    for (hive, path) in roots {
        let Ok(key) = RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ) else { continue };
        for sub in key.enum_keys().flatten() {
            names.push(normalize(&sub));
            let Ok(k) = key.open_subkey_with_flags(&sub, KEY_READ) else { continue };
            for v in ["DisplayName", "Publisher"] {
                if let Ok(s) = k.get_value::<String, _>(v) {
                    names.push(normalize(&s));
                    // Ad içindeki uzun kelimeler de eşleşme için (genel kelimeler aşağıda ayıklanır)
                    for w in s.split(|c: char| !c.is_alphanumeric()) {
                        let n = normalize(w);
                        if n.len() >= 5 {
                            names.push(n);
                        }
                    }
                }
            }
            for v in ["InstallLocation", "DisplayIcon", "UninstallString"] {
                if let Ok(s) = k.get_value::<String, _>(v) {
                    let exe_dir = s.split(".exe").next().unwrap_or(&s).to_string();
                    push_path_leaves(&mut names, &exe_dir);
                }
            }
        }
    }
    // Mağaza (Appx/MSIX) paketleri: %LOCALAPPDATA%\Packages klasör adları
    if let Ok(la) = std::env::var("LOCALAPPDATA") {
        if let Ok(rd) = std::fs::read_dir(format!(r"{la}\Packages")) {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                let fam = n.split('_').next().unwrap_or(&n);
                for part in fam.split('.') {
                    let p = normalize(part);
                    if p.len() >= 4 {
                        names.push(p);
                    }
                }
            }
        }
    }
    // Başlat menüsü ve masaüstü kısayolları: kurulum kaydı bırakmayan (taşınabilir) programlar da
    // çoğunlukla burada görünür.
    let mut shortcut_dirs: Vec<String> = Vec::new();
    for (var, rel) in [
        ("APPDATA", r"Microsoft\Windows\Start Menu\Programs"),
        ("ProgramData", r"Microsoft\Windows\Start Menu\Programs"),
        ("APPDATA", r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"),
        ("USERPROFILE", "Desktop"),
        ("PUBLIC", "Desktop"),
        ("USERPROFILE", r"OneDrive\Desktop"),
    ] {
        if let Ok(v) = std::env::var(var) {
            shortcut_dirs.push(format!(r"{v}\{rel}"));
        }
    }
    for d in shortcut_dirs {
        collect_shortcut_names(&d, &mut names, 0);
    }
    // Windows'un "çalıştırılan programlar" kayıtları: dosyası hâlâ duran programlar kuruludur,
    // dosyası artık olmayanlar kaldırılmıştır.
    let mut gone_exes = Vec::new();
    let ran = [
        (HKEY_CURRENT_USER, r"Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache"),
        (HKEY_CURRENT_USER, r"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Compatibility Assistant\Store"),
    ];
    for (hive, path) in ran {
        let Ok(key) = RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ) else { continue };
        for (name, _) in key.enum_values().flatten() {
            let Some(exe) = exe_path_of(&name) else { continue };
            if std::path::Path::new(&exe).exists() {
                let file = exe.rsplit('\\').next().unwrap_or("");
                let stem = &file[..file.len().saturating_sub(4)];
                let n = normalize(stem);
                if n.len() >= 4 {
                    names.push(n);
                }
                push_path_leaves(&mut names, exe.rsplit_once('\\').map(|(d, _)| d).unwrap_or(""));
            } else {
                gone_exes.push(exe.to_lowercase());
            }
        }
    }
    // Servislerin çalıştırılabilir dosya yolları
    let mut in_use: Vec<String> = Vec::new();
    if let Ok(services) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(r"SYSTEM\CurrentControlSet\Services", KEY_READ) {
        for sub in services.enum_keys().flatten() {
            if let Ok(k) = services.open_subkey_with_flags(&sub, KEY_READ) {
                if let Ok(img) = k.get_value::<String, _>("ImagePath") {
                    let p = img.trim().trim_start_matches('"');
                    let p = p.split(".exe").next().unwrap_or(p);
                    in_use.push(expand_env(p).to_lowercase());
                    push_path_leaves(&mut names, &expand_env(p));
                }
            }
        }
    }
    for pr in platform::list_processes(true) {
        if let Some(p) = pr.path {
            in_use.push(p.to_lowercase());
        }
    }
    names.retain(|n| !STOP_WORDS.contains(&n.as_str()));
    names.sort();
    names.dedup();
    gone_exes.sort();
    gone_exes.dedup();
    Inventory { names, in_use_paths: in_use, gone_exes, present_exes: Vec::new() }
}

/// "C:\Yol\program.exe.FriendlyAppName" gibi kayıt adlarından program yolunu çıkarır.
fn exe_path_of(value_name: &str) -> Option<String> {
    let v = value_name.trim();
    if v.starts_with('@') || v.len() < 7 || v.as_bytes().get(1) != Some(&b':') {
        return None;
    }
    let low = v.to_lowercase();
    let i = low.find(".exe")?;
    Some(v[..i + 4].to_string())
}

fn collect_shortcut_names(dir: &str, names: &mut Vec<String>, depth: usize) {
    if depth > 3 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            let n = normalize(&name);
            if n.len() >= 4 {
                names.push(n);
            }
            collect_shortcut_names(&format!(r"{dir}\{name}"), names, depth + 1);
        } else if let Some(stem) = name.strip_suffix(".lnk").or_else(|| name.strip_suffix(".url")) {
            let n = normalize(stem);
            if n.len() >= 4 {
                names.push(n);
            }
            for w in stem.split(|c: char| !c.is_alphanumeric()) {
                let n = normalize(w);
                if n.len() >= 5 {
                    names.push(n);
                }
            }
        }
    }
}

fn expand_env(s: &str) -> String {
    let mut out = s.to_string();
    for k in ["SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "WINDIR"] {
        if let Ok(v) = std::env::var(k) {
            out = out.replace(&format!("%{k}%"), &v).replace(&format!("%{}%", k.to_uppercase()), &v);
        }
    }
    out
}

fn is_save_name(name: &str) -> bool {
    let n = normalize(name);
    n.contains("save") || n == "profiles" || n == "userdata"
}

fn measure(path: &str, size: &mut u64, files: &mut u64, facts: &mut Facts, budget: &mut u64) {
    if *budget == 0 {
        return;
    }
    let Ok(entries) = platform::list_dir(path) else { return };
    for e in entries {
        *budget = budget.saturating_sub(1);
        facts.newest_mtime = facts.newest_mtime.max(e.mtime);
        if e.is_dir() {
            if is_save_name(&e.name) {
                facts.has_saves = true;
            }
            if !e.is_reparse() {
                measure(&platform::join(path, &e.name), size, files, facts, budget);
            }
        } else if !e.is_reparse() && !e.is_cloud_only() {
            *size += e.size;
            *files += 1;
            let low = e.name.to_lowercase();
            if low.ends_with(".exe") {
                facts.has_exe = true;
                if facts.exe_stems.len() < 64 {
                    facts.exe_stems.push(normalize(&e.name[..e.name.len() - 4]));
                }
            }
            if [".sav", ".save", ".sl2", ".ess", ".savx", ".savegame"].iter().any(|x| low.ends_with(x)) {
                facts.has_saves = true;
            }
        }
    }
}

pub fn scan(inv: &Inventory, cancel: &std::sync::atomic::AtomicBool) -> Vec<Leftover> {
    let now = chrono::Local::now().timestamp_millis();
    let mut roots: Vec<(String, Location)> = Vec::new();
    for k in ["APPDATA", "LOCALAPPDATA"] {
        if let Ok(v) = std::env::var(k) {
            roots.push((v, Location::AppData));
        }
    }
    if let Ok(v) = std::env::var("ProgramData") {
        roots.push((v, Location::ProgramData));
    }
    for k in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(v) = std::env::var(k) {
            if !roots.iter().any(|(r, _)| r.eq_ignore_ascii_case(&v)) {
                roots.push((v, Location::ProgramFiles));
            }
        }
    }
    // 1. geçiş: adaylar ölçülür, içlerindeki program dosyaları toplanır
    let mut measured = Vec::new();
    for (root, loc) in roots {
        let Ok(entries) = platform::list_dir(&root) else { continue };
        for e in entries {
            if cancel.load(std::sync::atomic::Ordering::Relaxed) {
                return Vec::new();
            }
            if !e.is_dir() || e.is_reparse() || e.attributes & platform::ATTR_SYSTEM != 0 {
                continue;
            }
            // Önce ucuz eşleştirme: eşleşen ya da beyaz listede olan klasörler ölçülmez.
            if name_skip(&e.name, inv) {
                continue;
            }
            let path = platform::join(&root, &e.name);
            let mut facts = Facts { newest_mtime: e.mtime, has_saves: is_save_name(&e.name), ..Facts::default() };
            let (mut size, mut files, mut budget) = (0u64, 0u64, 200_000u64);
            measure(&path, &mut size, &mut files, &mut facts, &mut budget);
            if budget == 0 {
                // Çok büyük klasör: güvenle değerlendirilemez, listelenmez.
                continue;
            }
            if size == 0 && files == 0 {
                continue;
            }
            measured.push((path, e.name.clone(), facts, size, files, loc));
        }
    }
    // 2. geçiş: karar (başka klasörde duran programlar "kaldırılmış" sayılmaz)
    let mut inv = inv.clone();
    inv.present_exes = measured.iter().flat_map(|m| m.2.exe_stems.iter().cloned()).collect();
    let mut out = Vec::new();
    for (path, name, facts, size, files, loc) in measured {
        if let Decision::Candidate { confidence, evidence } = classify(&path, &name, &facts, now, &inv, loc) {
            out.push(Leftover { path, size, files, newest_mtime: facts.newest_mtime, confidence: confidence.into(), evidence });
        }
    }
    // Önce güçlü kanıtlılar ("high" > "medium" alfabetik olarak da büyük değil: açıkça sırala)
    out.sort_by(|a, b| (b.confidence == "high").cmp(&(a.confidence == "high")).then(b.size.cmp(&a.size)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inv() -> Inventory {
        let mut names: Vec<String> = ["Visual Studio Code", "Microsoft Corporation", "VideoLAN", "vlc", "Godot Engine", "native"]
            .iter()
            .map(|s| normalize(s))
            .collect();
        // Genel kelimeler (ör. "Steam Native Runtime"dan gelen "native") envanterden ayıklanır
        names.retain(|n| !STOP_WORDS.contains(&n.as_str()));
        Inventory {
            names,
            in_use_paths: vec![r"c:\users\a\appdata\local\toolx\toolx".into()],
            gone_exes: vec![
                r"c:\program files\eskiprogram\eskiprogram.exe".into(),
                r"c:\users\a\appdata\local\eskiyol\tasinmis.exe".into(),
            ],
            present_exes: vec!["tasinmis".into()],
        }
    }
    const NOW: i64 = 1_800_000_000_000;
    fn aged(days: i64) -> Facts {
        Facts { newest_mtime: NOW - days * DAY_MS, ..Facts::default() }
    }

    #[test]
    fn installed_app_is_never_a_leftover() {
        for name in ["VideoLAN", "vlc", "Code", "Godot"] {
            assert!(matches!(classify(r"C:\x\n", name, &aged(400), NOW, &inv(), Location::AppData), Decision::Skip), "{name}");
        }
    }

    #[test]
    fn whitelisted_and_tool_caches_are_skipped() {
        for name in ["Microsoft", "MicrosoftEdgeBackup", "electron-builder", "tauri", "com.diskpilot.app", "Backup", "IIS"] {
            assert!(matches!(classify(r"C:\x\n", name, &aged(400), NOW, &inv(), Location::AppData), Decision::Skip), "{name}");
        }
    }

    #[test]
    fn generic_words_do_not_hide_leftovers() {
        assert!(matches!(
            classify(r"C:\x\UFC1Native", "UFC1Native", &aged(60), NOW, &inv(), Location::AppData),
            Decision::Candidate { .. }
        ));
    }

    #[test]
    fn recently_changed_folder_is_skipped() {
        assert!(matches!(classify(r"C:\x\EskiOyun", "EskiOyun", &aged(1), NOW, &inv(), Location::AppData), Decision::Skip));
    }

    #[test]
    fn age_alone_is_never_strong_evidence() {
        for days in [10, 45, 400] {
            assert!(
                matches!(classify(r"C:\x\EskiOyun", "EskiOyun", &aged(days), NOW, &inv(), Location::AppData), Decision::Candidate { confidence: "medium", .. }),
                "{days} gün"
            );
        }
        // Program Files'ta kaldırıcı kaydı olmayan, uzun süredir dokunulmamış klasör güçlü kanıttır
        match classify(r"C:\x\EskiOyun", "EskiOyun", &aged(45), NOW, &inv(), Location::ProgramFiles) {
            Decision::Candidate { confidence, evidence } => {
                assert_eq!(confidence, "high");
                assert!(evidence.len() >= 3);
            }
            _ => panic!("aday olmalıydı"),
        }
        assert!(matches!(
            classify(r"C:\x\EskiOyun", "EskiOyun", &aged(10), NOW, &inv(), Location::ProgramFiles),
            Decision::Candidate { confidence: "medium", .. }
        ));
    }

    #[test]
    fn program_still_present_elsewhere_is_not_removed() {
        assert!(matches!(
            classify(r"C:\Users\a\AppData\Roaming\Tasinmis", "Tasinmis", &aged(5), NOW, &inv(), Location::AppData),
            Decision::Candidate { confidence: "medium", .. }
        ));
    }

    #[test]
    fn removed_program_is_strong_evidence_even_if_recent() {
        match classify(r"C:\Users\a\AppData\Roaming\EskiProgram", "EskiProgram", &aged(5), NOW, &inv(), Location::AppData) {
            Decision::Candidate { confidence, evidence } => {
                assert_eq!(confidence, "high");
                assert!(evidence.iter().any(|e| e.contains("artık yok")));
            }
            _ => panic!("aday olmalıydı"),
        }
    }

    #[test]
    fn saves_portable_programs_and_programdata_are_never_preselected() {
        let saves = Facts { has_saves: true, ..aged(400) };
        assert!(matches!(
            classify(r"C:\x\EskiOyun", "EskiOyun", &saves, NOW, &inv(), Location::AppData),
            Decision::Candidate { confidence: "medium", .. }
        ));
        let exe = Facts { has_exe: true, ..aged(400) };
        let gone_exe = Facts { has_exe: true, ..aged(5) };
        // Silinmiş programın klasörü olsa bile içinde program dosyası varsa AppData'da seçili gelmez
        assert!(matches!(
            classify(r"C:\Users\a\AppData\Roaming\EskiProgram", "EskiProgram", &gone_exe, NOW, &inv(), Location::AppData),
            Decision::Candidate { confidence: "medium", .. }
        ));
        assert!(matches!(
            classify(r"C:\x\EskiOyun", "EskiOyun", &exe, NOW, &inv(), Location::AppData),
            Decision::Candidate { confidence: "medium", .. }
        ));
        // Program Files'ta program dosyası olması beklenir; kaldırıcı kaydı yoksa güçlü kanıt
        assert!(matches!(
            classify(r"C:\x\EskiOyun", "EskiOyun", &exe, NOW, &inv(), Location::ProgramFiles),
            Decision::Candidate { confidence: "high", .. }
        ));
        assert!(matches!(
            classify(r"C:\x\EskiOyun", "EskiOyun", &aged(400), NOW, &inv(), Location::ProgramData),
            Decision::Candidate { confidence: "medium", .. }
        ));
    }

    #[test]
    fn in_use_folder_is_skipped() {
        assert!(matches!(
            classify(r"C:\Users\a\AppData\Local\ToolX", "ToolX", &aged(400), NOW, &inv(), Location::AppData),
            Decision::Skip
        ));
    }

    #[test]
    fn exe_path_is_parsed_from_registry_names() {
        assert_eq!(exe_path_of(r"C:\Oyun\oyun.exe.FriendlyAppName").as_deref(), Some(r"C:\Oyun\oyun.exe"));
        assert_eq!(exe_path_of(r"C:\Oyun\OYUN.EXE").as_deref(), Some(r"C:\Oyun\OYUN.EXE"));
        assert_eq!(exe_path_of("@%SystemRoot%\\system32\\shell32.dll,-1"), None);
        assert_eq!(exe_path_of("LangID"), None);
    }

    #[test]
    fn real_inventory_loads() {
        let i = system_inventory();
        assert!(i.names.len() > 10, "kurulu uygulama envanteri okunamadı");
    }

    /// Tanı: gerçek sistemde aday klasörleri ve kanıtlarını yazdırır (salt okunur).
    /// `cargo test --release --lib leftovers::tests::diagnose -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn diagnose() {
        let inv = system_inventory();
        println!("envanter: {} ad, {} silinmiş program kaydı", inv.names.len(), inv.gone_exes.len());
        let cancel = std::sync::atomic::AtomicBool::new(false);
        for l in scan(&inv, &cancel) {
            println!("{}\t{}\t{} MB\t{}", l.confidence, l.path, l.size / 1_048_576, l.evidence.join(" | "));
        }
    }
}
