//! Silme öncesi güvenlik denetimi (plan §2.3).

use crate::platform;

#[derive(Debug, Clone, PartialEq)]
pub enum Verdict {
    Allowed,
    Refused(String),
}

/// Ortamdan bağımsız test edilebilsin diye korunan konumlar dışarıdan verilebilir.
#[derive(Debug, Clone)]
pub struct ProtectedSet {
    /// Kendisi VE altındaki her şey korunur
    pub subtree: Vec<String>,
    /// Yalnızca kendisi korunur (içindekiler silinebilir)
    pub exact: Vec<String>,
}

fn norm(p: &str) -> String {
    let mut s = platform::display_path(p).replace('/', "\\").to_lowercase();
    while s.len() > 3 && s.ends_with('\\') {
        s.pop();
    }
    s
}

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

impl ProtectedSet {
    pub fn system() -> Self {
        let mut subtree = Vec::new();
        let mut exact = Vec::new();
        let windir = env("WINDIR").unwrap_or_else(|| r"C:\Windows".into());
        subtree.push(windir);
        for v in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"] {
            if let Some(p) = env(v) {
                exact.push(p);
            }
        }
        if let Some(p) = env("ProgramData") {
            exact.push(p);
        }
        // Tüm sürücü kökleri ve sistem dosyaları
        for d in platform::list_drives() {
            let root = d.root.clone();
            exact.push(root.clone());
            for special in [
                "System Volume Information",
                "$Recycle.Bin",
                "Recovery",
                "Boot",
                "EFI",
            ] {
                subtree.push(platform::join(&root, special));
            }
            for f in [
                "pagefile.sys",
                "hiberfil.sys",
                "swapfile.sys",
                "bootmgr",
                "DumpStack.log.tmp",
            ] {
                exact.push(platform::join(&root, f));
            }
        }
        let users_root = env("SystemDrive")
            .map(|d| format!(r"{d}\Users"))
            .unwrap_or_else(|| r"C:\Users".into());
        exact.push(users_root.clone());
        // Her profil kökü ve standart alt klasörlerin kökleri
        if let Ok(rd) = std::fs::read_dir(&users_root) {
            for e in rd.flatten() {
                let prof = e.path().to_string_lossy().to_string();
                exact.push(prof.clone());
                for sub in [
                    "AppData",
                    r"AppData\Local",
                    r"AppData\Roaming",
                    r"AppData\LocalLow",
                    "Desktop",
                    "Documents",
                    "Downloads",
                    "Pictures",
                    "Music",
                    "Videos",
                    "OneDrive",
                    "Favorites",
                    "Contacts",
                    "Saved Games",
                    "Searches",
                    "Links",
                ] {
                    exact.push(platform::join(&prof, sub));
                }
                subtree.push(platform::join(&prof, "NTUSER.DAT"));
            }
        }
        for v in ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"] {
            if let Some(p) = env(v) {
                exact.push(p);
            }
        }
        ProtectedSet { subtree, exact }
    }

    /// Tek bir yolu denetler. Çok sayıda yol için `checker()` daha hızlıdır.
    pub fn check(&self, path: &str) -> Verdict {
        self.checker().check(path, None)
    }

    /// Art arda çok sayıda yolu denetlemek için: korunan yollar bir kez normalleştirilir,
    /// klasörlerin kanonik yolu önbelleğe alınır.
    pub fn checker(&self) -> Checker<'_> {
        Checker {
            set: self,
            exact: self.exact.iter().map(|p| norm(p)).collect(),
            subtree: self
                .subtree
                .iter()
                .map(|p| (norm(p), format!("{}\\", norm(p))))
                .collect(),
            dir_canon: std::collections::HashMap::new(),
        }
    }
}

pub struct Checker<'a> {
    set: &'a ProtectedSet,
    exact: Vec<String>,
    /// (yol, yol + "\")
    subtree: Vec<(String, String)>,
    /// küçük harfli klasör yolu → kanonik yolu
    dir_canon: std::collections::HashMap<String, Option<String>>,
}

