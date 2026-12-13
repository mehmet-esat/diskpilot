//! Smart Cleanup kural motoru (plan §2.4).
//!
//! İlke: bir dosya yalnızca belgelenmiş bir önbellek/geçici/log konumunda olduğu için aday olur.
//! Yaş, gerekçe değil yalnızca ek bir daraltıcı süzgeçtir.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::platform;

pub const RULES_JSON: &str = include_str!("cleanup_rules.json");

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleFile {
    pub rules_version: u32,
    pub global_never: Vec<String>,
    pub rules: Vec<Rule>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    pub category: String,
    pub app: String,
    pub paths: Vec<String>,
    #[serde(default = "yes")]
    pub recursive: bool,
    #[serde(default)]
    pub include: Vec<String>,
    #[serde(default)]
    pub never: Vec<String>,
    #[serde(default)]
    pub min_age_hours: u64,
    #[serde(default)]
    pub process_guard: Vec<String>,
    #[serde(default)]
    pub service_guard: Vec<String>,
    #[serde(default)]
    pub requires_admin: bool,
    /// Kategori seçilse bile bu kural varsayılan olarak seçili gelmez (kullanıcı açıkça seçmeli).
    #[serde(default)]
    pub default_off: bool,
    pub rationale: String,
    pub reference: String,
}

fn yes() -> bool {
    true
}

pub fn load_rules() -> RuleFile {
    serde_json::from_str(RULES_JSON).expect("cleanup_rules.json geçerli olmalı")
}

