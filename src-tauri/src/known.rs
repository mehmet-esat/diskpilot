//! Klasör tanıma: bilinen konumlara ad, açıklama ve güvenlik düzeyi verir.
//!
//! Kaynaklar: `known_folders.json` (öncelikli) ve temizlik kuralları (`cleanup_rules.json`).
//! Tanınmayan klasör `None` döner; ona asla "güvenli" ya da "silme" denmez.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use crate::cleanup;

pub const KNOWN_JSON: &str = include_str!("known_folders.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Safe,
    Caution,
    Keep,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub level: Level,
    pub title: String,
    pub what: String,
    pub if_deleted: String,
    pub subtree: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownRef {
    pub id: String,
    pub level: Level,
    /// Klasörün kendisi değil, tanınan bir klasörün içinde.
    pub inherited: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawFile {
    #[allow(dead_code)]
    version: u32,
    folders: Vec<RawFolder>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawFolder {
    id: String,
    level: Level,
    subtree: bool,
    #[serde(default)]
    paths: Vec<String>,
    #[serde(default)]
    names: Vec<String>,
    title: String,
    what: String,
    if_deleted: String,
}

/// Aynı derinlikte birden çok eşleşmede düşük sıra kazanır.
const RANK_PATH: u8 = 0;
const RANK_NAME: u8 = 1;
const RANK_CLEANUP: u8 = 2;

/// Önceden derlenmiş kalıp parçası: düz parçalar `==` ile, jokerli olanlar `wildcard` ile karşılaştırılır.
enum Seg {
    Lit(String),
    Glob(String),
}

impl Seg {
    fn matches(&self, s: &str) -> bool {
        match self {
            Seg::Lit(l) => l == s,
            Seg::Glob(g) => cleanup::wildcard(g, s),
        }
    }
}

struct PathPat {
    segs: Vec<Seg>,
    entry: usize,
    rank: u8,
}

pub struct Scope {
    segs: Vec<String>,
    inside: Option<KnownRef>,
}

impl Scope {
    /// Bu klasörün içindekilerin sınıfı.
    pub fn inside(&self) -> Option<KnownRef> {
        self.inside.clone()
    }
}

pub struct Classifier {
    entries: Vec<Entry>,
    /// Parça sayısına göre gruplanmış yol kalıpları (küçük harf, `*` / `?` olabilir)
    paths: HashMap<usize, Vec<PathPat>>,
    /// Küçük harfli klasör adı → girdi
    names: HashMap<String, usize>,
}

/// Yolu küçük harfli parçalara böler; sondaki `\` ve boş parçalar atılır.
fn segments(path: &str) -> Vec<String> {
    path.split(['\\', '/']).filter(|s| !s.is_empty()).map(|s| s.to_lowercase()).collect()
}

/// `%DEĞİŞKEN%` çözümü; tanımsız değişken varsa `None` (kalıp atlanır).
fn expand(s: &str, vars: &HashMap<String, String>) -> Option<String> {
    let mut out = String::new();
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let end = after.find('%')?;
        out.push_str(vars.get(&after[..end].to_uppercase())?);
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    Some(out)
}

impl Classifier {
    pub fn new(vars: &HashMap<String, String>) -> Self {
        let raw: RawFile = serde_json::from_str(KNOWN_JSON).expect("known_folders.json geçerli olmalı");
        let mut c = Classifier { entries: Vec::new(), paths: HashMap::new(), names: HashMap::new() };
        for f in raw.folders {
            let idx = c.entries.len();
            for p in &f.paths {
                c.add_path(p, vars, idx, RANK_PATH);
            }
            for n in &f.names {
                c.names.insert(n.to_lowercase(), idx);
            }
            c.entries.push(Entry { id: f.id, level: f.level, title: f.title, what: f.what, if_deleted: f.if_deleted, subtree: f.subtree });
        }
        // Temizlik kuralları: klasörün tamamı hedefleniyorsa (dosya süzgeci yoksa) bilinen önbellek sayılır
        for r in cleanup::load_rules().rules {
            if !r.include.is_empty() || !r.recursive {
                continue;
            }
            let idx = c.entries.len();
            for p in &r.paths {
                c.add_path(p, vars, idx, RANK_CLEANUP);
            }
            c.entries.push(Entry {
                id: format!("cleanup:{}", r.id),
                level: if r.default_off { Level::Caution } else { Level::Safe },
                title: if r.app.ends_with("önbelleği") { r.app.clone() } else { format!("{} önbelleği", r.app) },
                what: r.rationale,
                if_deleted: "Uygulama gerektiğinde yeniden oluşturur.".into(),
                subtree: true,
            });
        }
        c
    }

    fn add_path(&mut self, pattern: &str, vars: &HashMap<String, String>, entry: usize, rank: u8) {
        let Some(p) = expand(pattern, vars) else { return };
        let segs = segments(&p);
        // Sürücü köküne çözülen kalıp (ör. TEMP=D:\) bütün sürücüyü sınıflamasın
        if segs.len() < 2 {
            return;
        }
        let segs = segs
            .into_iter()
            .map(|x| if x.contains(['*', '?']) { Seg::Glob(x) } else { Seg::Lit(x) })
            .collect::<Vec<_>>();
        self.paths.entry(segs.len()).or_default().push(PathPat { segs, entry, rank });
    }

    /// `prefix` (parçalar) için bu derinlikteki en iyi eşleşme.
    fn match_at(&self, prefix: &[String]) -> Option<usize> {
        let mut best: Option<(u8, usize)> = None;
        if let Some(list) = self.paths.get(&prefix.len()) {
            for p in list {
                if p.segs.iter().zip(prefix).all(|(pat, s)| pat.matches(s)) && best.is_none_or(|(r, _)| p.rank < r) {
                    best = Some((p.rank, p.entry));
                }
            }
        }
        if let Some(&e) = prefix.last().and_then(|n| self.names.get(n)) {
            if best.is_none_or(|(r, _)| RANK_NAME < r) {
                best = Some((RANK_NAME, e));
            }
        }
        best.map(|(_, e)| e)
    }

    pub fn global() -> &'static Classifier {
        static C: OnceLock<Classifier> = OnceLock::new();
        C.get_or_init(|| {
            let mut vars = HashMap::new();
            for k in [
                "TEMP", "WINDIR", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "USERPROFILE",
                "SystemDrive", "OneDrive",
            ] {
                if let Ok(v) = std::env::var(k) {
                    vars.insert(k.to_uppercase(), v);
                }
            }
            Classifier::new(&vars)
        })
    }

    /// En derin eşleşme kazanır. Üst klasördeki eşleşme yalnızca `subtree` ise "içinde" olarak geçerlidir;
    /// değilse daha yukarıya bakılmaya devam edilir.
    pub fn classify(&self, path: &str) -> Option<KnownRef> {
        self.walk(&segments(path), false)
    }

    /// Klasörün içindekiler (kendi dosyaları, gruplanmış küçük alt klasörler) için sınıf: hep "içinde".
    pub fn classify_inside(&self, path: &str) -> Option<KnownRef> {
        self.walk(&segments(path), true)
    }

    /// Bir klasörün çocuklarını tek tek tam yoldan yeniden sınıflamamak için kapsam (artımlı sınıflandırma).
    pub fn scope(&self, path: &str) -> Scope {
        let segs = segments(path);
        let inside = self.walk(&segs, true);
        Scope { segs, inside }
    }

    /// Kapsamdaki bir çocuğun sınıfı ve çocuğun içindekilerin sınıfı: `(classify, classify_inside)` ile aynı.
    pub fn child(&self, scope: &mut Scope, name: &str) -> (Option<KnownRef>, Option<KnownRef>) {
        scope.segs.push(name.to_lowercase());
        let m = self.match_at(&scope.segs);
        scope.segs.pop();
        match m {
            Some(i) => {
                let e = &self.entries[i];
                let direct = KnownRef { id: e.id.clone(), level: e.level, inherited: false };
                let inside = if e.subtree { Some(KnownRef { inherited: true, ..direct.clone() }) } else { scope.inside.clone() };
                (Some(direct), inside)
            }
            None => (scope.inside.clone(), scope.inside.clone()),
        }
    }

    /// Çocuğun kendi kapsamı (`child`'ın verdiği `inside` ile).
    pub fn child_scope(&self, scope: &Scope, name: &str, inside: Option<KnownRef>) -> Scope {
        let mut segs = scope.segs.clone();
        segs.push(name.to_lowercase());
        Scope { segs, inside }
    }

    fn walk(&self, segs: &[String], inside: bool) -> Option<KnownRef> {
        for d in (1..=segs.len()).rev() {
            let Some(i) = self.match_at(&segs[..d]) else { continue };
            let e = &self.entries[i];
            let inherited = inside || d < segs.len();
            if !inherited || e.subtree {
                return Some(KnownRef { id: e.id.clone(), level: e.level, inherited });
            }
        }
        None
    }

    pub fn entry(&self, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.id == id)
    }

    pub fn catalog(&self) -> Vec<Entry> {
        self.entries.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars() -> HashMap<String, String> {
        [
            ("LOCALAPPDATA", r"C:\U\AppData\Local"),
            ("APPDATA", r"C:\U\AppData\Roaming"),
            ("USERPROFILE", r"C:\U"),
            ("TEMP", r"C:\U\AppData\Local\Temp"),
            ("WINDIR", r"C:\Windows"),
            ("SYSTEMDRIVE", "C:"),
            ("PROGRAMFILES", r"C:\Program Files"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
    }

    fn c() -> Classifier {
        Classifier::new(&vars())
    }

    fn known(id: &str, level: Level, inherited: bool) -> Option<KnownRef> {
        Some(KnownRef { id: id.into(), level, inherited })
    }

    #[test]
    fn exact_path() {
        assert_eq!(c().classify(r"C:\U\AppData\Local\NVIDIA\DXCache"), known("shader-cache", Level::Caution, false));
    }

    #[test]
    fn subtree_inherits() {
        assert_eq!(c().classify(r"C:\U\AppData\Local\NVIDIA\DXCache\abc"), known("shader-cache", Level::Caution, true));
    }

    #[test]
    fn non_subtree_not_inherited() {
        let c = c();
        assert_eq!(c.classify(r"C:\U\AppData"), known("appdata", Level::Keep, false));
        assert_eq!(c.classify(r"C:\U\AppData\Local\Bilinmeyen"), None);
        assert_eq!(c.classify(r"C:\U\AppData\Local\Bilinmeyen\alt"), None);
    }

    #[test]
    fn name_rule() {
        let c = c();
        assert_eq!(c.classify(r"D:\proje\node_modules"), known("node-modules", Level::Caution, false));
        assert_eq!(c.classify(r"D:\x\GPUCache"), known("chromium-cache", Level::Safe, false));
        assert_eq!(c.classify(r"D:\x\GPUCache\data_1"), known("chromium-cache", Level::Safe, true));
    }

    #[test]
    fn deepest_wins() {
        let c = c();
        assert_eq!(c.classify(r"C:\U\Documents\p"), known("personal", Level::Keep, true));
        assert_eq!(c.classify(r"C:\U\Documents\p\node_modules"), known("node-modules", Level::Caution, false));
        assert_eq!(c.classify(r"C:\Program Files\Epic Games\Fortnite"), known("epic-games", Level::Keep, true));
    }

    #[test]
    fn case_and_trailing_slash() {
        assert_eq!(c().classify(r"c:\u\appdata\local\nvidia\dxcache\"), known("shader-cache", Level::Caution, false));
    }

    #[test]
    fn missing_env_var_skipped() {
        let c = Classifier::new(&HashMap::new());
        assert_eq!(c.classify(r"C:\U\AppData\Local\NVIDIA\DXCache"), None);
        // Değişken gerektirmeyen ad kuralları yine çalışır
        assert_eq!(c.classify(r"D:\p\node_modules"), known("node-modules", Level::Caution, false));
    }

    #[test]
    fn drive_root_no_panic() {
        let c = c();
        assert_eq!(c.classify(r"C:\"), None);
        assert_eq!(c.classify(""), None);
        assert_eq!(c.classify(r"\\server\share\x"), None);
    }

    #[test]
    fn cleanup_rules_merged() {
        let c = c();
        // Yalnızca temizlik kuralında olan bir konum (Spotify akış önbelleği)
        let s = c.classify(r"C:\U\AppData\Local\Spotify\Storage").expect("temizlik kuralı tanınmalı");
        assert_eq!(s.level, Level::Safe);
        assert!(s.id.starts_with("cleanup:"));
        // Temizlik kuralında defaultOff olan, ama bilgi dosyası aynı yolu daha iyi anlatıyor
        assert_eq!(c.classify(r"C:\U\AppData\Local\D3DSCache"), known("shader-cache", Level::Caution, false));
        // Discord önbelleği: ad kuralı ve temizlik kuralı aynı derinlikte; bilgi dosyası kazanır
        assert_eq!(c.classify(r"C:\U\AppData\Roaming\discord\Cache\Cache_Data"), known("chromium-cache", Level::Safe, false));
    }

    #[test]
    fn catalog_texts_nonempty() {
        let cat = c().catalog();
        assert!(cat.len() >= 40, "katalog {} girdi", cat.len());
        let mut ids = std::collections::HashSet::new();
        for e in &cat {
            assert!(ids.insert(e.id.clone()), "yinelenen id {}", e.id);
            assert!(!e.title.trim().is_empty() && !e.what.trim().is_empty() && !e.if_deleted.trim().is_empty(), "{} boş metin", e.id);
        }
    }
}

/// Silme onayında gösterilecek uyarı; güvenli ve tanınmayan klasörlerde `None`.
pub fn known_warning(path: &str) -> Option<String> {
    warning_for(Classifier::global(), path)
}

fn warning_for(c: &Classifier, path: &str) -> Option<String> {
    let k = c.classify(path)?;
    let e = c.entry(&k.id)?;
    let title = if k.inherited { format!("{} içinde", e.title) } else { e.title.clone() };
    match k.level {
        Level::Safe => None,
        Level::Caution => Some(format!("Dikkat: {title}. {}", e.if_deleted)),
        Level::Keep => Some(format!("Silinmemesi önerilir: {title}. {}", e.if_deleted)),
    }
}

#[cfg(test)]
mod warning_tests {
    use super::*;

    fn w(path: &str) -> Option<String> {
        let mut vars = HashMap::new();
        vars.insert("LOCALAPPDATA".to_string(), r"C:\U\AppData\Local".to_string());
        vars.insert("USERPROFILE".to_string(), r"C:\U".to_string());
        warning_for(&Classifier::new(&vars), path)
    }

    #[test]
    fn known_warning_texts() {
        let keep = w(r"C:\U\Documents").unwrap();
        assert!(keep.starts_with("Silinmemesi önerilir: Kişisel dosyalar."), "{keep}");
        assert!(keep.contains("Geri gelmez"), "{keep}");
        let caution = w(r"C:\U\AppData\Local\NVIDIA\DXCache").unwrap();
        assert!(caution.starts_with("Dikkat: Shader (gölgelendirici) önbelleği."), "{caution}");
        assert!(caution.contains("10-30 dakika"), "{caution}");
        let inside = w(r"C:\U\AppData\Local\NVIDIA\DXCache\x.bin").unwrap();
        assert!(inside.starts_with("Dikkat: Shader (gölgelendirici) önbelleği içinde."), "{inside}");
        assert_eq!(w(r"C:\U\AppData\Local\pip\cache"), None);
        assert_eq!(w(r"D:\bilinmeyen"), None);
    }
}

#[cfg(test)]
mod inside_tests {
    use super::*;

    #[test]
    fn classify_inside_marks_contents() {
        let mut vars = HashMap::new();
        vars.insert("LOCALAPPDATA".to_string(), r"C:\U\AppData\Local".to_string());
        vars.insert("USERPROFILE".to_string(), r"C:\U".to_string());
        let c = Classifier::new(&vars);
        // Shader klasörünün kendi dosyaları: içinde
        assert_eq!(
            c.classify_inside(r"C:\U\AppData\Local\NVIDIA\DXCache"),
            Some(KnownRef { id: "shader-cache".into(), level: Level::Caution, inherited: true })
        );
        // AppData'nın içi alt ağaç değil: tanınmıyor
        assert_eq!(c.classify_inside(r"C:\U\AppData\Local"), None);
        assert_eq!(c.classify_inside(r"D:\bilinmeyen"), None);
    }
}

#[cfg(test)]
mod review_tests {
    use super::*;

    fn c() -> Classifier {
        let mut v = HashMap::new();
        for (k, x) in [
            ("LOCALAPPDATA", r"C:\U\AppData\Local"),
            ("APPDATA", r"C:\U\AppData\Roaming"),
            ("USERPROFILE", r"C:\U"),
            ("TEMP", r"C:\U\AppData\Local\Temp"),
            ("WINDIR", r"C:\Windows"),
            ("SYSTEMDRIVE", "C:"),
            ("PROGRAMFILES", r"C:\Program Files"),
        ] {
            v.insert(k.to_string(), x.to_string());
        }
        Classifier::new(&v)
    }

    /// Sürücü köküne çözülen değişken bütün sürücüyü yeşile boyamamalı.
    #[test]
    fn drive_root_variable_ignored() {
        let mut v = HashMap::new();
        v.insert("TEMP".to_string(), r"D:\".to_string());
        let c = Classifier::new(&v);
        assert_eq!(c.classify(r"D:\Belgelerim\tez.docx"), None);
    }

    /// Artımlı sınıflandırma (kapsam + çocuk) tam yol sınıflandırmasıyla aynı sonucu vermeli.
    #[test]
    fn scope_matches_full_classify() {
        let c = c();
        let cases: &[(&str, &[&str])] = &[
            (r"C:\U\AppData\Local", &["NVIDIA", "D3DSCache", "pip", "Temp", "Bilinmeyen", "Packages"]),
            (r"C:\U\AppData\Local\NVIDIA", &["DXCache", "GLCache", "x"]),
            (r"C:\U\AppData\Local\NVIDIA\DXCache", &["a.bin", "alt"]),
            (r"C:\U", &["AppData", "Documents", ".android", ".cache", "Epic Games"]),
            (r"C:\U\Documents\p", &["node_modules", "src"]),
            (r"C:\U\AppData\Roaming\discord\Cache", &["Cache_Data"]),
            (r"C:\", &["Windows", "Program Files", "Users", "pagefile.sys", "Oyunlar"]),
            (r"D:\x", &["GPUCache", "y"]),
        ];
        for (parent, names) in cases {
            let mut s = c.scope(parent);
            assert_eq!(s.inside(), c.classify_inside(parent), "inside {parent}");
            for name in *names {
                let full = format!("{}\\{}", parent.trim_end_matches('\\'), name);
                let (known, inside) = c.child(&mut s, name);
                assert_eq!(known, c.classify(&full), "known {full}");
                assert_eq!(inside, c.classify_inside(&full), "inside {full}");
            }
        }
    }

    /// Ölçüm: `cargo test --release --lib known -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn perf_children() {
        let c = c();
        let names: Vec<String> = (0..30_000).map(|i| format!("dosya_{i}.tmp")).collect();
        let t = std::time::Instant::now();
        let mut s = c.scope(r"C:\U\AppData\Local\Temp");
        let mut n = 0;
        for name in &names {
            n += c.child(&mut s, name).0.is_some() as usize;
        }
        println!("30 000 dosya (kapsamla): {:?}, {n} tanındı", t.elapsed());
        let t = std::time::Instant::now();
        for name in &names {
            n += c.classify(&format!(r"C:\U\AppData\Local\Temp\{name}")).is_some() as usize;
        }
        println!("30 000 dosya (tam yol): {:?}, toplam {n}", t.elapsed());
    }
}
