pub mod cleanup;
pub mod duplicates;
pub mod known;
pub mod fsops;
pub mod leftovers;
pub mod platform;
pub mod safety;
pub mod scan;

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Instant;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use fsops::{DeleteFlow, DeleteMode, DeleteRequestItem, DeleteSummary};
use scan::{Node, ScanControl, ScanTree, flags};

pub const RECYCLE_BIN_PATH: &str = "::RecycleBin::";

struct ScanSession {
    id: u64,
    tree: Arc<ScanTree>,
    ctrl: Arc<ScanControl>,
}

pub struct AppState {
    scan: Mutex<Option<ScanSession>>,
    next_scan: AtomicU64,
    delete: DeleteFlow,
    log_path: PathBuf,
    cleanup: Mutex<Vec<cleanup::CategoryResult>>,
    cleanup_cancel: Arc<AtomicBool>,
    leftovers: Mutex<Vec<leftovers::Leftover>>,
    dups: Mutex<Vec<duplicates::DupGroup>>,
    dup_cancel: Mutex<Arc<AtomicBool>>,
    dup_running: AtomicBool,
}

// ------------------------------------------------------------------ DTO'lar

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Row {
    kind: &'static str,
    id: u32,
    name: String,
    path: String,
    size: u64,
    files: u64,
    dirs: u64,
    mtime: i64,
    pct_parent: f64,
    pct_total: f64,
    flags: u16,
    has_children: bool,
    cloud_size: u64,
    hardlink_elsewhere: u64,
    link: bool,
    cloud: bool,
    known: Option<known::KnownRef>,
}

fn pct(a: u64, b: u64) -> f64 {
    if b == 0 { 0.0 } else { a as f64 * 100.0 / b as f64 }
}

fn dir_row(nodes: &[Node], idx: u32, parent_total: u64, root_total: u64, known: Option<known::KnownRef>) -> Row {
    let n = &nodes[idx as usize];
    Row {
        kind: "dir",
        id: idx,
        name: n.name.to_string(),
        known,
        path: platform::display_path(&scan::node_path(nodes, idx)),
        size: n.total_size,
        files: n.total_files,
        dirs: n.total_dirs,
        mtime: n.mtime,
        pct_parent: pct(n.total_size, parent_total),
        pct_total: pct(n.total_size, root_total),
        flags: n.flags,
        has_children: !n.children.is_empty() || n.own_files > 0,
        cloud_size: n.cloud_size,
        hardlink_elsewhere: n.hardlink_elsewhere,
        link: n.flags & flags::LINK != 0,
        cloud: n.flags & flags::CLOUD != 0,
    }
}

fn session_tree(state: &AppState) -> Result<Arc<ScanTree>, String> {
    state.scan.lock().as_ref().map(|s| s.tree.clone()).ok_or_else(|| "Henüz tarama yapılmadı.".to_string())
}

// ------------------------------------------------------------------ genel

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemInfo {
    is_admin: bool,
    recycle_bin_size: u64,
    recycle_bin_items: u64,
    version: String,
    user_profile: String,
    /// Mica pencere efekti yalnızca Windows 11 (derleme 22000+) üzerinde vardır.
    mica: bool,
    rules_version: u32,
    log_path: String,
}

fn windows_build() -> u32 {
    use winreg::RegKey;
    use winreg::enums::HKEY_LOCAL_MACHINE;
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .and_then(|k| k.get_value::<String, _>("CurrentBuildNumber"))
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(0)
}

#[tauri::command]
fn system_info(app: AppHandle, state: State<'_, AppState>) -> SystemInfo {
    let (size, items) = platform::recycle_bin_info().unwrap_or((0, 0));
    SystemInfo {
        is_admin: platform::is_elevated(),
        recycle_bin_size: size,
        recycle_bin_items: items,
        version: app.package_info().version.to_string(),
        user_profile: std::env::var("USERPROFILE").unwrap_or_default(),
        mica: windows_build() >= 22000,
        rules_version: cleanup::load_rules().rules_version,
        log_path: state.log_path.to_string_lossy().to_string(),
    }
}

#[tauri::command]
fn list_drives() -> Vec<platform::DriveInfo> {
    platform::list_drives()
}

