//! Paralel klasör tarayıcısı ve arena ağaç.
//!
//! Kurallar (plan §2.1 ve §2.1.1):
//! - Boyutlar alttan üste yalnızca bir kez toplanır (çift sayım yok).
//! - Ad yerine geçen reparse noktaları (junction, symlink, mount point) izlenmez.
//! - Ziyaret edilen klasörler (birim, dosya kimliği) kümesinde tutulur → döngü olmaz.
//! - Hard link'ler bir kez sayılır; boyut, yolu alfabetik olarak en küçük konuma yazılır.

use std::collections::{BinaryHeap, HashMap, HashSet};
use std::cmp::Reverse;
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};

use parking_lot::{Condvar, Mutex, RwLock};
use serde::Serialize;

use crate::platform::{self, DirEntry};

pub const NONE: u32 = u32::MAX;

pub mod flags {
    /// Bu klasörün bir kısmı okunamadı (erişim reddi vb.)
    pub const DENIED: u16 = 1;
    /// Alt ağaçta okunamayan bir yer var
    pub const PARTIAL_BELOW: u16 = 2;
    /// İzlenmeyen bağlantı (junction / symlink / mount point)
    pub const LINK: u16 = 4;
    /// Döngü engellendi (bu klasör zaten başka bir yoldan tarandı)
    pub const CYCLE: u16 = 8;
    /// Derinlik / yol uzunluğu sınırı aşıldı
    pub const DEPTH: u16 = 16;
    /// Silindi (ağaçtan çıkarıldı)
    pub const DELETED: u16 = 32;
    /// İçinde başka yerde sayılmış hard link var
    pub const HARDLINK: u16 = 64;
    /// Bulut klasörü (OneDrive vb.)
    pub const CLOUD: u16 = 128;
}

#[derive(Debug, Clone)]
pub struct Node {
    pub parent: u32,
    pub name: Box<str>,
    pub children: Vec<u32>,
    pub own_size: u64,
    pub own_files: u64,
    pub total_size: u64,
    pub total_files: u64,
    pub total_dirs: u64,
    pub cloud_size: u64,
    pub hardlink_elsewhere: u64,
    pub mtime: i64,
    pub flags: u16,
}

impl Node {
    fn new(parent: u32, name: &str, mtime: i64, flags: u16) -> Self {
        Node {
            parent,
            name: name.into(),
            children: Vec::new(),
            own_size: 0,
            own_files: 0,
            total_size: 0,
            total_files: 0,
            total_dirs: 0,
            cloud_size: 0,
            hardlink_elsewhere: 0,
            mtime,
            flags,
        }
    }
}

// ------------------------------------------------------------------ kontrol

pub const RUNNING: u8 = 0;
pub const PAUSED: u8 = 1;
pub const CANCELLED: u8 = 2;

pub struct ScanControl {
    state: AtomicU8,
    lock: Mutex<()>,
    cv: Condvar,
}

impl Default for ScanControl {
    fn default() -> Self {
        Self { state: AtomicU8::new(RUNNING), lock: Mutex::new(()), cv: Condvar::new() }
    }
}

impl ScanControl {
    pub fn pause(&self) {
        let _ = self.state.compare_exchange(RUNNING, PAUSED, Ordering::SeqCst, Ordering::SeqCst);
    }
    pub fn resume(&self) {
        if self.state.compare_exchange(PAUSED, RUNNING, Ordering::SeqCst, Ordering::SeqCst).is_ok() {
            let _g = self.lock.lock();
            self.cv.notify_all();
        }
    }
    pub fn cancel(&self) {
        self.state.store(CANCELLED, Ordering::SeqCst);
        let _g = self.lock.lock();
        self.cv.notify_all();
    }
    pub fn state(&self) -> u8 {
        self.state.load(Ordering::SeqCst)
    }
    /// Duraklatılmışsa bekler. İptal edildiyse false döner.
    pub fn checkpoint(&self) -> bool {
        loop {
            match self.state.load(Ordering::SeqCst) {
                RUNNING => return true,
                CANCELLED => return false,
                _ => {
                    let mut g = self.lock.lock();
                    if self.state.load(Ordering::SeqCst) == PAUSED {
                        self.cv.wait_for(&mut g, std::time::Duration::from_millis(200));
                    }
                }
            }
        }
    }
}