impl Checker<'_> {
    /// `attrs` biliniyorsa ve öğe bir bağlantı (reparse point) değilse, kanonik yol üst klasörün
    /// (önbellekteki) kanonik yolundan türetilir; dosyanın kendisi açılmaz. Aksi hâlde tam çözülür.
    pub fn check(&mut self, path: &str, attrs: Option<u32>) -> Verdict {
        let display = platform::display_path(path);
        let trimmed = display.trim_end_matches('\\');
        // Sonu nokta veya boşlukla biten adlar: Windows başka bir öğe üzerinde işlem yapabilir.
        if let Some(last) = trimmed.rsplit('\\').next() {
            if last.ends_with('.') || last.ends_with(' ') {
                return Verdict::Refused(
                    "Adı nokta veya boşlukla bitiyor; güvenli şekilde silinemez.".into(),
                );
            }
        }
        if display.len() <= 3 {
            return Verdict::Refused("Sürücü kökü silinemez.".into());
        }
        // Hem verilen yol hem kanonik (junction/subst/8.3 çözülmüş) yol denetlenir.
        let mut candidates = vec![norm(&display)];
        let canon = match (attrs, trimmed.rsplit_once('\\')) {
            // Kısa (8.3) ad olabilecek adlar ve bağlantılar tam çözülür
            (Some(a), Some((parent, name)))
                if a & platform::ATTR_REPARSE_POINT == 0 && !name.contains('~') =>
            {
                let parent = if parent.len() <= 2 {
                    format!("{parent}\\")
                } else {
                    parent.to_string()
                };
                self.dir_canon
                    .entry(parent.to_lowercase())
                    .or_insert_with(|| platform::canonical(&parent))
                    .as_ref()
                    .map(|p| platform::join(p, name))
            }
            _ => platform::canonical(&display),
        };
        if let Some(c) = canon {
            let c = norm(&c);
            if !candidates.contains(&c) {
                candidates.push(c);
            }
        }
        for cand in &candidates {
            for (i, pn) in self.exact.iter().enumerate() {
                if pn == cand {
                    return Verdict::Refused(format!(
                        "Korumalı konum: {}",
                        platform::display_path(&self.set.exact[i])
                    ));
                }
            }
            for (i, (pn, prefix)) in self.subtree.iter().enumerate() {
                if cand == pn || cand.starts_with(prefix.as_str()) {
                    return Verdict::Refused(format!(
                        "Korumalı konumun içinde: {}",
                        platform::display_path(&self.set.subtree[i])
                    ));
                }
            }
        }
        Verdict::Allowed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set() -> ProtectedSet {
        ProtectedSet {
            subtree: vec![r"C:\Windows".into()],
            exact: vec![
                r"C:\Users".into(),
                r"C:\Users\ali".into(),
                r"C:\Users\ali\Documents".into(),
            ],
        }
    }

    #[test]
    fn refuses_protected_and_children() {
        let s = set();
        assert!(matches!(s.check(r"C:\Windows"), Verdict::Refused(_)));
        assert!(matches!(
            s.check(r"C:\Windows\System32\drivers"),
            Verdict::Refused(_)
        ));
        assert!(matches!(s.check(r"c:\windows\TEMP"), Verdict::Refused(_)));
        assert!(matches!(s.check(r"\\?\C:\Windows\x"), Verdict::Refused(_)));
        assert!(matches!(s.check(r"C:\Users\ali"), Verdict::Refused(_)));
        assert!(matches!(
            s.check(r"C:\Users\ali\Documents\"),
            Verdict::Refused(_)
        ));
        assert!(matches!(s.check(r"C:\"), Verdict::Refused(_)));
    }

    #[test]
    fn allows_inside_exact_protected() {
        let s = set();
        assert_eq!(
            s.check(r"C:\Users\ali\Documents\eski.txt"),
            Verdict::Allowed
        );
        assert_eq!(s.check(r"C:\WindowsOld\x"), Verdict::Allowed);
    }

    #[test]
    fn refuses_trailing_dot_or_space() {
        let s = set();
        assert!(matches!(s.check(r"D:\veri\dosya."), Verdict::Refused(_)));
        assert!(matches!(s.check(r"D:\veri\klasor "), Verdict::Refused(_)));
    }

    #[test]
    fn real_system_set_protects_windows() {
        let s = ProtectedSet::system();
        let win = std::env::var("WINDIR").unwrap();
        assert!(matches!(s.check(&win), Verdict::Refused(_)));
        assert!(matches!(
            s.check(&format!(r"{win}\System32")),
            Verdict::Refused(_)
        ));
        let up = std::env::var("USERPROFILE").unwrap();
        assert!(matches!(s.check(&up), Verdict::Refused(_)));
        assert!(matches!(
            s.check(&format!(r"{up}\AppData\Local")),
            Verdict::Refused(_)
        ));
        assert!(matches!(
            s.check(&format!(r"{up}\Documents")),
            Verdict::Refused(_)
        ));
    }

    #[test]
    fn junction_to_protected_is_refused() {
        // %TEMP% altında Windows klasörüne işaret eden bir junction: kanonik yol korunan konuma çıkar.
        let dir = tempfile::Builder::new()
            .prefix("DiskPilot-test-")
            .tempdir()
            .unwrap();
        let link = dir.path().join("win-link");
        let win = std::env::var("WINDIR").unwrap();
        let ok = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J", &link.to_string_lossy(), &win])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        assert!(ok, "junction oluşturulamadı");
        let s = ProtectedSet::system();
        assert!(matches!(
            s.check(&link.join("System32").to_string_lossy()),
            Verdict::Refused(_)
        ));
        // Toplu denetimde (klasör önbelleğiyle) junction altındaki dosya da yakalanır
        let mut c = s.checker();
        let f = link.join("explorer.exe");
        let attrs = crate::platform::file_attributes(&f.to_string_lossy());
        assert!(attrs.is_some());
        assert!(matches!(
            c.check(&f.to_string_lossy(), attrs),
            Verdict::Refused(_)
        ));
        assert!(
            matches!(
                c.check(&link.join("win.ini").to_string_lossy(), attrs),
                Verdict::Refused(_)
            ),
            "önbellekten de reddedilmeli"
        );
        let free = dir.path().join("serbest.txt");
        std::fs::write(&free, b"x").unwrap();
        assert_eq!(
            c.check(
                &free.to_string_lossy(),
                crate::platform::file_attributes(&free.to_string_lossy())
            ),
            Verdict::Allowed
        );
        // Junction'ın kendisi kaldırılır (hedefe dokunulmaz)
        crate::platform::remove_dir(&link.to_string_lossy()).unwrap();
        assert!(std::path::Path::new(&win).exists());
    }
}
