//! Win32 sarmalayıcıları. Tüm `unsafe` kod bu modülde toplanır.

use std::ffi::OsString;
use std::os::windows::ffi::{OsStrExt, OsStringExt};

use windows::Win32::Foundation::{CloseHandle, HANDLE, MAX_PATH};
use windows::Win32::Storage::FileSystem::*;
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::IO::DeviceIoControl;
use windows::Win32::System::Ioctl::{
    DEVICE_SEEK_PENALTY_DESCRIPTOR, IOCTL_STORAGE_QUERY_PROPERTY, PropertyStandardQuery,
    STORAGE_PROPERTY_QUERY, StorageDeviceSeekPenaltyProperty,
};
use windows::Win32::System::RestartManager::*;
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::Shell::{
    SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND, SHEmptyRecycleBinW, SHQUERYRBINFO,
    SHQueryRecycleBinW,
};
use windows::core::{PCWSTR, PWSTR};

pub const ATTR_READONLY: u32 = 0x1;
pub const ATTR_HIDDEN: u32 = 0x2;
pub const ATTR_SYSTEM: u32 = 0x4;
pub const ATTR_DIRECTORY: u32 = 0x10;
pub const ATTR_REPARSE_POINT: u32 = 0x400;
pub const ATTR_OFFLINE: u32 = 0x1000;
pub const ATTR_RECALL_ON_OPEN: u32 = 0x40000;
pub const ATTR_RECALL_ON_DATA_ACCESS: u32 = 0x400000;

pub const TAG_MOUNT_POINT: u32 = 0xA000_0003;
pub const TAG_SYMLINK: u32 = 0xA000_000C;
pub const TAG_APPEXECLINK: u32 = 0x8000_001B;

/// Reparse etiketinin "ad yerine geçen" (başka bir yeri gösteren) türden olup olmadığı.
/// Bu tür etiketler (junction, symlink, mount point, WSL bağlantıları) asla izlenmez.
pub fn is_name_surrogate(tag: u32) -> bool {
    tag & 0x2000_0000 != 0
}

/// Bulut sağlayıcı (OneDrive vb.) etiketi: IO_REPARSE_TAG_CLOUD_* = 0x9000xx1A
pub fn is_cloud_tag(tag: u32) -> bool {
    tag & 0xFFFF_0FFF == 0x9000_001A
}

pub fn wide(s: &str) -> Vec<u16> {
    std::ffi::OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn from_wide(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    OsString::from_wide(&buf[..len])
        .to_string_lossy()
        .into_owned()
}

/// Kullanıcıya gösterilecek yol: `\\?\` ve `\\?\UNC\` önekleri kaldırılır.
pub fn display_path(p: &str) -> String {
    if let Some(rest) = p.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = p.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        p.to_string()
    }
}

/// Uzun yol desteği için `\\?\` önekli mutlak yol.
pub fn long_path(p: &str) -> String {
    if p.starts_with(r"\\?\") {
        p.to_string()
    } else if let Some(rest) = p.strip_prefix(r"\\") {
        format!(r"\\?\UNC\{rest}")
    } else {
        format!(r"\\?\{p}")
    }
}

pub fn join(parent: &str, name: &str) -> String {
    if parent.ends_with('\\') {
        format!("{parent}{name}")
    } else {
        format!("{parent}\\{name}")
    }
}

/// FILETIME (100 ns, 1601) → Unix milisaniye
pub fn filetime_to_ms(ft: i64) -> i64 {
    if ft <= 0 {
        0
    } else {
        (ft - 116_444_736_000_000_000) / 10_000
    }
}

#[derive(Debug, Clone)]
pub struct DirEntry {
    pub name: String,
    pub attributes: u32,
    pub size: u64,
    pub mtime: i64,
    pub file_id: u64,
    /// Reparse noktalarında etiket (bilinmiyorsa 0)
    pub reparse_tag: u32,
}