#[derive(Default)]
pub struct Progress {
    pub files: AtomicU64,
    pub dirs: AtomicU64,
    pub bytes: AtomicU64,
    pub current: Mutex<String>,
}

// ------------------------------------------------------------------ yardımcı yapılar

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileItem {
    pub node: u32,
    pub name: String,
    pub size: u64,
    pub mtime: i64,
    #[serde(skip)]
    pub file_id: u64,
}

impl PartialEq for FileItem {
    fn eq(&self, o: &Self) -> bool {
        self.size == o.size && self.node == o.node && self.name == o.name
    }
}
impl Eq for FileItem {}
impl PartialOrd for FileItem {
    fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for FileItem {
    fn cmp(&self, o: &Self) -> std::cmp::Ordering {
        self.size.cmp(&o.size).then_with(|| self.name.cmp(&o.name)).then_with(|| self.node.cmp(&o.node))
    }
}

const TOP_FILES: usize = 1000;

struct TopFiles {
    heap: BinaryHeap<Reverse<FileItem>>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtStat {
    pub ext: String,
    pub size: u64,
    pub count: u64,
}

const ID_SHARDS: usize = 64;

pub struct ScanOptions {
    pub max_depth: usize,
    pub threads: usize,
    /// Hard link tespiti (yalnızca NTFS/ReFS'te anlamlı)
    pub hardlinks: bool,
}

impl Default for ScanOptions {
    fn default() -> Self {
        Self { max_depth: 1024, threads: 0, hardlinks: true }
    }
}

struct Shared {
    nodes: RwLock<Vec<Node>>,
    ctrl: Arc<ScanControl>,
    progress: Arc<Progress>,
    volume: u32,
    visited: Vec<Mutex<HashSet<u64>>>,
    file_ids: Option<Vec<Mutex<HashMap<u64, u32>>>>,
    /// (dosya kimliği, boyut, düğüm) — ikinci ve sonraki karşılaşmalar
    hardlink_hits: Mutex<Vec<(u64, u64, u32)>>,
    top: Mutex<TopFiles>,
    top_threshold: AtomicU64,
    ext: Mutex<HashMap<String, (u64, u64)>>,
    max_depth: usize,
}

/// Tamamlanmış ya da süren bir taramanın sonucu.
pub struct ScanTree {
    pub root_path: String,
    pub nodes: RwLock<Vec<Node>>,
    pub top_files: Mutex<Vec<FileItem>>,
    pub ext_stats: Mutex<Vec<ExtStat>>,
    pub hardlink_ids: Mutex<HashMap<u64, u32>>,
    pub finished: std::sync::atomic::AtomicBool,
    pub cancelled: std::sync::atomic::AtomicBool,
    pub elapsed_ms: AtomicU64,
    pub hardlink_detection: bool,
}

#[derive(Debug)]
pub enum ScanError {
    NotFound(String),
    Access(String),
}

impl std::fmt::Display for ScanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ScanError::NotFound(p) => write!(f, "Klasör bulunamadı: {p}"),
            ScanError::Access(p) => write!(f, "Klasör açılamadı (erişim reddedildi): {p}"),
        }
    }
}

/// Kök yolu hazırlar: mutlak, sonda ters eğik çizgi kuralı, kök bir junction ise hedefine çözülür.
pub fn normalize_root(path: &str) -> Result<String, ScanError> {
    let trimmed = path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err(ScanError::NotFound(path.into()));
    }
    let attrs = platform::file_attributes(trimmed).ok_or_else(|| ScanError::NotFound(trimmed.into()))?;
    if attrs & platform::ATTR_DIRECTORY == 0 {
        return Err(ScanError::NotFound(trimmed.into()));
    }
    let canon = platform::canonical(trimmed).unwrap_or_else(|| trimmed.to_string());
    // "C:" → "C:\"
    let mut p = canon;
    if p.len() == 2 && p.ends_with(':') {
        p.push('\\');
    }
    if p.len() > 3 && p.ends_with('\\') {
        p.pop();
    }
    Ok(p)
}