#[tauri::command]
fn restart_as_admin(app: AppHandle) -> Result<(), String> {
    // Geliştirme sürümü Vite sunucusuna bağlıdır; bu pencere kapanınca `tauri dev` sunucuyu da
    // kapatır ve yönetici penceresi boş kalır. Bu yüzden yalnızca kurulu sürümde yapılır.
    if cfg!(debug_assertions) {
        return Err("Geliştirme sürümünde yönetici olarak yeniden başlatma yapılamaz. Kurulu DiskPilot'ta bu düğme çalışır.".into());
    }
    if platform::relaunch_as_admin() {
        app.exit(0);
        Ok(())
    } else {
        Err("Yönetici olarak başlatılamadı (UAC onayı verilmedi).".into())
    }
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    if platform::shell_open(&path) { Ok(()) } else { Err("Öğe açılamadı.".into()) }
}

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    if platform::reveal_in_explorer(&path) { Ok(()) } else { Err("Gezgin açılamadı.".into()) }
}

// ------------------------------------------------------------------ tarama

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanProgressEvent {
    scan_id: u64,
    files: u64,
    dirs: u64,
    bytes: u64,
    current: String,
    elapsed_ms: u64,
    state: &'static str,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanDoneEvent {
    scan_id: u64,
    cancelled: bool,
    elapsed_ms: u64,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanStarted {
    scan_id: u64,
    root: String,
}

#[tauri::command]
fn start_scan(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<ScanStarted, String> {
    let root = scan::normalize_root(&path).map_err(|e| e.to_string())?;
    if let Some(old) = state.scan.lock().take() {
        old.ctrl.cancel();
    }
    let id = state.next_scan.fetch_add(1, Ordering::SeqCst) + 1;
    let tree = Arc::new(ScanTree::new(&root, true));
    let ctrl = Arc::new(ScanControl::default());
    let progress = Arc::new(scan::Progress::default());
    *state.scan.lock() = Some(ScanSession { id, tree: tree.clone(), ctrl: ctrl.clone() });

    let started = Instant::now();
    let done = Arc::new(AtomicBool::new(false));
    // İlerleme olayları: saniyede en fazla ~8
    {
        let app = app.clone();
        let progress = progress.clone();
        let ctrl = ctrl.clone();
        let done = done.clone();
        std::thread::spawn(move || {
            while !done.load(Ordering::SeqCst) {
                let st = match ctrl.state() {
                    scan::PAUSED => "paused",
                    scan::CANCELLED => "cancelling",
                    _ => "running",
                };
                let _ = app.emit(
                    "scan-progress",
                    ScanProgressEvent {
                        scan_id: id,
                        files: progress.files.load(Ordering::Relaxed),
                        dirs: progress.dirs.load(Ordering::Relaxed),
                        bytes: progress.bytes.load(Ordering::Relaxed),
                        current: platform::display_path(&progress.current.lock()),
                        elapsed_ms: started.elapsed().as_millis() as u64,
                        state: st,
                    },
                );
                std::thread::sleep(std::time::Duration::from_millis(125));
            }
        });
    }
    {
        let root = root.clone();
        std::thread::spawn(move || {
            let r = scan::scan(&root, scan::ScanOptions::default(), ctrl.clone(), progress, tree.clone());
            done.store(true, Ordering::SeqCst);
            let _ = app.emit(
                "scan-done",
                ScanDoneEvent {
                    scan_id: id,
                    cancelled: ctrl.state() == scan::CANCELLED,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    error: r.err().map(|e| e.to_string()),
                },
            );
        });
    }
    Ok(ScanStarted { scan_id: id, root: platform::display_path(&root) })
}

#[tauri::command]
fn pause_scan(state: State<'_, AppState>) {
    if let Some(s) = state.scan.lock().as_ref() {
        s.ctrl.pause();
    }
}

#[tauri::command]
fn resume_scan(state: State<'_, AppState>) {
    if let Some(s) = state.scan.lock().as_ref() {
        s.ctrl.resume();
    }
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    if let Some(s) = state.scan.lock().as_ref() {
        s.ctrl.cancel();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanSummary {
    scan_id: u64,
    root: String,
    finished: bool,
    cancelled: bool,
    elapsed_ms: u64,
    total_size: u64,
    total_files: u64,
    total_dirs: u64,
    flags: u16,
    hardlink_detection: bool,
}

#[tauri::command]
fn scan_summary(state: State<'_, AppState>) -> Option<ScanSummary> {
    let g = state.scan.lock();
    let s = g.as_ref()?;
    let nodes = s.tree.nodes.read();
    let root = &nodes[0];
    Some(ScanSummary {
        scan_id: s.id,
        root: platform::display_path(&s.tree.root_path),
        finished: s.tree.finished.load(Ordering::SeqCst),
        cancelled: s.tree.cancelled.load(Ordering::SeqCst),
        elapsed_ms: s.tree.elapsed_ms.load(Ordering::SeqCst),
        total_size: root.total_size,
        total_files: root.total_files,
        total_dirs: root.total_dirs,
        flags: root.flags,
        hardlink_detection: s.tree.hardlink_detection,
    })
}

#[tauri::command]
fn get_node(state: State<'_, AppState>, id: u32) -> Result<serde_json::Value, String> {
    let tree = session_tree(&state)?;
    let nodes = tree.nodes.read();
    if id as usize >= nodes.len() || nodes[id as usize].flags & flags::DELETED != 0 {
        return Err("Öğe bulunamadı.".into());
    }
    let root_total = nodes[0].total_size;
    let parent_total = match nodes[id as usize].parent {
        scan::NONE => root_total,
        p => nodes[p as usize].total_size,
    };
    let mut crumbs = Vec::new();
    let mut i = id;
    while i != scan::NONE {
        crumbs.push(serde_json::json!({ "id": i, "name": if i == 0 { platform::display_path(&nodes[0].name) } else { nodes[i as usize].name.to_string() } }));
        i = nodes[i as usize].parent;
    }
    crumbs.reverse();
    let n = &nodes[id as usize];
    Ok(serde_json::json!({
        "row": dir_row(&nodes, id, parent_total, root_total, known::Classifier::global().classify(&platform::display_path(&scan::node_path(&nodes, id)))),
        "crumbs": crumbs,
        "ownSize": n.own_size,
        "ownFiles": n.own_files,
    }))
}

#[tauri::command]
fn get_children(
    state: State<'_, AppState>,
    id: u32,
    sort: String,
    desc: bool,
    include_files: bool,
) -> Result<Vec<Row>, String> {
    let tree = session_tree(&state)?;
    let classifier = known::Classifier::global();
    let mut scope = {
        let nodes = tree.nodes.read();
        if id as usize >= nodes.len() {
            return Err("Öğe bulunamadı.".into());
        }
        classifier.scope(&platform::display_path(&scan::node_path(&nodes, id)))
    };
    let mut rows: Vec<Row> = {
        let nodes = tree.nodes.read();
        let parent = &nodes[id as usize];
        let root_total = nodes[0].total_size;
        parent
            .children
            .iter()
            .filter(|&&c| nodes[c as usize].flags & flags::DELETED == 0)
            .map(|&c| {
                let known = classifier.child(&mut scope, &nodes[c as usize].name).0;
                dir_row(&nodes, c, parent.total_size, root_total, known)
            })
            .collect()
    };
    if include_files {
        let (parent_total, root_total, parent_path) = {
            let nodes = tree.nodes.read();
            (nodes[id as usize].total_size, nodes[0].total_size, platform::display_path(&scan::node_path(&nodes, id)))
        };
        for f in scan::list_files(&tree, id) {
            rows.push(Row {
                kind: "file",
                id,
                known: classifier.child(&mut scope, &f.name).0,
                path: platform::join(&parent_path, &f.name),
                name: f.name,
                size: f.size,
                files: 1,
                dirs: 0,
                mtime: f.mtime,
                pct_parent: pct(f.size, parent_total),
                pct_total: pct(f.size, root_total),
                flags: if f.hardlink_elsewhere { flags::HARDLINK } else { 0 },
                has_children: false,
                cloud_size: 0,
                hardlink_elsewhere: 0,
                link: f.link,
                cloud: f.cloud,
            });
        }
    }
    let key = sort.as_str();
    rows.sort_by(|a, b| {
        let o = match key {
            "name" => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
            "files" => a.files.cmp(&b.files),
            "mtime" => a.mtime.cmp(&b.mtime),
            _ => a.size.cmp(&b.size),
        };
        if desc { o.reverse() } else { o }
    });
    Ok(rows)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VizNode {
    id: u32,
    name: String,
    /// "files" ve "other" düğümlerinde üst klasörün yolu
    path: String,
    size: u64,
    kind: &'static str,
    flags: u16,
    known: Option<known::KnownRef>,
    children: Vec<VizNode>,
}

/// `known` bu düğümün sınıfı, `scope` içindekilerinin kapsamı (artımlı sınıflandırma; her düğüm için yolu baştan gezmez).
fn viz(
    nodes: &[Node],
    idx: u32,
    path: &str,
    known: Option<known::KnownRef>,
    scope: &mut known::Scope,
    depth: u32,
    max_children: usize,
) -> VizNode {
    let classifier = known::Classifier::global();
    let n = &nodes[idx as usize];
    let mut children = Vec::new();
    if depth > 0 {
        let mut kids: Vec<u32> = n
            .children
            .iter()
            .copied()
            .filter(|&c| nodes[c as usize].flags & flags::DELETED == 0 && nodes[c as usize].total_size > 0)
            .collect();
        kids.sort_by(|a, b| nodes[*b as usize].total_size.cmp(&nodes[*a as usize].total_size));
        let rest: u64 = kids.iter().skip(max_children).map(|&c| nodes[c as usize].total_size).sum();
        for &c in kids.iter().take(max_children) {
            let name = &nodes[c as usize].name;
            let child_path = platform::join(path, name);
            let (child_known, child_inside) = classifier.child(scope, name);
            let mut child_scope = classifier.child_scope(scope, name, child_inside);
            children.push(viz(nodes, c, &child_path, child_known, &mut child_scope, depth - 1, max_children));
        }
        let inside = scope.inside();
        let aggregate = |name: &str, size: u64, kind: &'static str| VizNode {
            id: idx,
            name: name.into(),
            path: path.to_string(),
            size,
            kind,
            flags: 0,
            known: inside.clone(),
            children: vec![],
        };
        if rest > 0 {
            children.push(aggregate("Diğer klasörler", rest, "other"));
        }
        if n.own_size > 0 {
            children.push(aggregate("Bu klasördeki dosyalar", n.own_size, "files"));
        }
    }
    VizNode {
        id: idx,
        name: if idx == 0 { platform::display_path(&n.name) } else { n.name.to_string() },
        path: path.to_string(),
        size: n.total_size,
        kind: "dir",
        flags: n.flags,
        known,
        children,
    }
}

#[tauri::command]
fn get_viz(state: State<'_, AppState>, id: u32, depth: u32) -> Result<VizNode, String> {
    let tree = session_tree(&state)?;
    let nodes = tree.nodes.read();
    if id as usize >= nodes.len() {
        return Err("Öğe bulunamadı.".into());
    }
    let path = platform::display_path(&scan::node_path(&nodes, id));
    let classifier = known::Classifier::global();
    let mut scope = classifier.scope(&path);
    Ok(viz(&nodes, id, &path, classifier.classify(&path), &mut scope, depth.clamp(1, 4), 48))
}

#[tauri::command]
fn known_catalog() -> Vec<known::Entry> {
    known::Classifier::global().catalog()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LargeFile {
    path: String,
    name: String,
    size: u64,
    mtime: i64,
    node: u32,
}

#[tauri::command]
fn largest_files(state: State<'_, AppState>, limit: usize) -> Result<Vec<LargeFile>, String> {
    let tree = session_tree(&state)?;
    let top = tree.top_files.lock().clone();
    let nodes = tree.nodes.read();
    Ok(top
        .into_iter()
        .filter(|f| nodes[f.node as usize].flags & flags::DELETED == 0)
        .take(limit)
        .map(|f| LargeFile {
            path: platform::display_path(&platform::join(&scan::node_path(&nodes, f.node), &f.name)),
            name: f.name,
            size: f.size,
            mtime: f.mtime,
            node: f.node,
        })
        .collect())
}

#[tauri::command]
fn ext_stats(state: State<'_, AppState>) -> Result<Vec<scan::ExtStat>, String> {
    Ok(session_tree(&state)?.ext_stats.lock().clone())
}

// ------------------------------------------------------------------ silme

#[tauri::command]
async fn prepare_delete(state: State<'_, AppState>, items: Vec<DeleteRequestItem>, mode: DeleteMode) -> Result<DeleteSummary, String> {
    let (special, normal): (Vec<_>, Vec<_>) = items.into_iter().partition(|i| i.path == RECYCLE_BIN_PATH);
    let mut summary = if normal.is_empty() && !special.is_empty() {
        // Yalnızca Geri Dönüşüm Kutusu
        state.delete.prepare_special(mode).map_err(|e| e.to_string())?
    } else {
        state.delete.prepare(normal, mode).map_err(|e| e.to_string())?
    };
    if !special.is_empty() && summary.items.iter().all(|i| i.path != RECYCLE_BIN_PATH) {
        state.delete.attach_recycle_bin(&mut summary).map_err(|e| e.to_string())?;
    }
    Ok(summary)
}

#[tauri::command]
fn confirm_delete_first(state: State<'_, AppState>, token: String) -> Result<(), String> {
    state.delete.confirm_first(&token).map_err(|e| e.to_string())
}

#[tauri::command]
fn cancel_delete(state: State<'_, AppState>, token: String) {
    state.delete.cancel(&token);
}

#[tauri::command]
async fn execute_delete(state: State<'_, AppState>, token: String, acknowledged: bool) -> Result<fsops::DeleteResult, String> {
    let res = state.delete.execute(&token, acknowledged).map_err(|e| e.to_string())?;
    // Ağacı yeniden taramadan güncelle
    if let Some(s) = state.scan.lock().as_ref() {
        for item in &res.completed {
            if let Some(n) = item.node {
                s.tree.remove_node(n);
            } else if let Some(p) = item.parent_node {
                s.tree.remove_file(p, item.size);
            }
        }
    }
    // Temizlik sonuçlarından silinenleri çıkar
    {
        let done: std::collections::HashSet<String> = res.completed.iter().map(|i| i.path.to_lowercase()).collect();
        let mut cats = state.cleanup.lock();
        for c in cats.iter_mut() {
            c.files.retain(|f| !done.contains(&platform::display_path(&f.path).to_lowercase()));
            c.size = c.files.iter().map(|f| f.size).sum();
            c.count = c.files.len() as u64;
        }
        state.leftovers.lock().retain(|l| !done.contains(&l.path.to_lowercase()));
    }
    Ok(res)
}

#[tauri::command]
fn read_history(state: State<'_, AppState>, limit: usize) -> Vec<serde_json::Value> {
    fsops::read_log(&state.log_path, limit)
}

// ------------------------------------------------------------------ temizlik

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CleanupScanResult {
    categories: Vec<cleanup::CategoryResult>,
    recycle_bin_size: u64,
    recycle_bin_items: u64,
    leftovers: Vec<leftovers::Leftover>,
    is_admin: bool,
    rules_version: u32,
}

#[tauri::command]
async fn cleanup_scan(state: State<'_, AppState>) -> Result<CleanupScanResult, String> {
    state.cleanup_cancel.store(false, Ordering::SeqCst);
    let is_admin = platform::is_elevated();
    let env = cleanup::Env::system(is_admin);
    let cancel = state.cleanup_cancel.clone();
    let cats = tauri::async_runtime::spawn_blocking(move || cleanup::run_all(&env, &cleanup::ScanFlags { cancel: &cancel }))
        .await
        .map_err(|e| e.to_string())?;
    let cancel = state.cleanup_cancel.clone();
    let lo = tauri::async_runtime::spawn_blocking(move || {
        let inv = leftovers::system_inventory();
        leftovers::scan(&inv, &cancel)
    })
    .await
    .map_err(|e| e.to_string())?;
    let (rb_size, rb_items) = platform::recycle_bin_info().unwrap_or((0, 0));
    *state.cleanup.lock() = cats.clone();
    *state.leftovers.lock() = lo.clone();
    Ok(CleanupScanResult {
        categories: cats,
        recycle_bin_size: rb_size,
        recycle_bin_items: rb_items,
        leftovers: lo,
        is_admin,
        rules_version: cleanup::load_rules().rules_version,
    })
}

#[tauri::command]
fn cleanup_cancel(state: State<'_, AppState>) {
    state.cleanup_cancel.store(true, Ordering::SeqCst);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FilePage {
    total: usize,
    items: Vec<cleanup::CleanupFile>,
}

#[tauri::command]
fn cleanup_files(state: State<'_, AppState>, category: String, rule: Option<String>, offset: usize, limit: usize) -> FilePage {
    let cats = state.cleanup.lock();
    let Some(c) = cats.iter().find(|c| c.id == category) else { return FilePage { total: 0, items: vec![] } };
    let mut v: Vec<&cleanup::CleanupFile> = c.files.iter().filter(|f| rule.as_ref().map(|r| &f.rule == r).unwrap_or(true)).collect();
    v.sort_by(|a, b| b.size.cmp(&a.size));
    FilePage {
        total: v.len(),
        items: v.into_iter().skip(offset).take(limit).map(|f| cleanup::CleanupFile { path: platform::display_path(&f.path), ..f.clone() }).collect(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CleanupSelection {
    categories: Vec<String>,
    excluded_rules: Vec<String>,
    excluded_paths: Vec<String>,
    recycle_bin: bool,
    leftovers: Vec<String>,
}

#[tauri::command]
async fn cleanup_prepare(state: State<'_, AppState>, selection: CleanupSelection, mode: DeleteMode) -> Result<DeleteSummary, String> {
    let excluded: std::collections::HashSet<String> = selection.excluded_paths.iter().map(|p| p.to_lowercase()).collect();
    let mut items: Vec<DeleteRequestItem> = Vec::new();
    {
        let cats = state.cleanup.lock();
        for c in cats.iter().filter(|c| selection.categories.contains(&c.id)) {
            let blocked: Vec<&str> = c.rules.iter().filter(|r| r.blocked.is_some()).map(|r| r.id.as_str()).collect();
            for f in &c.files {
                let disp = platform::display_path(&f.path);
                if selection.excluded_rules.contains(&f.rule) || blocked.contains(&f.rule.as_str()) || excluded.contains(&disp.to_lowercase()) {
                    continue;
                }
                items.push(DeleteRequestItem { path: disp, category: Some(c.id.clone()), node: None, parent_node: None, partial: false });
            }
        }
    }
    {
        let lo = state.leftovers.lock();
        for p in &selection.leftovers {
            if lo.iter().any(|l| &l.path == p) {
                items.push(DeleteRequestItem { path: p.clone(), category: Some("leftovers".into()), node: None, parent_node: None, partial: false });
            }
        }
    }
    if selection.recycle_bin {
        items.push(DeleteRequestItem { path: RECYCLE_BIN_PATH.into(), category: Some("recyclebin".into()), node: None, parent_node: None, partial: false });
    }
    if items.is_empty() {
        return Err("Seçili kategoride silinecek dosya yok.".into());
    }
    prepare_delete(state, items, mode).await
}

// ------------------------------------------------------------------ yinelenenler

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DupProgressEvent {
    phase: u64,
    files_seen: u64,
    bytes_hashed: u64,
    bytes_to_hash: u64,
}

#[tauri::command]
fn default_dup_roots() -> Vec<String> {
    let Ok(up) = std::env::var("USERPROFILE") else { return vec![] };
    ["Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music"]
        .iter()
        .map(|s| platform::join(&up, s))
        .filter(|p| std::path::Path::new(p).is_dir())
        .collect()
}

#[tauri::command]
fn dup_start(app: AppHandle, state: State<'_, AppState>, roots: Vec<String>, min_size: u64, skip_system: bool) -> Result<(), String> {
    if roots.is_empty() {
        return Err("En az bir klasör seçin.".into());
    }
    if state.dup_running.swap(true, Ordering::SeqCst) {
        return Err("Zaten bir yinelenen dosya taraması sürüyor.".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *state.dup_cancel.lock() = cancel.clone();
    let prog = Arc::new(duplicates::DupProgress::default());
    let done = Arc::new(AtomicBool::new(false));
    {
        let app = app.clone();
        let prog = prog.clone();
        let done = done.clone();
        std::thread::spawn(move || {
            while !done.load(Ordering::SeqCst) {
                let _ = app.emit(
                    "dup-progress",
                    DupProgressEvent {
                        phase: prog.phase.load(Ordering::Relaxed),
                        files_seen: prog.files_seen.load(Ordering::Relaxed),
                        bytes_hashed: prog.bytes_hashed.load(Ordering::Relaxed),
                        bytes_to_hash: prog.bytes_to_hash.load(Ordering::Relaxed),
                    },
                );
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
        });
    }
    std::thread::spawn(move || {
        let opts = duplicates::DupOptions { roots: roots.iter().map(|r| platform::display_path(r)).collect(), min_size, skip_system };
        let groups = duplicates::find(&opts, &prog, &cancel);
        done.store(true, Ordering::SeqCst);
        let state = app.state::<AppState>();
        let cancelled = cancel.load(Ordering::SeqCst);
        let groups: Vec<duplicates::DupGroup> = groups
            .into_iter()
            .map(|mut g| {
                for f in g.files.iter_mut() {
                    f.path = platform::display_path(&f.path);
                }
                g
            })
            .collect();
        *state.dups.lock() = if cancelled { Vec::new() } else { groups };
        state.dup_running.store(false, Ordering::SeqCst);
        let _ = app.emit("dup-done", serde_json::json!({ "cancelled": cancelled }));
    });
    Ok(())
}

#[tauri::command]
fn dup_cancel(state: State<'_, AppState>) {
    state.dup_cancel.lock().store(true, Ordering::SeqCst);
}

#[tauri::command]
fn dup_result(state: State<'_, AppState>) -> Vec<duplicates::DupGroup> {
    state.dups.lock().clone()
}

#[tauri::command]
async fn dup_prepare(state: State<'_, AppState>, selected: Vec<String>, mode: DeleteMode) -> Result<DeleteSummary, String> {
    let groups = state.dups.lock().clone();
    duplicates::validate_selection(&groups, &selected)?;
    let sel = selected.clone();
    let g2 = groups.clone();
    tauri::async_runtime::spawn_blocking(move || duplicates::reverify(&g2, &sel)).await.map_err(|e| e.to_string())??;
    let items = selected
        .into_iter()
        .map(|p| DeleteRequestItem { path: p, category: Some("duplicates".into()), node: None, parent_node: None, partial: false })
        .collect();
    prepare_delete(state, items, mode).await
}

#[tauri::command]
fn dup_forget(state: State<'_, AppState>, paths: Vec<String>) {
    let set: std::collections::HashSet<String> = paths.iter().map(|p| p.to_lowercase()).collect();
    let mut g = state.dups.lock();
    for grp in g.iter_mut() {
        grp.files.retain(|f| !set.contains(&f.path.to_lowercase()));
        grp.wasted = grp.size * (grp.files.len().saturating_sub(1)) as u64;
    }
    g.retain(|grp| grp.files.len() > 1);
}

// ------------------------------------------------------------------ çalıştırma

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_local_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("DiskPilot"));
            let _ = std::fs::create_dir_all(&dir);
            let log_path = dir.join("deletions.jsonl");
            app.manage(AppState {
                scan: Mutex::new(None),
                next_scan: AtomicU64::new(0),
                delete: DeleteFlow::new(safety::ProtectedSet::system(), Some(log_path.clone())),
                log_path,
                cleanup: Mutex::new(Vec::new()),
                cleanup_cancel: Arc::new(AtomicBool::new(false)),
                leftovers: Mutex::new(Vec::new()),
                dups: Mutex::new(Vec::new()),
                dup_cancel: Mutex::new(Arc::new(AtomicBool::new(false))),
                dup_running: AtomicBool::new(false),
            });
            // Pencere, arayüz ilk çizimi bitirince gösterilir (beyaz yanıp sönme olmasın).
            // Arayüz herhangi bir nedenle göstermezse 3 sn sonra yine de görünür olur.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(3));
                if let Some(w) = handle.get_webview_window("main") {
                    if !w.is_visible().unwrap_or(true) {
                        let _ = w.show();
                        if w.is_minimized().unwrap_or(false) {
                            let _ = w.unminimize();
                        }
                        let _ = w.set_focus();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            system_info,
            list_drives,
            restart_as_admin,
            open_path,
            reveal_path,
            start_scan,
            pause_scan,
            resume_scan,
            cancel_scan,
            scan_summary,
            get_node,
            get_children,
            get_viz,
            known_catalog,
            largest_files,
            ext_stats,
            prepare_delete,
            confirm_delete_first,
            cancel_delete,
            execute_delete,
            read_history,
            cleanup_scan,
            cleanup_cancel,
            cleanup_files,
            cleanup_prepare,
            default_dup_roots,
            dup_start,
            dup_cancel,
            dup_result,
            dup_prepare,
            dup_forget,
        ])
        .run(tauri::generate_context!())
        .expect("DiskPilot başlatılamadı");
}