impl DirEntry {
    pub fn is_dir(&self) -> bool {
        self.attributes & ATTR_DIRECTORY != 0
    }
    pub fn is_reparse(&self) -> bool {
        self.attributes & ATTR_REPARSE_POINT != 0
    }
    pub fn is_cloud_only(&self) -> bool {
        self.attributes & (ATTR_RECALL_ON_DATA_ACCESS | ATTR_OFFLINE | ATTR_RECALL_ON_OPEN) != 0
    }
}

pub struct Handle(pub HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

pub fn open_dir(path: &str) -> windows::core::Result<Handle> {
    let w = wide(&long_path(path));
    let h = unsafe {
        CreateFileW(
            PCWSTR(w.as_ptr()),
            FILE_LIST_DIRECTORY.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            None,
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS,
            None,
        )?
    };
    Ok(Handle(h))
}

/// (birim seri no, 64-bit dosya kimliği) — açık bir tanıtıcıdan.
pub fn handle_identity(h: &Handle) -> Option<(u32, u64)> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe { GetFileInformationByHandle(h.0, &mut info).ok()? };
    Some((
        info.dwVolumeSerialNumber,
        ((info.nFileIndexHigh as u64) << 32) | info.nFileIndexLow as u64,
    ))
}

pub fn path_identity(path: &str) -> Option<(u32, u64)> {
    let h = open_dir(path).ok()?;
    handle_identity(&h)
}

/// Bir klasörün doğrudan içeriğini dosya kimlikleriyle listeler.
/// `FileIdBothDirectoryInfo` sınıfı, `FindFirstFile` ile aynı maliyette 64-bit dosya kimliği verir.
pub fn list_dir(path: &str) -> windows::core::Result<Vec<DirEntry>> {
    let h = open_dir(path)?;
    let mut out = Vec::new();
    // 8 bayt hizalı 64 KB tampon
    let mut buf: Vec<u64> = vec![0; 64 * 1024 / 8];
    let mut first = true;
    loop {
        let class = if first {
            FileIdBothDirectoryRestartInfo
        } else {
            FileIdBothDirectoryInfo
        };
        first = false;
        let r = unsafe {
            GetFileInformationByHandleEx(
                h.0,
                class,
                buf.as_mut_ptr() as *mut _,
                (buf.len() * 8) as u32,
            )
        };
        if let Err(e) = r {
            // ERROR_NO_MORE_FILES (18) → bitti
            if e.code().0 as u32 == 0x8007_0012 {
                break;
            }
            return Err(e);
        }
        let base = buf.as_ptr() as *const u8;
        let mut off = 0usize;
        loop {
            unsafe {
                let p = base.add(off);
                let next = std::ptr::read_unaligned(p as *const u32) as usize;
                let last_write = std::ptr::read_unaligned(p.add(24) as *const i64);
                let eof = std::ptr::read_unaligned(p.add(40) as *const i64);
                let attrs = std::ptr::read_unaligned(p.add(56) as *const u32);
                let name_len = std::ptr::read_unaligned(p.add(60) as *const u32) as usize;
                let ea = std::ptr::read_unaligned(p.add(64) as *const u32);
                let file_id = std::ptr::read_unaligned(p.add(96) as *const i64) as u64;
                let name_ptr = p.add(104) as *const u16;
                let mut name_buf = vec![0u16; name_len / 2];
                std::ptr::copy_nonoverlapping(
                    name_ptr as *const u8,
                    name_buf.as_mut_ptr() as *mut u8,
                    name_len,
                );
                let name = OsString::from_wide(&name_buf)
                    .to_string_lossy()
                    .into_owned();
                if name != "." && name != ".." {
                    out.push(DirEntry {
                        name,
                        attributes: attrs,
                        size: eof.max(0) as u64,
                        mtime: filetime_to_ms(last_write),
                        file_id,
                        reparse_tag: if attrs & ATTR_REPARSE_POINT != 0 {
                            ea
                        } else {
                            0
                        },
                    });
                }
                if next == 0 {
                    break;
                }
                off += next;
            }
        }
    }
    Ok(out)
}