pub fn scan(
    root: &str,
    opts: ScanOptions,
    ctrl: Arc<ScanControl>,
    progress: Arc<Progress>,
    tree: Arc<ScanTree>,
) -> Result<(), ScanError> {
    let started = std::time::Instant::now();
    let root_handle = platform::open_dir(root).map_err(|_| ScanError::Access(root.into()))?;
    let (volume, root_id) = platform::handle_identity(&root_handle).unwrap_or((0, 0));
    drop(root_handle);

    let fs_supports_ids = opts.hardlinks && volume != 0 && root_supports_file_ids(root);

    let shared = Arc::new(Shared {
        nodes: RwLock::new(vec![Node::new(NONE, root, 0, 0)]),
        ctrl: ctrl.clone(),
        progress,
        volume,
        visited: (0..ID_SHARDS).map(|_| Mutex::new(HashSet::new())).collect(),
        file_ids: if fs_supports_ids {
            Some((0..ID_SHARDS).map(|_| Mutex::new(HashMap::new())).collect())
        } else {
            None
        },
        hardlink_hits: Mutex::new(Vec::new()),
        top: Mutex::new(TopFiles { heap: BinaryHeap::new() }),
        top_threshold: AtomicU64::new(0),
        ext: Mutex::new(HashMap::new()),
        max_depth: opts.max_depth,
    });
    if root_id != 0 {
        shared.visited[(root_id as usize) % ID_SHARDS].lock().insert(root_id);
    }

    // Canlı sonuçlar için ScanTree ile düğüm vektörünü paylaşmak yerine periyodik kopyalama yapılır.
    let threads = if opts.threads == 0 {
        std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(16)
    } else {
        opts.threads
    };
    let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).build().expect("iş parçacığı havuzu");

    // Canlı ilerleme: süren tarama sırasında ağacın kopyası ScanTree'ye 500 ms'de bir yazılır.
    let live_stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let live = {
        let shared = shared.clone();
        let tree = tree.clone();
        let stop = live_stop.clone();
        std::thread::spawn(move || {
            while !stop.load(Ordering::SeqCst) {
                std::thread::sleep(std::time::Duration::from_millis(500));
                if stop.load(Ordering::SeqCst) {
                    break;
                }
                let mut copy = shared.nodes.read().clone();
                aggregate(&mut copy);
                *tree.nodes.write() = copy;
            }
        })
    };

    pool.scope(|s| {
        scan_dir(&shared, s, 0, root.to_string(), 0);
    });

    live_stop.store(true, Ordering::SeqCst);
    let _ = live.join();

    // ---- sonlandırma
    let mut nodes = std::mem::take(&mut *shared.nodes.write());
    let hits = std::mem::take(&mut *shared.hardlink_hits.lock());
    let mut hardlink_ids = HashMap::new();
    if let Some(maps) = &shared.file_ids {
        resolve_hardlinks(&mut nodes, maps, hits, &mut hardlink_ids, root);
    }
    aggregate(&mut nodes);

    let mut top: Vec<FileItem> = shared.top.lock().heap.drain().map(|r| r.0).collect();
    top.sort_by(|a, b| b.cmp(a));
    // Hard link'in birden çok adı listede yalnızca bir kez görünsün.
    if shared.file_ids.is_some() {
        let mut seen = HashSet::new();
        top.retain(|f| f.file_id == 0 || seen.insert(f.file_id));
    }
    let mut ext: Vec<ExtStat> = shared
        .ext
        .lock()
        .drain()
        .map(|(ext, (size, count))| ExtStat { ext, size, count })
        .collect();
    ext.sort_by(|a, b| b.size.cmp(&a.size));

    *tree.nodes.write() = nodes;
    *tree.top_files.lock() = top;
    *tree.ext_stats.lock() = ext;
    *tree.hardlink_ids.lock() = hardlink_ids;
    tree.elapsed_ms.store(started.elapsed().as_millis() as u64, Ordering::SeqCst);
    tree.cancelled.store(ctrl.state() == CANCELLED, Ordering::SeqCst);
    tree.finished.store(true, Ordering::SeqCst);
    Ok(())
}

