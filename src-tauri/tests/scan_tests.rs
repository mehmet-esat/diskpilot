//! Tarayıcı ve silme hattı entegrasyon testleri.
//! Hepsi %TEMP%\DiskPilot-test-* altında üretilen yapay dosyalarda çalışır.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use diskpilot_lib::fsops::{DeleteFlow, DeleteMode, DeleteRequestItem};
use diskpilot_lib::safety::ProtectedSet;
use diskpilot_lib::scan::{self, ScanControl, ScanOptions, ScanTree, flags};

fn tmp() -> tempfile::TempDir {
    tempfile::Builder::new().prefix("DiskPilot-test-").tempdir().unwrap()
}

fn write(p: &Path, n: usize) {
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, vec![1u8; n]).unwrap();
}

fn junction(link: &Path, target: &Path) {
    let ok = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J", &link.to_string_lossy(), &target.to_string_lossy()])
        .output()
        .unwrap()
        .status
        .success();
    assert!(ok, "junction oluşturulamadı: {link:?}");
}

fn run_scan(root: &Path, threads: usize) -> Arc<ScanTree> {
    let root = scan::normalize_root(&root.to_string_lossy()).unwrap();
    let tree = Arc::new(ScanTree::new(&root, true));
    let ctrl = Arc::new(ScanControl::default());
    let prog = Arc::new(scan::Progress::default());
    scan::scan(&root, ScanOptions { threads, ..Default::default() }, ctrl, prog, tree.clone()).unwrap();
    tree
}

/// Yol (köke göre) → (toplam boyut, toplam dosya)
fn table(tree: &ScanTree) -> std::collections::BTreeMap<String, (u64, u64, u16)> {
    let nodes = tree.nodes.read();
    let root = scan::node_path(&nodes, 0);
    (0..nodes.len() as u32)
        .filter(|&i| nodes[i as usize].flags & flags::DELETED == 0)
        .map(|i| {
            let p = scan::node_path(&nodes, i);
            let rel = p.strip_prefix(&root).unwrap_or(&p).trim_start_matches('\\').to_string();
            let n = &nodes[i as usize];
            (rel, (n.total_size, n.total_files, n.flags))
        })
        .collect()
}

#[test]
fn hierarchy_and_single_count() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"Steam\steamapps\common\Oyun\data.pak"), 10_000);
    write(&r.join(r"Steam\steamapps\common\Oyun\exe.bin"), 2_000);
    write(&r.join(r"Steam\steam.dll"), 500);
    write(&r.join(r"Belgeler\not.txt"), 100);
    write(&r.join("kok.txt"), 7);
    let t = run_scan(r, 4);
    let tb = table(&t);
    assert_eq!(tb[""].0, 12_607);
    assert_eq!(tb[""].1, 5);
    assert_eq!(tb["Steam"].0, 12_500);
    assert_eq!(tb[r"Steam\steamapps"].0, 12_000);
    assert_eq!(tb[r"Steam\steamapps\common"].0, 12_000);
    assert_eq!(tb["Belgeler"].0, 100);
    // Kökün doğrudan çocukları yalnızca üst seviye klasörlerdir: common ana listede görünmez
    let nodes = t.nodes.read();
    let names: Vec<String> = nodes[0].children.iter().map(|&c| nodes[c as usize].name.to_string()).collect();
    assert_eq!(names.len(), 2);
    assert!(names.contains(&"Steam".to_string()) && names.contains(&"Belgeler".to_string()));
    // Her ebeveyn = kendi dosyaları + çocukların toplamı
    for (i, n) in nodes.iter().enumerate() {
        let kids: u64 = n.children.iter().map(|&c| nodes[c as usize].total_size).sum();
        assert_eq!(n.total_size, n.own_size + kids, "düğüm {i}");
    }
}

#[test]
fn junctions_are_not_followed_and_cycles_terminate() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"veri\a.bin"), 1_000);
    write(&r.join(r"veri\alt\b.bin"), 2_000);
    // veri içinde kendi atasına işaret eden junction (döngü)
    junction(&r.join(r"veri\alt\geri"), &r.join("veri"));
    // kökte veri'ye işaret eden ikinci yol
    junction(&r.join("kisayol"), &r.join("veri"));
    // birbirini gösteren junction çifti
    fs::create_dir_all(r.join("x")).unwrap();
    fs::create_dir_all(r.join("y")).unwrap();
    junction(&r.join(r"x\y-ye"), &r.join("y"));
    junction(&r.join(r"y\x-e"), &r.join("x"));

    let t = run_scan(r, 4);
    let tb = table(&t);
    assert_eq!(tb[""].0, 3_000, "her gerçek dosya bir kez sayılmalı: {tb:?}");
    assert_eq!(tb[""].1, 2);
    assert!(tb["kisayol"].2 & flags::LINK != 0);
    assert_eq!(tb["kisayol"].0, 0);
    assert!(tb[r"veri\alt\geri"].2 & flags::LINK != 0);
    assert!(tb[r"x\y-ye"].2 & flags::LINK != 0);
    // bağlantıların içi taranmadı
    assert!(!tb.keys().any(|k| k.starts_with(r"kisayol\")));
}

#[test]
fn scanning_root_junction_resolves_target_once() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"hedef\f.bin"), 4_096);
    junction(&r.join("kok-link"), &r.join("hedef"));
    let t = run_scan(&r.join("kok-link"), 2);
    let tb = table(&t);
    assert_eq!(tb[""].0, 4_096);
    assert!(t.root_path.to_lowercase().ends_with("hedef"), "kök hedefine çözülmeli: {}", t.root_path);
}

