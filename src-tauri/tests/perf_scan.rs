//! Performans ölçümü (plan §9): release sürümüyle gerçek bir sürücünün SALT OKUNUR taranması.
//! Hiçbir şey yazılmaz ya da silinmez. Kök: `DP_PERF_ROOT` (varsayılan `C:\`).
//! Çalıştırma: `cargo test --release --test perf_scan -- --ignored --nocapture`

use std::sync::Arc;
use std::time::Instant;

use diskpilot_lib::scan::{self, ScanControl, ScanOptions, ScanTree};

fn peak_working_set_mb() -> Option<f64> {
    let pid = std::process::id();
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", &format!("(Get-Process -Id {pid}).PeakWorkingSet64")])
        .output()
        .ok()?;
    let s = String::from_utf8_lossy(&out.stdout);
    s.trim().parse::<f64>().ok().map(|b| b / 1_048_576.0)
}

#[test]
#[ignore]
fn scan_real_drive_read_only() {
    let root = std::env::var("DP_PERF_ROOT").unwrap_or_else(|_| r"C:\".into());
    let root = scan::normalize_root(&root).unwrap();
    let tree = Arc::new(ScanTree::new(&root, true));
    let ctrl = Arc::new(ScanControl::default());
    let prog = Arc::new(scan::Progress::default());

    let t = Instant::now();
    scan::scan(&root, ScanOptions::default(), ctrl, prog.clone(), tree.clone()).unwrap();
    let secs = t.elapsed().as_secs_f64();

    let files = prog.files.load(std::sync::atomic::Ordering::Relaxed);
    let dirs = prog.dirs.load(std::sync::atomic::Ordering::Relaxed);
    let bytes = prog.bytes.load(std::sync::atomic::Ordering::Relaxed);
    let peak = peak_working_set_mb().unwrap_or(f64::NAN);
    let rate = files as f64 / secs;
    println!(
        "kök {root}: {files} dosya, {dirs} klasör, {:.1} GB · {secs:.1} sn · {rate:.0} dosya/sn · 500 bin dosya ≈ {:.1} sn · en yüksek bellek {peak:.0} MB",
        bytes as f64 / 1e9,
        500_000.0 / rate
    );
    assert!(files > 0);
}
