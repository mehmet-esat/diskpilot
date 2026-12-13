//! KaldÄ±rÄ±lmÄ±ÅŸ uygulama artÄ±klarÄ± (plan Â§2.5).
//!
//! AsÄ±l gerekÃ§e: klasÃ¶rÃ¼n sahibi olan uygulamanÄ±n kurulu olmadÄ±ÄŸÄ±nÄ±n kanÄ±tlanmasÄ±.
//! YaÅŸ (90 gÃ¼n) yalnÄ±zca ek gÃ¼venlik sÃ¼zgecidir; yalnÄ±zca "eski" olan klasÃ¶r asla listelenmez.

use serde::Serialize;

use crate::platform;

#[derive(Debug, Clone, Default)]
pub struct Inventory {
    /// Normalize edilmiÅŸ adlar (DisplayName, Publisher, InstallLocation klasÃ¶r adlarÄ±, paket adlarÄ±)
    pub names: Vec<String>,
    /// KullanÄ±mdaki yollar (Ã§alÄ±ÅŸan sÃ¼reÃ§ler, servisler) â€” kÃ¼Ã§Ã¼k harf
    pub in_use_paths: Vec<String>,
}

pub fn normalize(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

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
    "vmware", "oracle", "virtualbox", "docker", "wsl", "lxss", "fontcache", "ssl", "package cache",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Leftover {
    pub path: String,
    pub size: u64,
    pub files: u64,
    pub newest_mtime: i64,
    /// "high" | "medium"
    pub confidence: String,
    pub evidence: Vec<String>,
}

pub enum Decision {
    Skip,
    Candidate { confidence: &'static str, evidence: Vec<String> },
}

const DAY_MS: i64 = 86_400_000;

/// Saf karar fonksiyonu (test edilebilir).
pub fn classify(folder_path: &str, folder_name: &str, newest_mtime: i64, now: i64, inv: &Inventory, in_program_files: bool) -> Decision {
    let f = normalize(folder_name);
    if f.len() < 3 || folder_name.starts_with('.') || folder_name.starts_with('{') {
        return Decision::Skip;
    }
    if WHITELIST.iter().any(|w| normalize(w) == f || f.starts_with(&normalize(w)) && normalize(w).len() >= 5) {
        return Decision::Skip;
    }
    // Kurulu bir uygulamayla eÅŸleÅŸme
    for n in &inv.names {
        if n.len() < 3 {
            continue;
        }
        if n == &f || (n.len() >= 4 && f.contains(n.as_str())) || (f.len() >= 4 && n.contains(f.as_str())) {
            return Decision::Skip;
        }
    }
    let lp = folder_path.to_lowercase();
    if inv.in_use_paths.iter().any(|p| p.starts_with(&format!("{lp}\\")) || *p == lp) {
        return Decision::Skip;
    }
    // Ek gÃ¼venlik sÃ¼zgeci: son 90 gÃ¼nde deÄŸiÅŸen bir ÅŸey varsa listelenmez.
    let age_days = (now - newest_mtime) / DAY_MS;
    if newest_mtime > 0 && age_days < 90 {
        return Decision::Skip;
    }
    let mut ev = vec![
        "Kurulu uygulamalar listesinde (Programlar ve Ã–zellikler, MaÄŸaza paketleri) eÅŸleÅŸen bir uygulama yok.".to_string(),
        "Ã‡alÄ±ÅŸan hiÃ§bir program ya da Windows hizmeti bu klasÃ¶rÃ¼ kullanmÄ±yor.".to_string(),
    ];
    if newest_mtime > 0 {
        ev.push(format!("Ä°Ã§indeki en yeni dosya {} gÃ¼n Ã¶nce deÄŸiÅŸmiÅŸ.", age_days));
    }
    if in_program_files {
        ev.push("Program Files altÄ±nda ve bir kaldÄ±rÄ±cÄ± kaydÄ± yok.".into());
    }
    let confidence = if age_days >= 365 { "high" } else { "medium" };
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
                    // Ad iÃ§indeki uzun kelimeler de eÅŸleÅŸme iÃ§in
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
    // MaÄŸaza (Appx/MSIX) paketleri: %LOCALAPPDATA%\Packages klasÃ¶r adlarÄ±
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
    // Servislerin Ã§alÄ±ÅŸtÄ±rÄ±labilir dosya yollarÄ±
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
    names.sort();
    names.dedup();
    Inventory { names, in_use_paths: in_use }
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

fn measure(path: &str, size: &mut u64, files: &mut u64, newest: &mut i64, budget: &mut u64) {
    if *budget == 0 {
        return;
    }
    let Ok(entries) = platform::list_dir(path) else { return };
    for e in entries {
        *budget = budget.saturating_sub(1);
        *newest = (*newest).max(e.mtime);
        if e.is_dir() {
            if !e.is_reparse() {
                measure(&platform::join(path, &e.name), size, files, newest, budget);
            }
        } else if !e.is_reparse() && !e.is_cloud_only() {
            *size += e.size;
            *files += 1;
        }
    }
}

pub fn scan(inv: &Inventory, cancel: &std::sync::atomic::AtomicBool) -> Vec<Leftover> {
    let now = chrono::Local::now().timestamp_millis();
    let mut roots: Vec<(String, bool)> = Vec::new();
    for k in ["APPDATA", "LOCALAPPDATA", "ProgramData"] {
        if let Ok(v) = std::env::var(k) {
            roots.push((v, false));
        }
    }
    for k in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(v) = std::env::var(k) {
            if !roots.iter().any(|(r, _)| r.eq_ignore_ascii_case(&v)) {
                roots.push((v, true));
            }
        }
    }
    let mut out = Vec::new();
    for (root, pf) in roots {
        let Ok(entries) = platform::list_dir(&root) else { continue };
        for e in entries {
            if cancel.load(std::sync::atomic::Ordering::Relaxed) {
                return out;
            }
            if !e.is_dir() || e.is_reparse() || e.attributes & platform::ATTR_SYSTEM != 0 {
                continue;
            }
            let path = platform::join(&root, &e.name);
            // Ã–nce ucuz eÅŸleÅŸtirme (yaÅŸ bilinmeden): eÅŸleÅŸen ya da beyaz listede olan klasÃ¶rler Ã¶lÃ§Ã¼lmez.
            if let Decision::Skip = classify(&path, &e.name, 1, now, inv, pf) {
                continue;
            }
            let (mut size, mut files, mut newest, mut budget) = (0u64, 0u64, e.mtime, 200_000u64);
            measure(&path, &mut size, &mut files, &mut newest, &mut budget);
            if budget == 0 {
                // Ã‡ok bÃ¼yÃ¼k klasÃ¶r: gÃ¼venle deÄŸerlendirilemez, listelenmez.
                continue;
            }
            if let Decision::Candidate { confidence, evidence } = classify(&path, &e.name, newest, now, inv, pf) {
                if size == 0 && files == 0 {
                    continue;
                }
                out.push(Leftover { path, size, files, newest_mtime: newest, confidence: confidence.into(), evidence });
            }
        }
    }
    out.sort_by(|a, b| b.size.cmp(&a.size));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inv() -> Inventory {
        Inventory {
            names: vec![normalize("Visual Studio Code"), normalize("Microsoft Corporation"), normalize("VideoLAN"), normalize("vlc")],
            in_use_paths: vec![r"c:\users\a\appdata\local\toolx\toolx".into()],
        }
    }
    const NOW: i64 = 1_800_000_000_000;

    #[test]
    fn installed_app_is_never_a_leftover() {
        assert!(matches!(classify(r"C:\x\VideoLAN", "VideoLAN", 1, NOW, &inv(), false), Decision::Skip));
        assert!(matches!(classify(r"C:\x\vlc", "vlc", 1, NOW, &inv(), false), Decision::Skip));
    }

    #[test]
    fn old_age_alone_is_not_enough() {
        // Ã‡ok eski ama beyaz listedeki/eÅŸleÅŸen klasÃ¶r: atlanÄ±r
        assert!(matches!(classify(r"C:\x\Microsoft", "Microsoft", 1, NOW, &inv(), false), Decision::Skip));
        // "Code" klasÃ¶rÃ¼ kurulu "Visual Studio Code" ile eÅŸleÅŸir
        assert!(matches!(classify(r"C:\x\Code", "Code", 1, NOW, &inv(), false), Decision::Skip));
        assert!(matches!(classify(r"C:\x\MicrosoftEdgeBackup", "MicrosoftEdgeBackup", 1, NOW, &inv(), false), Decision::Skip));
    }

    #[test]
    fn recent_unmatched_folder_is_skipped() {
        let recent = NOW - 10 * DAY_MS;
        assert!(matches!(classify(r"C:\x\EskiOyun", "EskiOyun", recent, NOW, &inv(), false), Decision::Skip));
    }

    #[test]
    fn unmatched_old_folder_is_candidate_with_evidence() {
        let old = NOW - 400 * DAY_MS;
        match classify(r"C:\x\EskiOyun", "EskiOyun", old, NOW, &inv(), false) {
            Decision::Candidate { confidence, evidence } => {
                assert_eq!(confidence, "high");
                assert!(evidence.len() >= 3);
            }
            _ => panic!("aday olmalÄ±ydÄ±"),
        }
        let mid = NOW - 120 * DAY_MS;
        assert!(matches!(classify(r"C:\x\EskiOyun", "EskiOyun", mid, NOW, &inv(), false), Decision::Candidate { confidence: "medium", .. }));
    }

    #[test]
    fn in_use_folder_is_skipped() {
        let old = NOW - 400 * DAY_MS;
        assert!(matches!(classify(r"C:\Users\a\AppData\Local\ToolX", "ToolX", old, NOW, &inv(), false), Decision::Skip));
    }

    #[test]
    fn real_inventory_loads() {
        let i = system_inventory();
        assert!(i.names.len() > 10, "kurulu uygulama envanteri okunamadÄ±");
    }
}
