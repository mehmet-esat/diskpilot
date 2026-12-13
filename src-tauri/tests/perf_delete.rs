//! Hız testi: akıllı temizlikteki gibi binlerce küçük dosyanın özetlenmesi ve kalıcı silinmesi.
//! Yalnızca %TEMP%\DiskPilot-test-perf altında üretilen yapay dosyalarda çalışır.
//! Çalıştırma: `cargo test --release --test perf_delete -- --ignored --nocapture`

use diskpilot_lib::fsops::{DeleteFlow, DeleteMode, DeleteRequestItem};
use diskpilot_lib::safety::ProtectedSet;
use std::fs;
use std::time::Instant;

#[test]
#[ignore]
fn many_small_files_prepare_and_delete() {
    let root = std::env::temp_dir().join("DiskPilot-test-perf");
    let log = std::env::temp_dir().join("DiskPilot-test-perf-log.jsonl");
    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_file(&log);

    let n_dirs = 100;
    let per_dir = 200;
    let mut items = Vec::new();
    for d in 0..n_dirs {
        let dir = root.join(format!("klasor{d}"));
        fs::create_dir_all(&dir).unwrap();
        for i in 0..per_dir {
            let p = dir.join(format!("onbellek_{i}.tmp"));
            fs::write(&p, [7u8; 512]).unwrap();
            items.push(DeleteRequestItem {
                path: p.to_string_lossy().into_owned(),
                category: Some("temp".into()),
                node: None,
                parent_node: None,
                partial: false,
            });
        }
    }
    let n = items.len() as u64;
    let flow = DeleteFlow::new(ProtectedSet::system(), Some(log.clone()));

    let t = Instant::now();
    let summary = flow.prepare(items, DeleteMode::Permanent).unwrap();
    let prepare_ms = t.elapsed().as_millis();
    assert_eq!(summary.total_files, n);
    assert_eq!(summary.total_size, n * 512);

    flow.confirm_first(&summary.token).unwrap();
    let t = Instant::now();
    let res = flow.execute(&summary.token, true).unwrap();
    let execute_ms = t.elapsed().as_millis();

    println!("{n} dosya: özet {prepare_ms} ms, silme {execute_ms} ms");
    assert_eq!(res.deleted_files, n);
    assert!(res.failures.is_empty());
    let left: usize = (0..n_dirs)
        .map(|d| {
            fs::read_dir(root.join(format!("klasor{d}")))
                .unwrap()
                .count()
        })
        .sum();
    assert_eq!(left, 0, "tüm dosyalar silinmeli");
    let log_lines = fs::read_to_string(&log).unwrap().lines().count() as u64;
    assert_eq!(log_lines, n, "her dosya günlüğe yazılmalı");

    fs::remove_dir_all(&root).unwrap();
    fs::remove_file(&log).unwrap();
}

/// Gezginden tek bir büyük klasörün (iç içe, on binlerce dosya) silinmesi.
#[test]
#[ignore]
fn one_big_folder_prepare_and_delete() {
    let root = std::env::temp_dir().join("DiskPilot-test-perf-klasor");
    let log = std::env::temp_dir().join("DiskPilot-test-perf-klasor-log.jsonl");
    let _ = fs::remove_dir_all(&root);
    let _ = fs::remove_file(&log);

    // 20 × 10 alt klasör × 150 dosya = 30.000 dosya
    let mut n = 0u64;
    for a in 0..20 {
        for b in 0..10 {
            let dir = root.join(format!("paket{a}")).join(format!("surum{b}"));
            fs::create_dir_all(&dir).unwrap();
            for i in 0..150 {
                fs::write(dir.join(format!("dosya_{i}.dat")), [3u8; 256]).unwrap();
                n += 1;
            }
        }
    }
    let flow = DeleteFlow::new(ProtectedSet::system(), Some(log.clone()));
    let item = DeleteRequestItem {
        path: root.to_string_lossy().into_owned(),
        category: None,
        node: None,
        parent_node: None,
        partial: false,
    };

    let t = Instant::now();
    let summary = flow.prepare(vec![item], DeleteMode::Permanent).unwrap();
    let prepare_ms = t.elapsed().as_millis();
    assert_eq!(summary.total_files, n);
    assert_eq!(summary.total_dirs, 20 * 10 + 20 + 1);

    flow.confirm_first(&summary.token).unwrap();
    let t = Instant::now();
    let res = flow.execute(&summary.token, true).unwrap();
    let execute_ms = t.elapsed().as_millis();

    println!("{n} dosyalı klasör: özet {prepare_ms} ms, silme {execute_ms} ms");
    assert!(res.failures.is_empty(), "{:?}", res.failures.first());
    assert_eq!(res.deleted_files, n);
    assert_eq!(res.deleted_dirs, 20 * 10 + 20 + 1);
    assert_eq!(res.deleted_bytes, n * 256);
    assert!(!root.exists(), "klasör tamamen silinmeli");
    fs::remove_file(&log).unwrap();
}