/// Reparse etiketini FindFirstFileW ile sorgular (WIN32_FIND_DATAW.dwReserved0).
pub fn query_reparse_tag(path: &str) -> Option<u32> {
    let w = wide(&long_path(path));
    let mut data = WIN32_FIND_DATAW::default();
    let h = unsafe { FindFirstFileW(PCWSTR(w.as_ptr()), &mut data).ok()? };
    unsafe {
        let _ = FindClose(h);
    }
    if data.dwFileAttributes & ATTR_REPARSE_POINT != 0 {
        Some(data.dwReserved0)
    } else {
        None
    }
}

pub fn file_attributes(path: &str) -> Option<u32> {
    let w = wide(&long_path(path));
    let a = unsafe { GetFileAttributesW(PCWSTR(w.as_ptr())) };
    if a == u32::MAX { None } else { Some(a) }
}

/// Öznitelikleri ve boyutu dosyayı açmadan tek çağrıda okur (GetFileAttributesExW).
/// Dosyayı açmamak önemlidir: her açılış virüs tarayıcısının taramasını tetikleyebilir.
pub fn attrs_and_size(path: &str) -> Option<(u32, u64)> {
    let w = wide(&long_path(path));
    let mut data = WIN32_FILE_ATTRIBUTE_DATA::default();
    unsafe {
        GetFileAttributesExW(
            PCWSTR(w.as_ptr()),
            GetFileExInfoStandard,
            &mut data as *mut _ as *mut core::ffi::c_void,
        )
    }
    .ok()?;
    Some((
        data.dwFileAttributes,
        ((data.nFileSizeHigh as u64) << 32) | data.nFileSizeLow as u64,
    ))
}

pub fn clear_readonly(path: &str, attrs: u32) {
    if attrs & ATTR_READONLY != 0 {
        let w = wide(&long_path(path));
        unsafe {
            let _ = SetFileAttributesW(
                PCWSTR(w.as_ptr()),
                FILE_FLAGS_AND_ATTRIBUTES(attrs & !ATTR_READONLY),
            );
        }
    }
}

pub fn delete_file(path: &str) -> windows::core::Result<()> {
    let w = wide(&long_path(path));
    unsafe { DeleteFileW(PCWSTR(w.as_ptr())) }
}

/// Boş klasörü ya da bir junction/symlink'in KENDİSİNİ siler (hedefini değil).
pub fn remove_dir(path: &str) -> windows::core::Result<()> {
    let w = wide(&long_path(path));
    unsafe { RemoveDirectoryW(PCWSTR(w.as_ptr())) }
}

// ---------------------------------------------------------------- sürücüler

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub root: String,
    pub label: String,
    pub file_system: String,
    pub kind: String,
    pub total: u64,
    pub free: u64,
    pub ssd: Option<bool>,
}

