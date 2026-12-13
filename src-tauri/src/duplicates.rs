//! Yinelenen dosya bulucu (plan §2.6): boyut → ilk+son 64 KB → tam xxh3-128.

use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use rayon::prelude::*;
use serde::Serialize;
use xxhash_rust::xxh3::{Xxh3, xxh3_128};

use crate::platform;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DupFile {
    pub path: String,
    pub mtime: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DupGroup {
    pub id: u32,
    pub size: u64,
    pub wasted: u64,
    pub files: Vec<DupFile>,
}

#[derive(Default)]
pub struct DupProgress {
    pub phase: AtomicU64, // 0 listeleme, 1 kısmi özet, 2 tam özet, 3 bitti
    pub files_seen: AtomicU64,
    pub bytes_hashed: AtomicU64,
    pub bytes_to_hash: AtomicU64,
}

pub struct DupOptions {
    pub roots: Vec<String>,
    pub min_size: u64,
    pub skip_system: bool,
}

struct Candidate {
    path: String,
    size: u64,
    mtime: i64,
    file_id: u64,
}

fn system_skips() -> Vec<String> {
    let mut v = Vec::new();
    for k in ["WINDIR", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "APPDATA", "LOCALAPPDATA"] {
        if let Ok(p) = std::env::var(k) {
            v.push(p.to_lowercase());
        }
    }
    v
}

fn walk(dir: &str, opts: &DupOptions, skips: &[String], out: &mut Vec<Candidate>, prog: &DupProgress, cancel: &AtomicBool, depth: usize) {
    if cancel.load(Ordering::Relaxed) || depth > 512 {
        return;
    }
    if opts.skip_system {
        let l = dir.to_lowercase();
        if skips.iter().any(|s| l == *s || l.starts_with(&format!("{s}\\"))) {
            return;
        }
    }
    let Ok(entries) = platform::list_dir(dir) else { return };
    for e in entries {
        let p = platform::join(dir, &e.name);
        if e.is_dir() {
            if !e.is_reparse() {
                walk(&p, opts, skips, out, prog, cancel, depth + 1);
            }
            continue;
        }
        prog.files_seen.fetch_add(1, Ordering::Relaxed);
        // Bulutta olan dosyalar asla okunmaz (indirme tetiklenmez), bağlantılar atlanır.
        if e.is_reparse() || e.is_cloud_only() || e.size < opts.min_size || e.size == 0 {
            continue;
        }
        out.push(Candidate { path: p, size: e.size, mtime: e.mtime, file_id: e.file_id });
    }
}

const EDGE: u64 = 64 * 1024;

fn partial_hash(path: &str, size: u64) -> Option<u128> {
    let mut f = std::fs::File::open(platform::long_path(path)).ok()?;
    let mut buf = vec![0u8; (EDGE.min(size)) as usize];
    f.read_exact(&mut buf).ok()?;
    if size > EDGE * 2 {
        let mut tail = vec![0u8; EDGE as usize];
        f.seek(SeekFrom::End(-(EDGE as i64))).ok()?;
        f.read_exact(&mut tail).ok()?;
        buf.extend_from_slice(&tail);
    }
    Some(xxh3_128(&buf))
}

fn full_hash(path: &str, prog: &DupProgress, cancel: &AtomicBool) -> Option<u128> {
    let mut f = std::fs::File::open(platform::long_path(path)).ok()?;
    let mut h = Xxh3::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        if cancel.load(Ordering::Relaxed) {
            return None;
        }
        let n = f.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
        prog.bytes_hashed.fetch_add(n as u64, Ordering::Relaxed);
    }
    Some(h.digest128())
}

