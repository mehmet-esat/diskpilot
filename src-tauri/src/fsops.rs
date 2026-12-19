//! İki onaylı silme hattı (plan §2.3) ve silme günlüğü.

use std::collections::HashMap;
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::platform;
use crate::safety::{ProtectedSet, Verdict};

pub const TOKEN_TTL: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum DeleteMode {
    Permanent,
    RecycleBin,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteRequestItem {
    pub path: String,
    #[serde(default)]
    pub category: Option<String>,
    /// Ağaçtaki düğüm (klasör) — silme sonrası ağacı güncellemek için
    #[serde(default)]
    pub node: Option<u32>,
    /// Dosya ise içinde bulunduğu klasör düğümü
    #[serde(default)]
    pub parent_node: Option<u32>,
    /// Tarama kısmi olduysa arayüz bunu bildirir
    #[serde(default)]
    pub partial: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedItem {
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub files: u64,
    pub dirs: u64,
    pub category: Option<String>,
    pub warnings: Vec<String>,
    #[serde(skip)]
    pub node: Option<u32>,
    #[serde(skip)]
    pub parent_node: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Refusal {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSummary {
    pub token: String,
    pub mode: DeleteMode,
    pub items: Vec<PlannedItem>,
    pub refused: Vec<Refusal>,
    pub total_size: u64,
    pub total_files: u64,
    pub total_dirs: u64,
    pub expires_in_ms: u64,
}

struct Plan {
    summary: DeleteSummary,
    created: Instant,
    first_confirmed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Failure {
    pub path: String,
    pub reason: String,
    pub locked_by: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub deleted_files: u64,
    pub deleted_dirs: u64,
    pub deleted_bytes: u64,
    pub freed_bytes: Option<i64>,
    pub failures: Vec<Failure>,
    pub refused: Vec<Refusal>,
    /// Tamamen silinen öğeler (ağacı güncellemek için)
    #[serde(skip)]
    pub completed: Vec<PlannedItem>,
}

impl DeleteResult {
    fn empty() -> Self {
        DeleteResult {
            deleted_files: 0,
            deleted_dirs: 0,
            deleted_bytes: 0,
            freed_bytes: None,
            failures: Vec::new(),
            refused: Vec::new(),
            completed: Vec::new(),
        }
    }
    fn absorb(&mut self, o: DeleteResult) {
        self.deleted_files += o.deleted_files;
        self.deleted_dirs += o.deleted_dirs;
        self.deleted_bytes += o.deleted_bytes;
        self.failures.extend(o.failures);
        self.refused.extend(o.refused);
    }
    fn merge(mut self, o: DeleteResult) -> Self {
        self.absorb(o);
        self
    }
}

#[derive(Debug, thiserror::Error)]
pub enum FlowError {
    #[error("Onay süresi doldu ya da onay bulunamadı. Lütfen silme işlemini yeniden başlatın.")]
    UnknownToken,
    #[error("İlk onay (özet) verilmeden silme yapılamaz.")]
    FirstNotConfirmed,
    #[error("İşlemin geri alınamayacağını onaylamanız gerekiyor.")]
    NotAcknowledged,
    #[error("Silinecek öğe yok.")]
    Empty,
}

pub struct DeleteFlow {
    plans: Mutex<HashMap<String, Plan>>,
    protected: ProtectedSet,
    log_path: Option<PathBuf>,
}

#[derive(Default)]
struct Counts {
    size: u64,
    files: u64,
    dirs: u64,
    links: u64,
    cloud: u64,
}

impl Counts {
    fn merge(mut self, o: Counts) -> Counts {
        self.size += o.size;
        self.files += o.files;
        self.dirs += o.dirs;
        self.links += o.links;
        self.cloud += o.cloud;
        self
    }
}

/// Klasörün içeriğini sayar. Alt klasörler paralel gezilir (yüz binlerce dosyalı klasörlerde
/// onay penceresinin hızlı açılması için).
fn measure(path: &str, c: &mut Counts, depth: usize) {
    use rayon::prelude::*;
    let Ok(entries) = platform::list_dir(path) else {
        return;
    };
    let mut sub = Vec::new();
    for e in entries {
        if e.is_dir() {
            c.dirs += 1;
            if e.is_reparse() {
                c.links += 1;
            } else if depth < 2048 {
                sub.push(platform::join(path, &e.name));
            }
        } else {
            c.files += 1;
            if e.is_cloud_only() {
                c.cloud += 1;
            } else if !e.is_reparse() {
                c.size += e.size;
            }
        }
    }
    let inner = sub
        .par_iter()
        .map(|p| {
            let mut k = Counts::default();
            measure(p, &mut k, depth + 1);
            k
        })
        .reduce(Counts::default, Counts::merge);
    *c = std::mem::take(c).merge(inner);
}

impl DeleteFlow {
    pub fn new(protected: ProtectedSet, log_path: Option<PathBuf>) -> Self {
        DeleteFlow {
            plans: Mutex::new(HashMap::new()),
            protected,
            log_path,
        }
    }

    /// 1. adım: silinecekleri ölçer, güvenlik denetimini yapar, özet ve onay jetonu döndürür.
    pub fn prepare(
        &self,
        items: Vec<DeleteRequestItem>,
        mode: DeleteMode,
    ) -> Result<DeleteSummary, FlowError> {
        use rayon::prelude::*;
        let mut seen = std::collections::HashSet::new();
        let uniq: Vec<(String, DeleteRequestItem)> = items
            .into_iter()
            .filter_map(|it| {
                let display = platform::display_path(&it.path);
                seen.insert(display.to_lowercase()).then_some((display, it))
            })
            .collect();
        // Binlerce dosyada (akıllı temizlik) denetim ve ölçüm paralel yapılır; sıra korunur.
        let results: Vec<Result<PlannedItem, Refusal>> = uniq
            .par_chunks(256)
            .map(|chunk| {
                let mut checker = self.protected.checker();
                chunk
                    .iter()
                    .map(|(display, it)| plan_one(&mut checker, display, it))
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>()
            .into_iter()
            .flatten()
            .collect();
        let mut planned = Vec::new();
        let mut refused = Vec::new();
        for r in results {
            match r {
                Ok(p) => planned.push(p),
                Err(r) => refused.push(r),
            }
        }
        if planned.is_empty() && refused.is_empty() {
            return Err(FlowError::Empty);
        }
        let token = uuid::Uuid::new_v4().to_string();
        let summary = DeleteSummary {
            token: token.clone(),
            mode,
            total_size: planned.iter().map(|p| p.size).sum(),
            total_files: planned.iter().map(|p| p.files).sum(),
            total_dirs: planned.iter().map(|p| p.dirs).sum(),
            items: planned,
            refused,
            expires_in_ms: TOKEN_TTL.as_millis() as u64,
        };
        let mut plans = self.plans.lock();
        plans.retain(|_, p| p.created.elapsed() < TOKEN_TTL);
        plans.insert(
            token,
            Plan {
                summary: summary.clone(),
                created: Instant::now(),
                first_confirmed: false,
            },
        );
        Ok(summary)
    }
}

/// Silinecek tek bir öğeyi denetler ve ölçer.
fn plan_one(
    checker: &mut crate::safety::Checker,
    display: &str,
    it: &DeleteRequestItem,
) -> Result<PlannedItem, Refusal> {
    let display = display.to_string();
    {
        // Dosya açılmadan öznitelik ve boyut (binlerce dosyada belirleyici hız farkı)
        let info = platform::attrs_and_size(&display);
        if let Verdict::Refused(reason) = checker.check(&display, info.map(|i| i.0)) {
            return Err(Refusal {
                path: display,
                reason,
            });
        }
        let Some((attrs, file_size)) = info else {
            return Err(Refusal {
                path: display,
                reason: "Öğe artık mevcut değil.".into(),
            });
        };
        let is_dir = attrs & platform::ATTR_DIRECTORY != 0;
        let mut warnings = Vec::new();
        let (size, files, dirs) = if is_dir {
            if attrs & platform::ATTR_REPARSE_POINT != 0 {
                warnings.push("Bu bir bağlantı (junction/symlink). Yalnızca bağlantının kendisi silinir, hedefi silinmez.".into());
                (0, 0, 1)
            } else {
                let mut c = Counts::default();
                measure(&display, &mut c, 0);
                if c.links > 0 {
                    warnings.push(format!("İçinde {} bağlantı var; bağlantıların yalnızca kendisi silinir, hedeflerine dokunulmaz.", c.links));
                }
                if c.cloud > 0 {
                    warnings.push(format!("{} dosya yalnızca bulutta (OneDrive vb.); silinirse buluttan da silinebilir.", c.cloud));
                }
                (c.size, c.files, c.dirs + 1)
            }
        } else {
            let size = file_size;
            if attrs & (platform::ATTR_RECALL_ON_DATA_ACCESS | platform::ATTR_OFFLINE) != 0 {
                warnings.push("Dosya yalnızca bulutta; silinirse buluttan da silinebilir.".into());
            }
            (size, 1, 0)
        };
        if it.partial {
            warnings.push(
                "Bu klasör taramada tam okunamamıştı; gösterilen boyut eksik olabilir.".into(),
            );
        }
        if attrs & platform::ATTR_SYSTEM != 0 {
            warnings.push("Sistem özniteliği taşıyor.".into());
        }
        // Tanınan klasörün açıklaması en üstte: kullanıcı neyi sildiğini önce görsün
        if let Some(w) = crate::known::known_warning(&display) {
            warnings.insert(0, w);
        }
        Ok(PlannedItem {
            path: display,
            is_dir,
            size,
            files,
            dirs,
            category: it.category.clone(),
            warnings,
            node: it.node,
            parent_node: it.parent_node,
        })
    }
}

impl DeleteFlow {
    fn recycle_item() -> Option<PlannedItem> {
        let (size, count) = platform::recycle_bin_info()?;
        Some(PlannedItem {
            path: crate::RECYCLE_BIN_PATH.into(),
            is_dir: false,
            size,
            files: count,
            dirs: 0,
            category: Some("recyclebin".into()),
            warnings: vec![
                "Geri Dönüşüm Kutusu'ndaki tüm öğeler (tüm sürücüler) kalıcı olarak silinir."
                    .into(),
            ],
            node: None,
            parent_node: None,
        })
    }

    /// Yalnızca Geri Dönüşüm Kutusu'nu içeren bir plan.
    pub fn prepare_special(&self, mode: DeleteMode) -> Result<DeleteSummary, FlowError> {
        let item = Self::recycle_item().ok_or(FlowError::Empty)?;
        if item.files == 0 {
            return Err(FlowError::Empty);
        }
        let token = uuid::Uuid::new_v4().to_string();
        let summary = DeleteSummary {
            token: token.clone(),
            mode,
            total_size: item.size,
            total_files: item.files,
            total_dirs: 0,
            items: vec![item],
            refused: vec![],
            expires_in_ms: TOKEN_TTL.as_millis() as u64,
        };
        self.plans.lock().insert(
            token,
            Plan {
                summary: summary.clone(),
                created: Instant::now(),
                first_confirmed: false,
            },
        );
        Ok(summary)
    }

    /// Var olan bir plana Geri Dönüşüm Kutusu'nu ekler.
    pub fn attach_recycle_bin(&self, summary: &mut DeleteSummary) -> Result<(), FlowError> {
        let Some(item) = Self::recycle_item() else {
            return Ok(());
        };
        if item.files == 0 {
            return Ok(());
        }
        let mut plans = self.plans.lock();
        let plan = plans
            .get_mut(&summary.token)
            .ok_or(FlowError::UnknownToken)?;
        for s in [&mut plan.summary, summary] {
            s.total_size += item.size;
            s.total_files += item.files;
            s.items.push(item.clone());
        }
        Ok(())
    }

    /// 2. adım: kullanıcı özeti onayladı.
    pub fn confirm_first(&self, token: &str) -> Result<(), FlowError> {
        let mut plans = self.plans.lock();
        let plan = plans.get_mut(token).ok_or(FlowError::UnknownToken)?;
        if plan.created.elapsed() >= TOKEN_TTL {
            plans.remove(token);
            return Err(FlowError::UnknownToken);
        }
        if plan.summary.items.is_empty() {
            return Err(FlowError::Empty);
        }
        plan.first_confirmed = true;
        Ok(())
    }

    pub fn cancel(&self, token: &str) {
        self.plans.lock().remove(token);
    }

    /// 3. adım: son onaydan sonra silme. Jeton tek kullanımlıktır.
    pub fn execute(
        &self,
        token: &str,
        acknowledged_irreversible: bool,
    ) -> Result<DeleteResult, FlowError> {
        let plan = {
            let mut plans = self.plans.lock();
            let plan = plans.get(token).ok_or(FlowError::UnknownToken)?;
            if plan.created.elapsed() >= TOKEN_TTL {
                plans.remove(token);
                return Err(FlowError::UnknownToken);
            }
            if !plan.first_confirmed {
                return Err(FlowError::FirstNotConfirmed);
            }
            if plan.summary.mode == DeleteMode::Permanent && !acknowledged_irreversible {
                return Err(FlowError::NotAcknowledged);
            }
            plans.remove(token).expect("az önce bulundu")
        };

        let drive = plan
            .summary
            .items
            .first()
            .map(|i| i.path.chars().take(3).collect::<String>());
        let free_before = drive.as_deref().and_then(platform::free_space);

        let mut res = DeleteResult {
            deleted_files: 0,
            deleted_dirs: 0,
            deleted_bytes: 0,
            freed_bytes: None,
            failures: Vec::new(),
            refused: plan.summary.refused.clone(),
            completed: Vec::new(),
        };
        // Günlük bir kez açılır: her öğede açıp kapatmak, büyüyen dosyanın virüs tarayıcısınca
        // her seferinde baştan taranmasına yol açıyordu (binlerce dosyada dakikalar).
        let mut log = self.open_log();
        let mode = plan.summary.mode.clone();
        let (special, rest): (Vec<PlannedItem>, Vec<PlannedItem>) = plan
            .summary
            .items
            .into_iter()
            .partition(|i| i.path == crate::RECYCLE_BIN_PATH);

        for item in special {
            match platform::empty_recycle_bin() {
                Ok(()) => {
                    res.deleted_files += item.files;
                    res.deleted_bytes += item.size;
                    Self::log(&mut log, &item, &DeleteMode::Permanent, true);
                }
                Err(e) => {
                    // Zaten boşsa Windows hata döndürebilir
                    let empty_now = platform::recycle_bin_info()
                        .map(|(_, n)| n == 0)
                        .unwrap_or(false);
                    if empty_now {
                        res.deleted_files += item.files;
                        res.deleted_bytes += item.size;
                    } else {
                        res.failures.push(Failure {
                            path: "Geri Dönüşüm Kutusu".into(),
                            reason: format!("Boşaltılamadı: {}", e.message()),
                            locked_by: vec![],
                        });
                    }
                    Self::log(&mut log, &item, &DeleteMode::Permanent, empty_now);
                }
            }
        }

        // Kalıcı silmede tek tek dosyalar paralel silinir (binlerce önbellek dosyasında belirgin
        // hız farkı); klasörler ve Geri Dönüşüm Kutusu'na taşıma (COM) sırayla yapılır.
        let outcomes: Vec<(PlannedItem, Option<Refusal>, DeleteResult)> =
            if mode == DeleteMode::Permanent {
                use rayon::prelude::*;
                let (files, dirs): (Vec<PlannedItem>, Vec<PlannedItem>) =
                    rest.into_iter().partition(|i| !i.is_dir);
                let mut out: Vec<_> = files
                    .par_chunks(256)
                    .map(|chunk| {
                        let mut checker = self.protected.checker();
                        chunk
                            .iter()
                            .map(|it| (it.clone(), process_item(&mut checker, it, &mode)))
                            .collect::<Vec<_>>()
                    })
                    .collect::<Vec<_>>()
                    .into_iter()
                    .flatten()
                    .map(|(it, (r, p))| (it, r, p))
                    .collect();
                let mut checker = self.protected.checker();
                for it in dirs {
                    let (r, p) = process_item(&mut checker, &it, &mode);
                    out.push((it, r, p));
                }
                out
            } else {
                let mut checker = self.protected.checker();
                rest.into_iter()
                    .map(|it| {
                        let (r, p) = process_item(&mut checker, &it, &mode);
                        (it, r, p)
                    })
                    .collect()
            };

        for (n, (item, refused, part)) in outcomes.into_iter().enumerate() {
            if let Some(r) = refused {
                res.refused.push(r);
                continue;
            }
            let ok = part.failures.is_empty();
            res.deleted_files += part.deleted_files;
            res.deleted_dirs += part.deleted_dirs;
            res.deleted_bytes += part.deleted_bytes;
            res.failures.extend(part.failures);
            Self::log(&mut log, &item, &mode, ok);
            if ok {
                res.completed.push(item);
            }
            if n % 1000 == 999 {
                if let Some(w) = log.as_mut() {
                    let _ = w.flush();
                }
            }
        }
        if let Some(w) = log.as_mut() {
            let _ = w.flush();
        }
        drop(log);
        // Kilitli dosyalar için kilitleyen programları bul
        for f in res.failures.iter_mut().take(50) {
            if f.locked_by.is_empty() && f.reason.contains("kullanımda") {
                f.locked_by = platform::locking_processes(&[f.path.clone()]);
            }
        }
        let free_after = drive.as_deref().and_then(platform::free_space);
        if let (Some(b), Some(a)) = (free_before, free_after) {
            res.freed_bytes = Some(a as i64 - b as i64);
        }
        Ok(res)
    }

    fn open_log(&self) -> Option<std::io::BufWriter<std::fs::File>> {
        let path = self.log_path.as_ref()?;
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .ok()
            .map(|f| std::io::BufWriter::with_capacity(256 * 1024, f))
    }

    fn log(
        w: &mut Option<std::io::BufWriter<std::fs::File>>,
        item: &PlannedItem,
        mode: &DeleteMode,
        ok: bool,
    ) {
        let Some(w) = w.as_mut() else { return };
        let entry = serde_json::json!({
            "time": chrono::Local::now().to_rfc3339(),
            "path": item.path,
            "isDir": item.is_dir,
            "size": item.size,
            "files": item.files,
            "category": item.category,
            "mode": mode,
            "ok": ok,
        });
        let _ = writeln!(w, "{entry}");
    }
}

fn reason_for(e: &windows::core::Error) -> String {
    match e.code().0 as u32 & 0xFFFF {
        5 => "Erişim reddedildi (yönetici izni gerekebilir).".into(),
        32 | 33 => "Dosya başka bir program tarafından kullanımda.".into(),
        2 | 3 => "Öğe bulunamadı (zaten silinmiş olabilir).".into(),
        145 => "Klasör boş değil (içindeki bazı öğeler silinemedi).".into(),
        _ => format!("Windows hatası: {}", e.message()),
    }
}

/// Tek bir planlı öğeyi siler (ya da taşır). Onay ile silme arasında yol değişmiş olabilir
/// (ör. junction'a dönüştürülmüş): bu yüzden güvenlik denetimi burada yeniden yapılır.
fn process_item(
    checker: &mut crate::safety::Checker,
    item: &PlannedItem,
    mode: &DeleteMode,
) -> (Option<Refusal>, DeleteResult) {
    let mut part = DeleteResult {
        deleted_files: 0,
        deleted_dirs: 0,
        deleted_bytes: 0,
        freed_bytes: None,
        failures: Vec::new(),
        refused: Vec::new(),
        completed: Vec::new(),
    };
    let info = platform::attrs_and_size(&item.path);
    if let Verdict::Refused(reason) = checker.check(&item.path, info.map(|i| i.0)) {
        return (
            Some(Refusal {
                path: item.path.clone(),
                reason,
            }),
            part,
        );
    }
    match mode {
        DeleteMode::Permanent => {
            if item.is_dir {
                delete_tree(&item.path, &mut part, 0);
            } else {
                delete_one_file(&item.path, info, &mut part);
            }
        }
        DeleteMode::RecycleBin => match trash::delete(platform::display_path(&item.path)) {
            Ok(()) => {
                part.deleted_files += item.files;
                part.deleted_dirs += item.dirs;
                part.deleted_bytes += item.size;
            }
            Err(e) => part.failures.push(Failure {
                path: item.path.clone(),
                reason: format!("Çöp Kutusu'na taşınamadı: {e}"),
                locked_by: Vec::new(),
            }),
        },
    }
    (None, part)
}

/// `info`: önceden okunmuş (öznitelik, boyut); yoksa dosya açılmadan okunur.
fn delete_one_file(path: &str, info: Option<(u32, u64)>, res: &mut DeleteResult) {
    let (attrs, raw_size) = info
        .or_else(|| platform::attrs_and_size(path))
        .unwrap_or((0, 0));
    let size = if attrs
        & (platform::ATTR_REPARSE_POINT
            | platform::ATTR_RECALL_ON_DATA_ACCESS
            | platform::ATTR_OFFLINE)
        != 0
    {
        0
    } else {
        raw_size
    };
    platform::clear_readonly(path, attrs);
    match platform::delete_file(path) {
        Ok(()) => {
            res.deleted_files += 1;
            res.deleted_bytes += size;
        }
        Err(e) => res.failures.push(Failure {
            path: path.into(),
            reason: reason_for(&e),
            locked_by: Vec::new(),
        }),
    }
}

/// Klasörü içeriğiyle siler. Bağlantılar (junction/symlink) izlenmez; yalnızca bağlantının kendisi kaldırılır.
fn delete_tree(path: &str, res: &mut DeleteResult, depth: usize) {
    use rayon::prelude::*;
    let attrs = platform::file_attributes(path).unwrap_or(0);
    if attrs & platform::ATTR_REPARSE_POINT == 0 && depth < 4096 {
        match platform::list_dir(path) {
            Ok(entries) => {
                // Dosyalar ve alt klasörler paralel silinir: yüz binlerce dosyalı klasörlerde
                // sıralı silme dakikalar sürüyordu. Bağlantılar yine izlenmez (alt çağrı denetler).
                let part = entries
                    .par_iter()
                    .fold(DeleteResult::empty, |mut acc, e| {
                        let p = platform::join(path, &e.name);
                        if e.is_dir() {
                            delete_tree(&p, &mut acc, depth + 1);
                        } else {
                            delete_one_file(&p, Some((e.attributes, e.size)), &mut acc);
                        }
                        acc
                    })
                    .reduce(DeleteResult::empty, DeleteResult::merge);
                res.absorb(part);
            }
            Err(e) => {
                res.failures.push(Failure {
                    path: path.into(),
                    reason: reason_for(&e),
                    locked_by: Vec::new(),
                });
                return;
            }
        }
    }
    platform::clear_readonly(path, attrs);
    match platform::remove_dir(path) {
        Ok(()) => res.deleted_dirs += 1,
        Err(e) => res.failures.push(Failure {
            path: path.into(),
            reason: reason_for(&e),
            locked_by: Vec::new(),
        }),
    }
}

/// Günlükteki kayıtları en yeniden eskiye döndürür.
pub fn read_log(path: &PathBuf, limit: usize) -> Vec<serde_json::Value> {
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let mut v: Vec<serde_json::Value> = text
        .lines()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect();
    v.reverse();
    v.truncate(limit);
    v
}