pub fn list_drives() -> Vec<DriveInfo> {
    let mut buf = vec![0u16; 512];
    let n = unsafe { GetLogicalDriveStringsW(Some(&mut buf)) } as usize;
    let mut out = Vec::new();
    for root in buf[..n.min(buf.len())]
        .split(|&c| c == 0)
        .filter(|s| !s.is_empty())
    {
        let root_s = String::from_utf16_lossy(root);
        let w = wide(&root_s);
        let dtype = unsafe { GetDriveTypeW(PCWSTR(w.as_ptr())) };
        let kind = match dtype {
            2 => "removable",
            3 => "fixed",
            4 => "network",
            5 => "cdrom",
            6 => "ramdisk",
            _ => "unknown",
        };
        if dtype == 5 || dtype < 2 {
            continue;
        }
        let (mut free, mut total) = (0u64, 0u64);
        if unsafe {
            GetDiskFreeSpaceExW(PCWSTR(w.as_ptr()), Some(&mut free), Some(&mut total), None)
        }
        .is_err()
        {
            continue;
        }
        let mut label = vec![0u16; MAX_PATH as usize + 1];
        let mut fs = vec![0u16; MAX_PATH as usize + 1];
        let _ = unsafe {
            GetVolumeInformationW(
                PCWSTR(w.as_ptr()),
                Some(&mut label),
                None,
                None,
                None,
                Some(&mut fs),
            )
        };
        let letter = root_s.trim_end_matches('\\').to_string();
        out.push(DriveInfo {
            root: root_s.clone(),
            label: from_wide(&label),
            file_system: from_wide(&fs),
            kind: kind.into(),
            total,
            free,
            ssd: if dtype == 3 {
                seek_penalty(&letter).map(|p| !p)
            } else {
                None
            },
        });
    }
    out
}

/// true = döner disk (HDD). Yönetici gerektirmez (erişim hakkı 0 ile açılır).
fn seek_penalty(letter: &str) -> Option<bool> {
    let dev = wide(&format!(r"\\.\{letter}"));
    let h = unsafe {
        CreateFileW(
            PCWSTR(dev.as_ptr()),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            None,
            OPEN_EXISTING,
            FILE_FLAGS_AND_ATTRIBUTES(0),
            None,
        )
        .ok()?
    };
    let h = Handle(h);
    let query = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceSeekPenaltyProperty,
        QueryType: PropertyStandardQuery,
        ..Default::default()
    };
    let mut desc = DEVICE_SEEK_PENALTY_DESCRIPTOR::default();
    let mut ret = 0u32;
    unsafe {
        DeviceIoControl(
            h.0,
            IOCTL_STORAGE_QUERY_PROPERTY,
            Some(&query as *const _ as *const _),
            std::mem::size_of::<STORAGE_PROPERTY_QUERY>() as u32,
            Some(&mut desc as *mut _ as *mut _),
            std::mem::size_of::<DEVICE_SEEK_PENALTY_DESCRIPTOR>() as u32,
            Some(&mut ret),
            None,
        )
        .ok()?;
    }
    Some(desc.IncursSeekPenalty)
}

pub fn free_space(path: &str) -> Option<u64> {
    let w = wide(path);
    let mut free = 0u64;
    unsafe { GetDiskFreeSpaceExW(PCWSTR(w.as_ptr()), Some(&mut free), None, None).ok()? };
    Some(free)
}

// ---------------------------------------------------------------- Geri Dönüşüm Kutusu

pub fn recycle_bin_info() -> Option<(u64, u64)> {
    let mut info = SHQUERYRBINFO {
        cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
        ..Default::default()
    };
    unsafe { SHQueryRecycleBinW(PCWSTR::null(), &mut info).ok()? };
    Some((info.i64Size.max(0) as u64, info.i64NumItems.max(0) as u64))
}

/// Tüm sürücülerdeki Geri Dönüşüm Kutusu'nu boşaltır. Yalnızca kullanıcının iki onayından sonra çağrılır.
pub fn empty_recycle_bin() -> windows::core::Result<()> {
    unsafe {
        SHEmptyRecycleBinW(
            None,
            PCWSTR::null(),
            SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
        )
    }
}

// ---------------------------------------------------------------- süreçler

#[derive(Debug, Clone)]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    pub path: Option<String>,
}

pub fn list_processes(with_paths: bool) -> Vec<ProcessInfo> {
    let mut out = Vec::new();
    let Ok(snap) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return out;
    };
    let snap = Handle(snap);
    let mut e = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    if unsafe { Process32FirstW(snap.0, &mut e) }.is_err() {
        return out;
    }
    loop {
        let name = from_wide(&e.szExeFile);
        let path = if with_paths {
            process_path(e.th32ProcessID)
        } else {
            None
        };
        out.push(ProcessInfo {
            pid: e.th32ProcessID,
            name,
            path,
        });
        if unsafe { Process32NextW(snap.0, &mut e) }.is_err() {
            break;
        }
    }
    out
}