fn root_supports_file_ids(root: &str) -> bool {
    // NTFS ve ReFS kalıcı dosya kimliği sağlar; FAT/exFAT/ağ sürücüleri sağlamaz.
    let drive: String = if root.len() >= 2 && root.as_bytes()[1] == b':' {
        format!("{}\\", &root[..2])
    } else {
        return false;
    };
    platform::list_drives()
        .into_iter()
        .find(|d| d.root.eq_ignore_ascii_case(&drive))
        .map(|d| matches!(d.file_system.as_str(), "NTFS" | "ReFS") && d.kind != "network")
        .unwrap_or(false)
}

fn ext_of(name: &str) -> String {
    match name.rsplit_once('.') {
        Some((stem, e)) if !stem.is_empty() && !e.is_empty() && e.len() <= 16 && !e.contains(' ') => {
            e.to_lowercase()
        }
        _ => String::new(),
    }
}

fn scan_dir<'s>(shared: &'s Arc<Shared>, s: &rayon::Scope<'s>, node: u32, path: String, depth: usize) {
    if !shared.ctrl.checkpoint() {
        return;
    }
    {
        let mut cur = shared.progress.current.lock();
        cur.clear();
        cur.push_str(&path);
    }
    let entries = match platform::list_dir(&path) {
        Ok(e) => e,
        Err(_) => {
            shared.nodes.write()[node as usize].flags |= flags::DENIED;
            return;
        }
    };

    let mut own_size = 0u64;
    let mut own_files = 0u64;
    let mut cloud = 0u64;
    let mut local_ext: HashMap<String, (u64, u64)> = HashMap::new();
    let mut subdirs: Vec<(DirEntry, u16)> = Vec::new();

    for e in entries {
        if e.is_dir() {
            let mut fl = 0u16;
            if e.is_reparse() {
                let mut tag = e.reparse_tag;
                if tag == 0 {
                    tag = platform::query_reparse_tag(&platform::join(&path, &e.name)).unwrap_or(TAG_UNKNOWN);
                }
                if platform::is_name_surrogate(tag) || tag == TAG_UNKNOWN {
                    fl |= flags::LINK;
                } else if platform::is_cloud_tag(tag) {
                    fl |= flags::CLOUD;
                }
            }
            subdirs.push((e, fl));
        } else {
            own_files += 1;
            if e.is_reparse() || e.is_cloud_only() {
                // Symlink dosyası ya da yalnızca bulutta olan dosya: diskte yer kaplamaz.
                if e.is_cloud_only() && !e.is_reparse_symlink() {
                    cloud += e.size;
                }
                continue;
            }
            own_size += e.size;
            shared.progress.bytes.fetch_add(e.size, Ordering::Relaxed);

            let mut repeat = false;
            if let Some(maps) = &shared.file_ids {
                if e.file_id != 0 {
                    let shard = &maps[(e.file_id as usize) % ID_SHARDS];
                    let mut m = shard.lock();
                    if m.contains_key(&e.file_id) {
                        drop(m);
                        repeat = true;
                        shared.hardlink_hits.lock().push((e.file_id, e.size, node));
                    } else {
                        m.insert(e.file_id, node);
                    }
                }
            }
            // Sabit bağın ikinci ve sonraki adları tür istatistiğinde yeniden sayılmaz.
            if !repeat {
                let ent = local_ext.entry(ext_of(&e.name)).or_default();
                ent.0 += e.size;
                ent.1 += 1;
            }
            if e.size > shared.top_threshold.load(Ordering::Relaxed) {
                let mut top = shared.top.lock();
                top.heap.push(Reverse(FileItem {
                    node,
                    name: e.name.clone(),
                    size: e.size,
                    mtime: e.mtime,
                    file_id: e.file_id,
                }));
                if top.heap.len() > TOP_FILES {
                    top.heap.pop();
                }
                if top.heap.len() == TOP_FILES {
                    if let Some(Reverse(min)) = top.heap.peek() {
                        shared.top_threshold.store(min.size, Ordering::Relaxed);
                    }
                }
            }
        }
    }
    shared.progress.files.fetch_add(own_files, Ordering::Relaxed);

    if !local_ext.is_empty() {
        let mut g = shared.ext.lock();
        for (k, (sz, c)) in local_ext {
            let ent = g.entry(k).or_default();
            ent.0 += sz;
            ent.1 += c;
        }
    }

    // Alt klasör düğümlerini oluştur
    let mut to_scan: Vec<(u32, String)> = Vec::new();
    {
        let mut nodes = shared.nodes.write();
        {
            let n = &mut nodes[node as usize];
            n.own_size += own_size;
            n.own_files += own_files;
            n.cloud_size += cloud;
        }
        for (e, mut fl) in subdirs {
            let child_path = platform::join(&path, &e.name);
            if fl & flags::LINK == 0 {
                // Döngü güvenlik ağı: aynı klasöre ikinci kez girilmez.
                if e.file_id != 0 {
                    let fresh = shared.visited[(e.file_id as usize) % ID_SHARDS].lock().insert(e.file_id);
                    if !fresh {
                        fl |= flags::CYCLE;
                    }
                }
                if depth + 1 > shared.max_depth || child_path.len() > 32_000 {
                    fl |= flags::DEPTH;
                }
            }
            let idx = nodes.len() as u32;
            nodes.push(Node::new(node, &e.name, e.mtime, fl));
            nodes[node as usize].children.push(idx);
            if fl & (flags::LINK | flags::CYCLE | flags::DEPTH) == 0 {
                to_scan.push((idx, child_path));
            }
        }
    }
    shared.progress.dirs.fetch_add(to_scan.len() as u64, Ordering::Relaxed);
    let _ = shared.volume;

    for (idx, child_path) in to_scan {
        let shared = shared;
        s.spawn(move |s| scan_dir(shared, s, idx, child_path, depth + 1));
    }
}