#[test]
fn hardlinks_counted_once_and_deterministically() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"b_klasor\buyuk.bin"), 50_000);
    fs::create_dir_all(r.join("a_klasor")).unwrap();
    fs::create_dir_all(r.join("c_klasor")).unwrap();
    fs::hard_link(r.join(r"b_klasor\buyuk.bin"), r.join(r"a_klasor\ayni.bin")).unwrap();
    fs::hard_link(r.join(r"b_klasor\buyuk.bin"), r.join(r"c_klasor\ayni2.bin")).unwrap();
    write(&r.join(r"c_klasor\tek.bin"), 10);

    let mut first: Option<std::collections::BTreeMap<String, (u64, u64, u16)>> = None;
    for i in 0..20 {
        let t = run_scan(r, 1 + (i % 8));
        let tb = table(&t);
        assert_eq!(tb[""].0, 50_010, "kök toplamı hard link'i bir kez içermeli");
        // Alfabetik olarak en küçük yol (a_klasor) sahiptir
        assert_eq!(tb["a_klasor"].0, 50_000);
        assert_eq!(tb["b_klasor"].0, 0);
        assert_eq!(tb["c_klasor"].0, 10);
        assert!(tb["b_klasor"].2 & flags::HARDLINK != 0);
        let sizes: std::collections::BTreeMap<_, _> = tb.into_iter().map(|(k, v)| (k, (v.0, v.1, 0))).collect();
        match &first {
            None => first = Some(sizes),
            Some(f) => assert_eq!(f, &sizes, "sonuç iş parçacığı sayısından bağımsız olmalı"),
        }
    }
    // En büyük dosyalar listesinde hard link bir kez görünür
    let t = run_scan(r, 4);
    let top = t.top_files.lock();
    assert_eq!(top.iter().filter(|f| f.size == 50_000).count(), 1);
    // Tür istatistiğinde de bir kez sayılır (3 ad + 1 ayrı dosya = 2 dosya, 50.010 bayt)
    let ext = t.ext_stats.lock();
    let bin = ext.iter().find(|e| e.ext == "bin").expect(".bin türü");
    assert_eq!((bin.size, bin.count), (50_010, 2), "sabit bağ türlerde iki kez sayılmamalı");
}

#[test]
fn unicode_long_paths_and_odd_names() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"Türkçe ığüşöç\İstanbul 📁\dosya ş.txt"), 321);
    // 260 karakteri aşan yol
    let mut deep = r.to_path_buf();
    for i in 0..12 {
        deep.push(format!("uzun_klasor_adi_{i:02}_abcdefghijklmnopqrst"));
    }
    let long = PathBuf::from(format!(r"\\?\{}", deep.display()));
    fs::create_dir_all(&long).unwrap();
    fs::write(long.join("derin.bin"), vec![0u8; 999]).unwrap();
    assert!(deep.to_string_lossy().len() > 300);
    // Sonu noktayla biten ad (yalnızca \\?\ ile oluşturulabilir)
    let odd = PathBuf::from(format!(r"\\?\{}\garip.", r.display()));
    fs::write(&odd, b"12345").unwrap();

    let t = run_scan(r, 3);
    let tb = table(&t);
    assert_eq!(tb[""].0, 321 + 999 + 5);
    assert_eq!(tb[r"Türkçe ığüşöç\İstanbul 📁"].0, 321);
    fs::remove_file(&odd).unwrap();
}

#[test]
fn access_denied_marks_partial() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"acik\a.bin"), 100);
    write(&r.join(r"kapali\gizli.bin"), 100);
    let user = std::env::var("USERNAME").unwrap();
    let deny = std::process::Command::new("icacls")
        .args([r.join("kapali").to_string_lossy().to_string(), "/deny".to_string(), format!("{user}:(RD)")])
        .output()
        .unwrap();
    assert!(deny.status.success());
    let t = run_scan(r, 2);
    let tb = table(&t);
    // izni geri ver ki geçici klasör silinebilsin
    let _ = std::process::Command::new("icacls")
        .args([r.join("kapali").to_string_lossy().to_string(), "/remove:d".to_string(), user.clone()])
        .output();
    assert!(tb["kapali"].2 & flags::DENIED != 0);
    assert!(tb[""].2 & flags::PARTIAL_BELOW != 0);
    assert_eq!(tb["acik"].0, 100);
}