fn process_path(pid: u32) -> Option<String> {
    if pid == 0 {
        return None;
    }
    let h = Handle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()? });
    let mut buf = vec![0u16; 32768];
    let mut len = buf.len() as u32;
    unsafe {
        QueryFullProcessImageNameW(h.0, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len)
            .ok()?
    };
    Some(String::from_utf16_lossy(&buf[..len as usize]))
}

/// Restart Manager ile verilen dosyaları açık tutan programların adlarını döndürür.
pub fn locking_processes(paths: &[String]) -> Vec<String> {
    let mut names = Vec::new();
    if paths.is_empty() {
        return names;
    }
    unsafe {
        let mut session = 0u32;
        let mut key = [0u16; 64];
        if RmStartSession(&mut session, None, PWSTR(key.as_mut_ptr())).0 != 0 {
            return names;
        }
        let wides: Vec<Vec<u16>> = paths.iter().map(|p| wide(p)).collect();
        let ptrs: Vec<PCWSTR> = wides.iter().map(|w| PCWSTR(w.as_ptr())).collect();
        if RmRegisterResources(session, Some(&ptrs), None, None).0 == 0 {
            let mut needed = 0u32;
            let mut count = 0u32;
            let mut reasons = 0u32;
            let _ = RmGetList(session, &mut needed, &mut count, None, &mut reasons);
            if needed > 0 {
                let mut infos = vec![RM_PROCESS_INFO::default(); needed as usize];
                count = needed;
                if RmGetList(
                    session,
                    &mut needed,
                    &mut count,
                    Some(infos.as_mut_ptr()),
                    &mut reasons,
                )
                .0 == 0
                {
                    for info in &infos[..count as usize] {
                        let n = from_wide(&info.strAppName);
                        if !n.is_empty() && !names.contains(&n) {
                            names.push(n);
                        }
                    }
                }
            }
        }
        let _ = RmEndSession(session);
    }
    names
}

pub fn is_elevated() -> bool {
    unsafe { windows::Win32::UI::Shell::IsUserAnAdmin().as_bool() }
}

/// Uygulamayı yönetici olarak yeniden başlatır (UAC penceresi kullanıcının onayına kalır).
pub fn relaunch_as_admin() -> bool {
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let exe_w = wide(&exe.to_string_lossy());
    let verb = wide("runas");
    let r = unsafe {
        windows::Win32::UI::Shell::ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(exe_w.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL,
        )
    };
    r.0 as usize > 32
}

/// Klasör menüsü açıkça Dosya Gezgini'ni ister. "open" fiili başka bir
/// dosya yöneticisine kayıtlı olabileceğinden yalnız dosyalarda kullanılır.
pub fn shell_open(path: &str) -> bool {
    if std::path::Path::new(&long_path(path)).is_dir() {
        return std::process::Command::new("explorer.exe")
            .arg(display_path(path))
            .spawn()
            .is_ok();
    }
    let p = wide(&display_path(path));
    let verb = wide("open");
    let r = unsafe {
        windows::Win32::UI::Shell::ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(p.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL,
        )
    };
    r.0 as usize > 32
}

/// Gezgin'de öğeyi seçili olarak gösterir.
pub fn reveal_in_explorer(path: &str) -> bool {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", display_path(path)))
        .spawn()
        .is_ok()
}

/// Kanonik (son) yol: subst sürücüleri, junction'lar, 8.3 kısa adlar çözülür.
pub fn canonical(path: &str) -> Option<String> {
    let p = std::fs::canonicalize(long_path(path)).ok()?;
    Some(display_path(&p.to_string_lossy()))
}