const TAG_UNKNOWN: u32 = 0xFFFF_FFFF;

trait SymlinkCheck {
    fn is_reparse_symlink(&self) -> bool;
}
impl SymlinkCheck for DirEntry {
    fn is_reparse_symlink(&self) -> bool {
        self.is_reparse() && platform::is_name_surrogate(self.reparse_tag)
    }
}

pub fn node_path(nodes: &[Node], mut idx: u32) -> String {
    let mut parts: Vec<&str> = Vec::new();
    while idx != NONE {
        let n = &nodes[idx as usize];
        parts.push(&n.name);
        idx = n.parent;
    }
    parts.reverse();
    let mut p = parts[0].to_string();
    for part in &parts[1..] {
        p = platform::join(&p, part);
    }
    p
}

/// Hard link gruplarında boyutu tek bir konuma (alfabetik olarak en küçük yol) bırakır.
fn resolve_hardlinks(
    nodes: &mut [Node],
    maps: &[Mutex<HashMap<u64, u32>>],
    hits: Vec<(u64, u64, u32)>,
    out_ids: &mut HashMap<u64, u32>,
    _root: &str,
) {
    if hits.is_empty() {
        return;
    }
    let mut groups: HashMap<u64, (u64, Vec<u32>)> = HashMap::new();
    for (id, size, node) in hits {
        let g = groups.entry(id).or_insert_with(|| {
            let first = *maps[(id as usize) % ID_SHARDS].lock().get(&id).expect("ilk karşılaşma kayıtlı");
            (size, vec![first])
        });
        g.1.push(node);
    }
    let mut path_cache: HashMap<u32, String> = HashMap::new();
    for (id, (size, occ)) in groups {
        for &n in &occ {
            path_cache.entry(n).or_insert_with(|| node_path(nodes, n).to_lowercase());
        }
        let owner = *occ
            .iter()
            .min_by(|a, b| path_cache[a].cmp(&path_cache[b]).then(a.cmp(b)))
            .expect("boş grup yok");
        let mut owner_kept = false;
        for &n in &occ {
            if n == owner && !owner_kept {
                owner_kept = true;
                continue;
            }
            let node = &mut nodes[n as usize];
            node.own_size = node.own_size.saturating_sub(size);
            node.hardlink_elsewhere += size;
            node.flags |= flags::HARDLINK;
        }
        out_ids.insert(id, owner);
    }
}