pub fn find(opts: &DupOptions, prog: &DupProgress, cancel: &AtomicBool) -> Vec<DupGroup> {
    let skips = system_skips();
    let mut cands = Vec::new();
    for r in &opts.roots {
        // Kullanıcının bilerek seçtiği klasör bir sistem klasörünün içindeyse o klasör atlanmaz;
        // yalnızca seçilen klasörün altında kalan sistem klasörleri atlanır.
        let rl = r.trim_end_matches('\\').to_lowercase();
        let eff: Vec<String> = skips.iter().filter(|s| rl != **s && !rl.starts_with(&format!("{s}\\"))).cloned().collect();
        walk(r, opts, &eff, &mut cands, prog, cancel, 0);
    }
    // Aynı dosyanın sabit bağlantıları (aynı kimlik) yinelenen sayılmaz.
    let mut seen_ids = HashSet::new();
    cands.retain(|c| c.file_id == 0 || seen_ids.insert(c.file_id));

    let mut by_size: HashMap<u64, Vec<Candidate>> = HashMap::new();
    for c in cands {
        by_size.entry(c.size).or_default().push(c);
    }
    let size_groups: Vec<Vec<Candidate>> = by_size.into_values().filter(|g| g.len() > 1).collect();

    prog.phase.store(1, Ordering::SeqCst);
    let partial: Vec<Vec<Candidate>> = size_groups
        .into_par_iter()
        .flat_map(|g| {
            if cancel.load(Ordering::Relaxed) {
                return Vec::new();
            }
            let mut m: HashMap<u128, Vec<Candidate>> = HashMap::new();
            for c in g {
                if let Some(h) = partial_hash(&c.path, c.size) {
                    m.entry(h).or_default().push(c);
                }
            }
            m.into_values().filter(|g| g.len() > 1).collect::<Vec<_>>()
        })
        .collect();

    prog.phase.store(2, Ordering::SeqCst);
    let total: u64 = partial.iter().flat_map(|g| g.iter()).map(|c| c.size).sum();
    prog.bytes_to_hash.store(total, Ordering::SeqCst);

    let mut groups: Vec<DupGroup> = partial
        .into_par_iter()
        .flat_map(|g| {
            let mut m: HashMap<u128, Vec<Candidate>> = HashMap::new();
            for c in g {
                // Küçük dosyalarda kısmi özet zaten tüm içeriktir
                let h = if c.size <= EDGE * 2 { partial_hash(&c.path, c.size) } else { full_hash(&c.path, prog, cancel) };
                if let Some(h) = h {
                    m.entry(h).or_default().push(c);
                }
            }
            m.into_values()
                .filter(|g| g.len() > 1)
                .map(|mut g| {
                    g.sort_by(|a, b| b.mtime.cmp(&a.mtime));
                    let size = g[0].size;
                    DupGroup {
                        id: 0,
                        size,
                        wasted: size * (g.len() as u64 - 1),
                        files: g.into_iter().map(|c| DupFile { path: c.path, mtime: c.mtime }).collect(),
                    }
                })
                .collect::<Vec<_>>()
        })
        .collect();
    groups.sort_by(|a, b| b.wasted.cmp(&a.wasted));
    for (i, g) in groups.iter_mut().enumerate() {
        g.id = i as u32;
    }
    prog.phase.store(3, Ordering::SeqCst);
    groups
}

/// Her grupta en az bir kopyanın kalmasını zorlar. Seçim bir grubun tamamını kapsıyorsa reddeder.
pub fn validate_selection(groups: &[DupGroup], selected: &[String]) -> Result<(), String> {
    let sel: HashSet<String> = selected.iter().map(|s| s.to_lowercase()).collect();
    for g in groups {
        if g.files.iter().all(|f| sel.contains(&f.path.to_lowercase())) {
            return Err(format!(
                "Bir gruptaki tüm kopyalar seçilmiş ({}). Her gruptan en az bir kopya korunmalıdır.",
                platform::display_path(&g.files[0].path)
            ));
        }
    }
    Ok(())
}