/// Joker karakterli ad eşleştirme (büyük/küçük harf duyarsız). `*` ve `?` desteklenir.
pub fn wildcard(pattern: &str, name: &str) -> bool {
    let p: Vec<char> = pattern.to_lowercase().chars().collect();
    let n: Vec<char> = name.to_lowercase().chars().collect();
    let (mut pi, mut ni) = (0usize, 0usize);
    let (mut star, mut mark) = (usize::MAX, 0usize);
    while ni < n.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == n[ni]) {
            pi += 1;
            ni += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star = pi;
            mark = ni;
            pi += 1;
        } else if star != usize::MAX {
            pi = star + 1;
            mark += 1;
            ni = mark;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

/// Ortam: %DEĞİŞKEN% çözümü için. Testlerde sahte köklerle doldurulur.
#[derive(Debug, Clone)]
pub struct Env {
    pub vars: HashMap<String, String>,
    pub now_ms: i64,
    pub is_admin: bool,
    pub running: Vec<String>,
    pub running_services: Vec<String>,
}

impl Env {
    pub fn system(is_admin: bool) -> Self {
        let mut vars = HashMap::new();
        for k in ["TEMP", "WINDIR", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "USERPROFILE"] {
            if let Ok(v) = std::env::var(k) {
                vars.insert(k.to_uppercase(), v);
            }
        }
        let running = platform::list_processes(false).into_iter().map(|p| p.name.to_lowercase()).collect();
        Env { vars, now_ms: chrono::Local::now().timestamp_millis(), is_admin, running, running_services: running_services() }
    }

    fn expand(&self, s: &str) -> Option<String> {
        let mut out = String::new();
        let mut rest = s;
        while let Some(start) = rest.find('%') {
            out.push_str(&rest[..start]);
            let after = &rest[start + 1..];
            let end = after.find('%')?;
            let key = after[..end].to_uppercase();
            out.push_str(self.vars.get(&key)?);
            rest = &after[end + 1..];
        }
        out.push_str(rest);
        Some(out)
    }
}

fn running_services() -> Vec<String> {
    let mut out = Vec::new();
    for svc in ["wuauserv", "bits"] {
        if let Ok(o) = std::process::Command::new("sc").args(["query", svc]).output() {
            let t = String::from_utf8_lossy(&o.stdout).to_uppercase();
            if t.contains("RUNNING") || t.contains("START_PENDING") || t.contains("STOP_PENDING") {
                out.push(svc.to_string());
            }
        }
    }
    out
}

/// Joker içeren yolu gerçek klasörlere açar. `*` yalnızca tek bir yol parçasıyla eşleşir.
fn resolve_pattern(pattern: &str) -> Vec<String> {
    let parts: Vec<&str> = pattern.split('\\').collect();
    let mut current: Vec<String> = vec![parts[0].to_string() + "\\"];
    for part in &parts[1..] {
        if part.is_empty() {
            continue;
        }
        let mut next = Vec::new();
        for base in &current {
            if part.contains('*') || part.contains('?') {
                if let Ok(entries) = platform::list_dir(base) {
                    for e in entries {
                        if e.is_dir() && !e.is_reparse() && wildcard(part, &e.name) {
                            next.push(platform::join(base, &e.name));
                        }
                    }
                }
            } else {
                next.push(platform::join(base, part));
            }
        }
        current = next;
    }
    current
        .into_iter()
        .filter(|p| {
            platform::file_attributes(p)
                .map(|a| a & platform::ATTR_DIRECTORY != 0 && a & platform::ATTR_REPARSE_POINT == 0)
                .unwrap_or(false)
        })
        .collect()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupFile {
    pub path: String,
    pub size: u64,
    pub mtime: i64,
    pub rule: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleResult {
    pub id: String,
    pub app: String,
    pub rationale: String,
    pub reference: String,
    pub size: u64,
    pub count: u64,
    pub skipped_recent: u64,
    pub blocked: Option<String>,
    pub default_off: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryResult {
    pub id: String,
    pub size: u64,
    pub count: u64,
    pub rules: Vec<RuleResult>,
    #[serde(skip)]
    pub files: Vec<CleanupFile>,
}

pub struct ScanFlags<'a> {
    pub cancel: &'a std::sync::atomic::AtomicBool,
}

fn collect(
    dir: &str,
    rule: &Rule,
    never: &[String],
    env: &Env,
    out: &mut Vec<CleanupFile>,
    recent: &mut u64,
    depth: usize,
    flags: &ScanFlags,
) {
    if flags.cancel.load(std::sync::atomic::Ordering::Relaxed) || depth > 256 {
        return;
    }
    let Ok(entries) = platform::list_dir(dir) else { return };
    let min_age_ms = (rule.min_age_hours as i64) * 3_600_000;
    for e in entries {
        let p = platform::join(dir, &e.name);
        if never.iter().any(|n| wildcard(n, &e.name)) {
            continue;
        }
        if e.is_dir() {
            // Bağlantılar asla izlenmez
            if rule.recursive && !e.is_reparse() {
                collect(&p, rule, never, env, out, recent, depth + 1, flags);
            }
            continue;
        }
        if e.is_reparse() || e.is_cloud_only() {
            continue;
        }
        if !rule.include.is_empty() && !rule.include.iter().any(|i| wildcard(i, &e.name)) {
            continue;
        }
        if min_age_ms > 0 && env.now_ms - e.mtime < min_age_ms {
            *recent += 1;
            continue;
        }
        out.push(CleanupFile { path: p, size: e.size, mtime: e.mtime, rule: rule.id.clone() });
    }
}

pub fn run_rule(rule: &Rule, global_never: &[String], env: &Env, flags: &ScanFlags) -> (RuleResult, Vec<CleanupFile>) {
    let mut res = RuleResult {
        id: rule.id.clone(),
        app: rule.app.clone(),
        rationale: rule.rationale.clone(),
        reference: rule.reference.clone(),
        size: 0,
        count: 0,
        skipped_recent: 0,
        blocked: None,
        default_off: rule.default_off,
    };
    let mut files = Vec::new();
    let never: Vec<String> = global_never.iter().chain(rule.never.iter()).cloned().collect();
    let mut dirs = Vec::new();
    for p in &rule.paths {
        if let Some(expanded) = env.expand(p) {
            dirs.extend(resolve_pattern(&expanded));
        }
    }
    let mut recent = 0;
    for d in &dirs {
        collect(d, rule, &never, env, &mut files, &mut recent, 0, flags);
    }
    res.skipped_recent = recent;
    res.size = files.iter().map(|f| f.size).sum();
    res.count = files.len() as u64;
    if rule.requires_admin && !env.is_admin {
        res.blocked = Some("Yönetici izni gerekiyor. DiskPilot'u yönetici olarak yeniden başlatın.".into());
    } else if let Some(p) = rule.process_guard.iter().find(|p| env.running.contains(&p.to_lowercase())) {
        res.blocked = Some(format!("{} şu an açık ({}). Güvenli temizlik için önce kapatın.", rule.app, p));
    } else if let Some(s) = rule.service_guard.iter().find(|s| env.running_services.contains(&s.to_lowercase())) {
        res.blocked = Some(format!("Windows hizmeti çalışıyor ({s}). Güncelleme sırasında bu önbellek silinmez."));
    }
    (res, files)
}

pub fn run_all(env: &Env, flags: &ScanFlags) -> Vec<CategoryResult> {
    let rf = load_rules();
    let mut cats: Vec<CategoryResult> = Vec::new();
    for rule in &rf.rules {
        if flags.cancel.load(std::sync::atomic::Ordering::Relaxed) {
            break;
        }
        let (r, files) = run_rule(rule, &rf.global_never, env, flags);
        let cat = match cats.iter_mut().find(|c| c.id == rule.category) {
            Some(c) => c,
            None => {
                cats.push(CategoryResult { id: rule.category.clone(), size: 0, count: 0, rules: Vec::new(), files: Vec::new() });
                cats.last_mut().unwrap()
            }
        };
        if r.blocked.is_none() {
            cat.size += r.size;
            cat.count += r.count;
            cat.files.extend(files);
        }
        cat.rules.push(r);
    }
    cats
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::AtomicBool;

    #[test]
    fn wildcard_works() {
        assert!(wildcard("Login Data*", "Login Data For Account"));
        assert!(wildcard("*.kdbx", "Kasa.KDBX"));
        assert!(wildcard("thumbcache_*.db", "thumbcache_256.db"));
        assert!(!wildcard("thumbcache_*.db", "thumbcache_256.dbx"));
        assert!(wildcard("f_??????", "f_00001a"));
        assert!(!wildcard("Cookies*", "MyCookie"));
    }

    #[test]
    fn rules_are_complete() {
        let rf = load_rules();
        assert!(rf.rules.len() >= 15);
        let mut ids = std::collections::HashSet::new();
        for r in &rf.rules {
            assert!(ids.insert(r.id.clone()), "yinelenen kural kimliği {}", r.id);
            assert!(r.rationale.len() > 40, "{} kuralında gerekçe yetersiz", r.id);
            assert!(!r.reference.is_empty(), "{} kuralında dayanak yok", r.id);
            assert!(!r.paths.is_empty());
            for p in &r.paths {
                assert!(p.starts_with('%'), "{}: yol bilinen bir ortam köküyle başlamalı: {p}", r.id);
                // Hiçbir kural bir kullanıcı belge klasörünü hedeflemez
                let lower = p.to_lowercase();
                for bad in ["documents", "desktop", "downloads", "pictures", "music", "videos", "onedrive"] {
                    assert!(!lower.contains(bad), "{}: kişisel klasör hedefleniyor", r.id);
                }
            }
            assert!(["temp", "appcache", "browser", "logs", "wucache"].contains(&r.category.as_str()));
        }
        // Silinmesi oyunlarda takılmaya yol açan önbellek varsayılan olarak seçili gelmez
        assert!(rf.rules.iter().find(|r| r.id == "gpu-shader-cache").unwrap().default_off);
    }

    /// Sahte bir profil kökü kurar; gerçek kullanıcı dosyalarına dokunulmaz.
    fn fake_env(root: &std::path::Path, running: Vec<String>) -> Env {
        let mut vars = HashMap::new();
        for (k, sub) in [
            ("TEMP", "Temp"),
            ("WINDIR", "Windows"),
            ("APPDATA", "Roaming"),
            ("LOCALAPPDATA", "Local"),
            ("PROGRAMDATA", "ProgramData"),
            ("PROGRAMFILES(X86)", "PF86"),
            ("USERPROFILE", "Profile"),
        ] {
            let p = root.join(sub);
            fs::create_dir_all(&p).unwrap();
            vars.insert(k.to_string(), p.to_string_lossy().to_string());
        }
        Env { vars, now_ms: chrono::Local::now().timestamp_millis(), is_admin: false, running, running_services: vec![] }
    }

    fn write(p: &std::path::Path, bytes: usize) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, vec![7u8; bytes]).unwrap();
    }

    fn set_old(p: &std::path::Path) {
        let f = fs::OpenOptions::new().write(true).open(p).unwrap();
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(3 * 24 * 3600);
        f.set_modified(old).unwrap();
    }

    #[test]
    fn chrome_rule_targets_only_cache_and_never_secrets() {
        let dir = tempfile::Builder::new().prefix("DiskPilot-test-").tempdir().unwrap();
        let root = dir.path();
        let env = fake_env(root, vec![]);
        let ud = root.join(r"Local\Google\Chrome\User Data");
        write(&ud.join(r"Default\Cache\Cache_Data\data_0"), 1000);
        write(&ud.join(r"Default\Cache\Cache_Data\f_000001"), 2000);
        write(&ud.join(r"Profile 1\Code Cache\js\abc"), 500);
        write(&ud.join(r"Default\Login Data"), 10);
        write(&ud.join(r"Default\Cookies"), 10);
        write(&ud.join(r"Default\History"), 10);
        write(&ud.join(r"Default\Bookmarks"), 10);
        // Önbellek klasörüne yanlışlıkla düşmüş hassas adlı dosya da korunur
        write(&ud.join(r"Default\Cache\Cache_Data\Login Data"), 10);
        // Komşu, adı benzeyen ama önbellek olmayan klasör
        write(&ud.join(r"Default\Cache Backup\x.bin"), 999);

        let rf = load_rules();
        let rule = rf.rules.iter().find(|r| r.id == "chrome-cache").unwrap();
        let cancel = AtomicBool::new(false);
        let (r, files) = run_rule(rule, &rf.global_never, &env, &ScanFlags { cancel: &cancel });
        assert_eq!(r.count, 3, "{files:?}");
        assert_eq!(r.size, 3500);
        for f in &files {
            let n = f.path.to_lowercase();
            assert!(!n.contains("login data") && !n.contains("cookies") && !n.contains("history") && !n.contains("bookmarks"));
            assert!(!n.contains("cache backup"));
        }
        assert!(r.blocked.is_none());
    }

    #[test]
    fn running_browser_blocks_category() {
        let dir = tempfile::Builder::new().prefix("DiskPilot-test-").tempdir().unwrap();
        let env = fake_env(dir.path(), vec!["chrome.exe".into()]);
        write(&dir.path().join(r"Local\Google\Chrome\User Data\Default\GPUCache\data_1"), 100);
        let rf = load_rules();
        let rule = rf.rules.iter().find(|r| r.id == "chrome-cache").unwrap();
        let cancel = AtomicBool::new(false);
        let (r, _) = run_rule(rule, &rf.global_never, &env, &ScanFlags { cancel: &cancel });
        assert!(r.blocked.is_some());
    }

    #[test]
    fn temp_age_filter_only_narrows() {
        let dir = tempfile::Builder::new().prefix("DiskPilot-test-").tempdir().unwrap();
        let env = fake_env(dir.path(), vec![]);
        let old = dir.path().join(r"Temp\old.tmp");
        let fresh = dir.path().join(r"Temp\installer\fresh.msi");
        let doc = dir.path().join(r"Temp\rapor.docx");
        write(&old, 100);
        write(&fresh, 100);
        write(&doc, 100);
        set_old(&old);
        set_old(&doc);
        let rf = load_rules();
        let rule = rf.rules.iter().find(|r| r.id == "user-temp").unwrap();
        let cancel = AtomicBool::new(false);
        let (r, files) = run_rule(rule, &rf.global_never, &env, &ScanFlags { cancel: &cancel });
        assert_eq!(r.count, 1, "{files:?}");
        assert!(files[0].path.ends_with("old.tmp"));
        assert_eq!(r.skipped_recent, 1);
    }

    #[test]
    fn junction_inside_cache_is_not_followed() {
        let dir = tempfile::Builder::new().prefix("DiskPilot-test-").tempdir().unwrap();
        let env = fake_env(dir.path(), vec![]);
        let precious = dir.path().join(r"Profile\Documents\tez.txt");
        write(&precious, 50);
        let cache = dir.path().join(r"Roaming\discord\GPUCache");
        write(&cache.join("data_0"), 10);
        let link = cache.join("link-to-docs");
        let ok = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J", &link.to_string_lossy(), &dir.path().join(r"Profile\Documents").to_string_lossy()])
            .output()
            .unwrap()
            .status
            .success();
        assert!(ok);
        let rf = load_rules();
        let rule = rf.rules.iter().find(|r| r.id == "discord-cache").unwrap();
        let cancel = AtomicBool::new(false);
        let (r, files) = run_rule(rule, &rf.global_never, &env, &ScanFlags { cancel: &cancel });
        assert_eq!(r.count, 1, "{files:?}");
        assert!(files.iter().all(|f| !f.path.contains("tez.txt")));
    }

    #[test]
    fn admin_rule_blocked_without_admin() {
        let dir = tempfile::Builder::new().prefix("DiskPilot-test-").tempdir().unwrap();
        let env = fake_env(dir.path(), vec![]);
        let f = dir.path().join(r"Windows\Temp\x.tmp");
        write(&f, 10);
        set_old(&f);
        let rf = load_rules();
        let rule = rf.rules.iter().find(|r| r.id == "windows-temp").unwrap();
        let cancel = AtomicBool::new(false);
        let (r, _) = run_rule(rule, &rf.global_never, &env, &ScanFlags { cancel: &cancel });
        assert_eq!(r.count, 1);
        assert!(r.blocked.is_some());
    }
}
