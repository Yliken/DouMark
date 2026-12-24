#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod export;
mod folders;
use serde::Serialize;
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

#[derive(Serialize)]
struct Opened {
    path: String,
    text: String,
}

fn replace_file(path: &Path, text: &str, expected: Option<&str>) -> io::Result<()> {
    let mut temp =
        tempfile::NamedTempFile::new_in(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
    temp.write_all(text.as_bytes())?;
    temp.as_file().sync_all()?;
    if let Some(previous) = expected {
        if fs::read(path).ok().as_deref() != Some(previous.as_bytes()) {
            return Err(io::Error::other(
                "磁盘文件已更改或移除；请另存副本，原文件未覆盖。",
            ));
        }
        temp.persist(path)?;
    } else {
        temp.persist_noclobber(path)?;
    }
    Ok(())
}
#[tauri::command]
async fn read_document(path: String) -> Result<Opened, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs::read_to_string(&path).map(|text| Opened { path, text })
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn pick_file() -> Result<Option<String>, String> {
    Ok(rfd::AsyncFileDialog::new()
        .add_filter("Markdown", &["md", "markdown", "mdown", "txt"])
        .pick_file()
        .await
        .map(|p| p.path().to_string_lossy().into_owned()))
}
#[tauri::command]
async fn save_document(
    path: Option<String>,
    text: String,
    expected: Option<String>,
) -> Result<Option<String>, String> {
    let (path, expected) = match path {
        Some(p) => (p, expected),
        None => {
            let Some(p) = rfd::AsyncFileDialog::new()
                .set_file_name("未命名.md")
                .save_file()
                .await
            else {
                return Ok(None);
            };
            let path = p.path().to_owned();
            if path.exists() {
                return Err("该文件已存在。请选用新文件名，或先打开该文件再保存。".into());
            }
            (path.to_string_lossy().into_owned(), None)
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        replace_file(Path::new(&path), &text, expected.as_deref()).map(|_| Some(path))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
use tauri::Manager;
fn journal(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("session-v1.json"))
}
#[tauri::command]
async fn read_session(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = journal(&app)?;
    tauri::async_runtime::spawn_blocking(move || match fs::read_to_string(path) {
        Ok(data) => Ok(Some(data)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn write_session(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let path = journal(&app)?;
    tauri::async_runtime::spawn_blocking(move || -> io::Result<()> {
        let dir = path.parent().unwrap();
        fs::create_dir_all(dir)?;
        let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
        tmp.write_all(data.as_bytes())?;
        tmp.as_file().sync_all()?;
        tmp.persist(path)?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
// Only raster images in the document's directory tree are eligible for preview.
#[tauri::command]
async fn read_picture(
    document: std::path::PathBuf,
    relative: std::path::PathBuf,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || -> io::Result<tauri::ipc::Response> {
        use std::io::Read;
        let root = document
            .canonicalize()?
            .parent()
            .ok_or(io::ErrorKind::InvalidInput)?
            .to_owned();
        let path = root.join(relative).canonicalize()?;
        if !path.starts_with(&root) {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        let mut bytes = Vec::new();
        fs::File::open(path)?
            .take(8 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)?;
        let raster = bytes.starts_with(b"\x89PNG\r\n\x1a\n")
            || bytes.starts_with(&[255, 216, 255])
            || bytes.starts_with(b"GIF87a")
            || bytes.starts_with(b"GIF89a")
            || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"));
        if !raster || bytes.len() > 8 * 1024 * 1024 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}
fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            export::export_document,
            folders::pick_folder,
            folders::list_folder,
            folders::create_entry,
            folders::find_documents,
            read_picture,
            read_document,
            pick_file,
            save_document,
            read_session,
            write_session
        ])
        .run(tauri::generate_context!())
        .expect("DouMark window");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn never_clobbers_changed_deleted_or_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("文.md");
        let original = "\u{feff}一\r\n二\n";
        replace_file(&path, original, None).unwrap();
        assert!(replace_file(&path, "x", None).is_err());
        fs::write(&path, "external").unwrap();
        assert!(replace_file(&path, "x", Some(original)).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"external");
        replace_file(&path, original, Some("external")).unwrap();
        assert_eq!(fs::read(&path).unwrap(), original.as_bytes());
        fs::remove_file(&path).unwrap();
        assert!(replace_file(&path, "x", Some(original)).is_err())
    }
}