#[test]
fn pause_resume_cancel() {
    let d = tmp();
    let r = d.path();
    for i in 0..300 {
        write(&r.join(format!(r"k{}\f{}.bin", i % 30, i)), 10);
    }
    let root = scan::normalize_root(&r.to_string_lossy()).unwrap();
    // Duraklatılmış başlayıp devam ettirilen tarama tamamlanır
    let tree = Arc::new(ScanTree::new(&root, true));
    let ctrl = Arc::new(ScanControl::default());
    ctrl.pause();
    let (c2, t2, root2) = (ctrl.clone(), tree.clone(), root.clone());
    let h = std::thread::spawn(move || scan::scan(&root2, ScanOptions::default(), c2, Arc::new(scan::Progress::default()), t2));
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert!(!tree.finished.load(std::sync::atomic::Ordering::SeqCst), "duraklatılmışken bitmemeli");
    ctrl.resume();
    h.join().unwrap().unwrap();
    assert_eq!(tree.nodes.read()[0].total_size, 3_000);

    // İptal: tarama sonlanır ve iptal olarak işaretlenir
    let tree = Arc::new(ScanTree::new(&root, true));
    let ctrl = Arc::new(ScanControl::default());
    ctrl.pause();
    let (c2, t2) = (ctrl.clone(), tree.clone());
    let h = std::thread::spawn(move || scan::scan(&root, ScanOptions::default(), c2, Arc::new(scan::Progress::default()), t2));
    std::thread::sleep(std::time::Duration::from_millis(100));
    ctrl.cancel();
    h.join().unwrap().unwrap();
    assert!(tree.cancelled.load(std::sync::atomic::Ordering::SeqCst));
}

#[test]
fn depth_limit_marks_partial_without_crash() {
    let d = tmp();
    let r = d.path();
    let mut p = r.to_path_buf();
    for i in 0..30 {
        p.push(format!("d{i}"));
    }
    write(&p.join("son.bin"), 5);
    let root = scan::normalize_root(&r.to_string_lossy()).unwrap();
    let tree = Arc::new(ScanTree::new(&root, true));
    scan::scan(&root, ScanOptions { max_depth: 10, ..Default::default() }, Arc::new(ScanControl::default()), Arc::new(scan::Progress::default()), tree.clone()).unwrap();
    let nodes = tree.nodes.read();
    assert!(nodes.iter().any(|n| n.flags & flags::DEPTH != 0));
    assert!(nodes[0].flags & flags::PARTIAL_BELOW != 0);
}

// ------------------------------------------------------------------ silme hattı

fn flow(dir: &Path) -> DeleteFlow {
    DeleteFlow::new(ProtectedSet::system(), Some(dir.join("log.jsonl")))
}

fn item(p: &Path) -> DeleteRequestItem {
    serde_json::from_value(serde_json::json!({ "path": p.to_string_lossy() })).unwrap()
}

#[test]
fn delete_requires_both_confirmations() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"sil\a.bin"), 100);
    write(&r.join(r"sil\alt\b.bin"), 200);
    let f = flow(r);

    let s = f.prepare(vec![item(&r.join("sil"))], DeleteMode::Permanent).unwrap();
    assert_eq!(s.total_size, 300);
    assert_eq!(s.total_files, 2);
    assert_eq!(s.items.len(), 1);
    // 1. onay olmadan silinmez
    assert!(f.execute(&s.token, true).is_err());
    assert!(r.join("sil").exists());
    f.confirm_first(&s.token).unwrap();
    // "geri alınamaz" onayı olmadan silinmez
    assert!(f.execute(&s.token, false).is_err());
    assert!(r.join("sil").exists());
    let res = f.execute(&s.token, true).unwrap();
    assert!(!r.join("sil").exists());
    assert_eq!(res.deleted_files, 2);
    assert_eq!(res.deleted_bytes, 300);
    assert!(res.failures.is_empty());
    // Jeton tek kullanımlık
    assert!(f.execute(&s.token, true).is_err());
    // Günlüğe yazıldı
    let log = fs::read_to_string(r.join("log.jsonl")).unwrap();
    assert!(log.contains("\"ok\":true"));
}

