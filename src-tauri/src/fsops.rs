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

fn measure(path: &str, c: &mut Counts, depth: usize) {
    let Ok(entries) = platform::list_dir(path) else { return };
    for e in entries {
        let p = platform::join(path, &e.name);
        if e.is_dir() {
            c.dirs += 1;
            if e.is_reparse() {
                c.links += 1;
                continue;
            }
            if depth < 2048 {
                measure(&p, c, depth + 1);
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
}

impl DeleteFlow {
    pub fn new(protected: ProtectedSet, log_path: Option<PathBuf>) -> Self {
        DeleteFlow { plans: Mutex::new(HashMap::new()), protected, log_path }
    }

    /// 1. adım: silinecekleri ölçer, güvenlik denetimini yapar, özet ve onay jetonu döndürür.
    pub fn prepare(&self, items: Vec<DeleteRequestItem>, mode: DeleteMode) -> Result<DeleteSummary, FlowError> {
        let mut planned = Vec::new();
        let mut refused = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for it in items {
            let display = platform::display_path(&it.path);
            if !seen.insert(display.to_lowercase()) {
                continue;
            }
            if let Verdict::Refused(reason) = self.protected.check(&display) {
                refused.push(Refusal { path: display, reason });
                continue;
            }
            let Some(attrs) = platform::file_attributes(&display) else {
                refused.push(Refusal { path: display, reason: "Öğe artık mevcut değil.".into() });
                continue;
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
                let size = std::fs::metadata(platform::long_path(&display)).map(|m| m.len()).unwrap_or(0);
                if attrs & (platform::ATTR_RECALL_ON_DATA_ACCESS | platform::ATTR_OFFLINE) != 0 {
                    warnings.push("Dosya yalnızca bulutta; silinirse buluttan da silinebilir.".into());
                }
                (size, 1, 0)
            };
            if it.partial {
                warnings.push("Bu klasör taramada tam okunamamıştı; gösterilen boyut eksik olabilir.".into());
            }
            if attrs & platform::ATTR_SYSTEM != 0 {
                warnings.push("Sistem özniteliği taşıyor.".into());
            }
            planned.push(PlannedItem {
                path: display,
                is_dir,
                size,
                files,
                dirs,
                category: it.category,
                warnings,
                node: it.node,
                parent_node: it.parent_node,
            });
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
        plans.insert(token, Plan { summary: summary.clone(), created: Instant::now(), first_confirmed: false });
        Ok(summary)
    }

    fn recycle_item() -> Option<PlannedItem> {
        let (size, count) = platform::recycle_bin_info()?;
        Some(PlannedItem {
            path: crate::RECYCLE_BIN_PATH.into(),
            is_dir: false,
            size,
            files: count,
            dirs: 0,
            category: Some("recyclebin".into()),
            warnings: vec!["Geri Dönüşüm Kutusu'ndaki tüm öğeler (tüm sürücüler) kalıcı olarak silinir.".into()],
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
        self.plans.lock().insert(token, Plan { summary: summary.clone(), created: Instant::now(), first_confirmed: false });
        Ok(summary)
    }

    /// Var olan bir plana Geri Dönüşüm Kutusu'nu ekler.
    pub fn attach_recycle_bin(&self, summary: &mut DeleteSummary) -> Result<(), FlowError> {
        let Some(item) = Self::recycle_item() else { return Ok(()) };
        if item.files == 0 {
            return Ok(());
        }
        let mut plans = self.plans.lock();
        let plan = plans.get_mut(&summary.token).ok_or(FlowError::UnknownToken)?;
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
    pub fn execute(&self, token: &str, acknowledged_irreversible: bool) -> Result<DeleteResult, FlowError> {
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

        let drive = plan.summary.items.first().map(|i| i.path.chars().take(3).collect::<String>());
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
        for item in plan.summary.items {
            if item.path == crate::RECYCLE_BIN_PATH {
                match platform::empty_recycle_bin() {
                    Ok(()) => {
                        res.deleted_files += item.files;
                        res.deleted_bytes += item.size;
                        self.log(&item, &DeleteMode::Permanent, true);
                    }
                    Err(e) => {
                        // Zaten boşsa Windows hata döndürebilir
                        let empty_now = platform::recycle_bin_info().map(|(_, n)| n == 0).unwrap_or(false);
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
                        self.log(&item, &DeleteMode::Permanent, empty_now);
                    }
                }
                continue;
            }
            // Onay ile silme arasında yol değişmiş olabilir (ör. junction'a dönüştürülmüş): yeniden denetle.
            if let Verdict::Refused(reason) = self.protected.check(&item.path) {
                res.refused.push(Refusal { path: item.path.clone(), reason });
                continue;
            }
            let before_fail = res.failures.len();
            match plan.summary.mode {
                DeleteMode::Permanent => {
                    if item.is_dir {
                        delete_tree(&item.path, &mut res, 0);
                    } else {
                        delete_one_file(&item.path, &mut res);
                    }
                }
                DeleteMode::RecycleBin => match trash::delete(platform::display_path(&item.path)) {
                    Ok(()) => {
                        res.deleted_files += item.files;
                        res.deleted_dirs += item.dirs;
                        res.deleted_bytes += item.size;
                    }
                    Err(e) => res.failures.push(Failure {
                        path: item.path.clone(),
                        reason: format!("Çöp Kutusu'na taşınamadı: {e}"),
                        locked_by: Vec::new(),
                    }),
                },
            }
            let ok = res.failures.len() == before_fail;
            self.log(&item, &plan.summary.mode, ok);
            if ok {
                res.completed.push(item);
            }
        }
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

    fn log(&self, item: &PlannedItem, mode: &DeleteMode, ok: bool) {
        let Some(path) = &self.log_path else { return };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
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
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{entry}");
        }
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

fn delete_one_file(path: &str, res: &mut DeleteResult) {
    let attrs = platform::file_attributes(path).unwrap_or(0);
    let size = if attrs & (platform::ATTR_REPARSE_POINT | platform::ATTR_RECALL_ON_DATA_ACCESS | platform::ATTR_OFFLINE) != 0 {
        0
    } else {
        std::fs::metadata(platform::long_path(path)).map(|m| m.len()).unwrap_or(0)
    };
    platform::clear_readonly(path, attrs);
    match platform::delete_file(path) {
        Ok(()) => {
            res.deleted_files += 1;
            res.deleted_bytes += size;
        }
        Err(e) => res.failures.push(Failure { path: path.into(), reason: reason_for(&e), locked_by: Vec::new() }),
    }
}

/// Klasörü içeriğiyle siler. Bağlantılar (junction/symlink) izlenmez; yalnızca bağlantının kendisi kaldırılır.
fn delete_tree(path: &str, res: &mut DeleteResult, depth: usize) {
    let attrs = platform::file_attributes(path).unwrap_or(0);
    if attrs & platform::ATTR_REPARSE_POINT == 0 && depth < 4096 {
        match platform::list_dir(path) {
            Ok(entries) => {
                for e in entries {
                    let p = platform::join(path, &e.name);
                    if e.is_dir() {
                        delete_tree(&p, res, depth + 1);
                    } else {
                        delete_one_file(&p, res);
                    }
                }
            }
            Err(e) => {
                res.failures.push(Failure { path: path.into(), reason: reason_for(&e), locked_by: Vec::new() });
                return;
            }
        }
    }
    platform::clear_readonly(path, attrs);
    match platform::remove_dir(path) {
        Ok(()) => res.deleted_dirs += 1,
        Err(e) => res.failures.push(Failure { path: path.into(), reason: reason_for(&e), locked_by: Vec::new() }),
    }
}

/// Günlükteki kayıtları en yeniden eskiye döndürür.
pub fn read_log(path: &PathBuf, limit: usize) -> Vec<serde_json::Value> {
    let Ok(text) = std::fs::read_to_string(path) else { return Vec::new() };
    let mut v: Vec<serde_json::Value> = text.lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
    v.reverse();
    v.truncate(limit);
    v
}