/// Toplamları alttan üste bir kez hesaplar. Çocuk düğümlerin indeksi her zaman ebeveynden büyüktür.
pub fn aggregate(nodes: &mut [Node]) {
    for n in nodes.iter_mut() {
        if n.flags & flags::DELETED != 0 {
            n.total_size = 0;
            n.total_files = 0;
            n.total_dirs = 0;
            continue;
        }
        n.total_size = n.own_size;
        n.total_files = n.own_files;
        n.total_dirs = 0;
        n.flags &= !flags::PARTIAL_BELOW;
    }
    for i in (1..nodes.len()).rev() {
        if nodes[i].flags & flags::DELETED != 0 {
            continue;
        }
        let (size, files, dirs, partial) = {
            let n = &nodes[i];
            (
                n.total_size,
                n.total_files,
                n.total_dirs + 1,
                n.flags & (flags::DENIED | flags::PARTIAL_BELOW | flags::DEPTH) != 0,
            )
        };
        let p = nodes[i].parent as usize;
        let parent = &mut nodes[p];
        parent.total_size += size;
        parent.total_files += files;
        parent.total_dirs += dirs;
        if partial {
            parent.flags |= flags::PARTIAL_BELOW;
        }
    }
}

impl ScanTree {
    pub fn new(root_path: &str, hardlink_detection: bool) -> Self {
        ScanTree {
            root_path: root_path.to_string(),
            nodes: RwLock::new(vec![Node::new(NONE, root_path, 0, 0)]),
            top_files: Mutex::new(Vec::new()),
            ext_stats: Mutex::new(Vec::new()),
            hardlink_ids: Mutex::new(HashMap::new()),
            finished: Default::default(),
            cancelled: Default::default(),
            elapsed_ms: AtomicU64::new(0),
            hardlink_detection,
        }
    }

    pub fn path_of(&self, idx: u32) -> Option<String> {
        let nodes = self.nodes.read();
        if (idx as usize) >= nodes.len() {
            return None;
        }
        Some(node_path(&nodes, idx))
    }

    /// Bir klasörü ağaçtan çıkarır ve ataların toplamlarını azaltır (yeniden tarama gerekmez).
    pub fn remove_node(&self, idx: u32) {
        let mut nodes = self.nodes.write();
        if idx == 0 || (idx as usize) >= nodes.len() {
            return;
        }
        let parent = nodes[idx as usize].parent;
        mark_deleted(&mut nodes, idx);
        if parent != NONE {
            nodes[parent as usize].children.retain(|&c| c != idx);
        }
        aggregate(&mut nodes);
    }

    /// Bir klasördeki dosya silindiğinde ağacı günceller.
    pub fn remove_file(&self, node: u32, size: u64) {
        let mut nodes = self.nodes.write();
        if let Some(n) = nodes.get_mut(node as usize) {
            n.own_size = n.own_size.saturating_sub(size);
            n.own_files = n.own_files.saturating_sub(1);
        }
        aggregate(&mut nodes);
        drop(nodes);
        self.top_files.lock().retain(|f| !(f.node == node && f.size == size));
    }
}

fn mark_deleted(nodes: &mut [Node], idx: u32) {
    let mut stack = vec![idx];
    while let Some(i) = stack.pop() {
        let n = &mut nodes[i as usize];
        n.flags |= flags::DELETED;
        n.own_size = 0;
        n.own_files = 0;
        stack.extend(n.children.iter().copied());
    }
}

/// Bir klasörün dosyalarını diskten yeniden listeler (dosyalar bellekte tutulmaz).
pub fn list_files(tree: &ScanTree, node: u32) -> Vec<FileRow> {
    let Some(path) = tree.path_of(node) else { return Vec::new() };
    let Ok(entries) = platform::list_dir(&path) else { return Vec::new() };
    let hard = tree.hardlink_ids.lock();
    let mut rows: Vec<FileRow> = entries
        .into_iter()
        .filter(|e| !e.is_dir())
        .map(|e| {
            let counted_elsewhere = hard.get(&e.file_id).map(|&owner| owner != node).unwrap_or(false);
            let cloud = e.is_cloud_only();
            let link = e.is_reparse();
            FileRow {
                size: if cloud || link { 0 } else { e.size },
                name: e.name,
                mtime: e.mtime,
                cloud,
                link,
                hardlink_elsewhere: counted_elsewhere,
            }
        })
        .collect();
    rows.sort_by(|a, b| b.size.cmp(&a.size));
    rows
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRow {
    pub name: String,
    pub size: u64,
    pub mtime: i64,
    pub cloud: bool,
    pub link: bool,
    pub hardlink_elsewhere: bool,
}