#[test]
fn cancelling_at_either_step_deletes_nothing() {
    let d = tmp();
    let r = d.path();
    write(&r.join("kalsin.bin"), 10);
    let f = flow(r);
    let s = f.prepare(vec![item(&r.join("kalsin.bin"))], DeleteMode::Permanent).unwrap();
    f.cancel(&s.token);
    assert!(f.confirm_first(&s.token).is_err());
    assert!(r.join("kalsin.bin").exists());
    let s = f.prepare(vec![item(&r.join("kalsin.bin"))], DeleteMode::Permanent).unwrap();
    f.confirm_first(&s.token).unwrap();
    f.cancel(&s.token);
    assert!(f.execute(&s.token, true).is_err());
    assert!(r.join("kalsin.bin").exists());
}

#[test]
fn deleting_folder_with_junction_keeps_target() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"degerli\tez.docx"), 1234);
    write(&r.join(r"cop\x.tmp"), 10);
    junction(&r.join(r"cop\degerli-link"), &r.join("degerli"));
    let f = flow(r);
    let s = f.prepare(vec![item(&r.join("cop"))], DeleteMode::Permanent).unwrap();
    assert!(s.items[0].warnings.iter().any(|w| w.contains("bağlantı")));
    assert_eq!(s.total_size, 10, "bağlantı hedefi boyuta katılmamalı");
    f.confirm_first(&s.token).unwrap();
    let res = f.execute(&s.token, true).unwrap();
    assert!(res.failures.is_empty(), "{:?}", res.failures);
    assert!(!r.join("cop").exists());
    assert!(r.join(r"degerli\tez.docx").exists(), "junction hedefi silinmemeli");
}

#[test]
fn protected_paths_are_refused() {
    let d = tmp();
    let f = flow(d.path());
    let win = std::env::var("WINDIR").unwrap();
    let up = std::env::var("USERPROFILE").unwrap();
    let s = f.prepare(
        vec![item(Path::new(&format!(r"{win}\System32"))), item(Path::new(&up)), item(Path::new(r"C:\"))],
        DeleteMode::Permanent,
    );
    match s {
        Ok(s) => {
            assert!(s.items.is_empty());
            assert_eq!(s.refused.len(), 3);
            f.confirm_first(&s.token).expect_err("boş plan onaylanamaz");
        }
        Err(_) => {}
    }
}

#[test]
fn readonly_file_is_deleted_and_tree_updates() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"k\ro.bin"), 64);
    write(&r.join(r"k\normal.bin"), 36);
    let mut perm = fs::metadata(r.join(r"k\ro.bin")).unwrap().permissions();
    perm.set_readonly(true);
    fs::set_permissions(r.join(r"k\ro.bin"), perm).unwrap();

    let t = run_scan(r, 2);
    let f = flow(r);
    let s = f.prepare(vec![item(&r.join(r"k\ro.bin"))], DeleteMode::Permanent).unwrap();
    f.confirm_first(&s.token).unwrap();
    let res = f.execute(&s.token, true).unwrap();
    assert!(res.failures.is_empty(), "{:?}", res.failures);
    assert!(!r.join(r"k\ro.bin").exists());
    // ağaç güncellemesi
    let k = { let n = t.nodes.read(); n[0].children[0] };
    t.remove_file(k, 64);
    assert_eq!(t.nodes.read()[0].total_size, 36);
    t.remove_node(k);
    assert_eq!(t.nodes.read()[0].total_size, 0);
}

#[test]
fn locked_file_reports_failure_without_crash() {
    let d = tmp();
    let r = d.path();
    let p = r.join("kilitli.bin");
    write(&p, 10);
    // Paylaşım izni vermeden açık tut
    use std::os::windows::fs::OpenOptionsExt;
    let _hold = fs::OpenOptions::new().read(true).share_mode(0).open(&p).unwrap();
    let f = flow(r);
    let s = f.prepare(vec![item(&p)], DeleteMode::Permanent).unwrap();
    f.confirm_first(&s.token).unwrap();
    let res = f.execute(&s.token, true).unwrap();
    assert_eq!(res.failures.len(), 1);
    assert!(res.failures[0].reason.contains("kullanımda"), "{:?}", res.failures);
    assert!(p.exists());
}

#[test]
fn prepare_warns_for_known_folder_first() {
    let d = tmp();
    let r = d.path();
    write(&r.join(r"proje\node_modules\paket\index.js"), 10);
    write(&r.join(r"proje\kod.js"), 10);
    let f = flow(r);
    let s = f
        .prepare(vec![item(&r.join(r"proje\node_modules")), item(&r.join(r"proje\kod.js"))], DeleteMode::Permanent)
        .unwrap();
    let nm = s.items.iter().find(|i| i.path.ends_with("node_modules")).unwrap();
    assert!(nm.warnings[0].starts_with("Dikkat: Proje paketleri (node_modules)."), "{:?}", nm.warnings);
    // Hiçbir şey silinmedi
    f.cancel(&s.token);
    assert!(r.join(r"proje\node_modules\paket\index.js").exists());
}