/// Silmeden hemen önce: seçili dosyaların hâlâ grubun geri kalanıyla aynı içerikte olduğunu doğrular.
pub fn reverify(groups: &[DupGroup], selected: &[String]) -> Result<(), String> {
    let sel: HashSet<String> = selected.iter().map(|s| s.to_lowercase()).collect();
    let prog = DupProgress::default();
    let cancel = AtomicBool::new(false);
    for g in groups {
        let chosen: Vec<&DupFile> = g.files.iter().filter(|f| sel.contains(&f.path.to_lowercase())).collect();
        if chosen.is_empty() {
            continue;
        }
        let keeper = g.files.iter().find(|f| !sel.contains(&f.path.to_lowercase())).expect("doğrulandı");
        let kh = full_hash(&keeper.path, &prog, &cancel).ok_or_else(|| format!("Korunan kopya okunamadı: {}", keeper.path))?;
        for f in chosen {
            let h = full_hash(&f.path, &prog, &cancel).ok_or_else(|| format!("Dosya okunamadı: {}", f.path))?;
            if h != kh {
                return Err(format!("Dosya tarama sonrası değişmiş, artık yinelenen değil: {}", platform::display_path(&f.path)));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn finds_groups_and_ignores_hardlinks() {
        let dir = tempfile::Builder::new().prefix("DiskPilot-test-").tempdir().unwrap();
        let r = dir.path();
        let big: Vec<u8> = (0..300_000u32).map(|i| (i % 251) as u8).collect();
        let mut big2 = big.clone();
        big2[150_000] ^= 1; // aynı boyut, ortası farklı (kısmi özet aynı, tam özet farklı)
        fs::create_dir_all(r.join("a")).unwrap();
        fs::create_dir_all(r.join("b")).unwrap();
        fs::write(r.join("a/x.bin"), &big).unwrap();
        fs::write(r.join("b/x kopya.bin"), &big).unwrap();
        fs::write(r.join("b/farkli.bin"), &big2).unwrap();
        fs::write(r.join("a/kucuk1.txt"), b"ayni icerik").unwrap();
        fs::write(r.join("b/kucuk2.txt"), b"ayni icerik").unwrap();
        fs::hard_link(r.join("a/x.bin"), r.join("a/x-hardlink.bin")).unwrap();
        fs::write(r.join("bos1"), b"").unwrap();
        fs::write(r.join("bos2"), b"").unwrap();

        let opts = DupOptions { roots: vec![r.to_string_lossy().into()], min_size: 1, skip_system: false };
        let prog = DupProgress::default();
        let cancel = AtomicBool::new(false);
        let groups = find(&opts, &prog, &cancel);
        assert_eq!(groups.len(), 2, "{groups:?}");
        let g_big = groups.iter().find(|g| g.size == 300_000).unwrap();
        assert_eq!(g_big.files.len(), 2, "hard link ayrı kopya sayılmamalı: {:?}", g_big.files);
        assert!(g_big.files.iter().all(|f| !f.path.ends_with("farkli.bin")));
        assert_eq!(g_big.wasted, 300_000);
        let g_small = groups.iter().find(|g| g.size == 11).unwrap();
        assert_eq!(g_small.files.len(), 2);

        // Seçilen kök AppData\Local\Temp altında olsa bile "sistem klasörlerini atla" onu atlamaz
        let opts_sys = DupOptions { roots: opts.roots.clone(), min_size: 1, skip_system: true };
        let groups_sys = find(&opts_sys, &DupProgress::default(), &AtomicBool::new(false));
        assert_eq!(groups_sys.len(), 2, "kullanıcının seçtiği klasör atlanmamalı");

        // Her gruptan en az bir kopya kalmalı
        let all: Vec<String> = g_small.files.iter().map(|f| f.path.clone()).collect();
        assert!(validate_selection(&groups, &all).is_err());
        assert!(validate_selection(&groups, &all[..1]).is_ok());
        assert!(reverify(&groups, &all[..1]).is_ok());

        // Tarama sonrası değişen dosya yeniden doğrulamada yakalanır
        fs::write(&all[0], b"degisti!!!!").unwrap();
        assert!(reverify(&groups, &all[..1]).is_err());
    }
}
