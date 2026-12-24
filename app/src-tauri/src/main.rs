#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod charset;
use charset::Charset;
mod export;
mod folders;
mod pictures;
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
    encoding: Charset,
}

fn replace_file(path: &Path, text: &[u8], expected: Option<&[u8]>) -> io::Result<()> {
    let mut temp =
        tempfile::NamedTempFile::new_in(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
    temp.write_all(text)?;
    temp.as_file().sync_all()?;
    if let Some(previous) = expected {
        if fs::read(path).ok().as_deref() != Some(previous) {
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
        let (encoding, text) = Charset::detect(&fs::read(&path)?)?;
        Ok::<_, io::Error>(Opened {
            path,
            text,
            encoding,
        })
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
    encoding: Option<Charset>,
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
        let enc = encoding.unwrap_or_default();
        let previous = expected.as_deref().map(|s| enc.encode(s)).transpose()?;
        replace_file(Path::new(&path), &enc.encode(&text)?, previous.as_deref()).map(|_| Some(path))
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
            .take((pictures::LIMIT + 1) as u64)
            .read_to_end(&mut bytes)?;
        if pictures::raster(&bytes).is_none() || bytes.len() > pictures::LIMIT {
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
            pictures::store_picture,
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
        replace_file(&path, original.as_bytes(), None).unwrap();
        assert!(replace_file(&path, b"x", None).is_err());
        fs::write(&path, "external").unwrap();
        assert!(replace_file(&path, b"x", Some(original.as_bytes())).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"external");
        replace_file(&path, original.as_bytes(), Some(b"external")).unwrap();
        assert_eq!(fs::read(&path).unwrap(), original.as_bytes());
        fs::remove_file(&path).unwrap();
        assert!(replace_file(&path, b"x", Some(original.as_bytes())).is_err())
    }
}
