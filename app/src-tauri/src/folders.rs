use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
};
#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: PathBuf,
    dir: bool,
}
fn children(path: &Path) -> io::Result<Vec<Entry>> {
    let mut rows = Vec::new();
    for item in fs::read_dir(path)? {
        let item = item?;
        let kind = item.file_type()?;
        if kind.is_symlink() {
            continue;
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if item.metadata()?.file_attributes() & 0x400 != 0 {
                continue;
            }
        }
        let path = item.path();
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        if kind.is_dir()
            || (kind.is_file()
                && matches!(
                    path.extension()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase()
                        .as_str(),
                    "md" | "markdown" | "mdown" | "txt"
                ))
        {
            rows.push(Entry {
                dir: kind.is_dir(),
                path,
                name,
            })
        }
    }
    rows.sort_by_cached_key(|p| (!p.dir, p.name.to_lowercase()));
    Ok(rows)
}
#[tauri::command]
pub async fn pick_folder() -> Option<String> {
    rfd::AsyncFileDialog::new()
        .pick_folder()
        .await
        .map(|p| p.path().to_string_lossy().into_owned())
}
#[tauri::command]
pub async fn list_folder(path: PathBuf) -> Result<Vec<Entry>, String> {
    tauri::async_runtime::spawn_blocking(move || children(&path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn find_documents(path: PathBuf, query: String) -> Result<Vec<Entry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let needle = query.trim().to_lowercase();
        let mut hits = Vec::new();
        let mut dirs = vec![path];
        while let Some(dir) = dirs.pop() {
            for e in children(&dir).unwrap_or_default() {
                if e.dir {
                    dirs.push(e.path)
                } else if e.name.to_lowercase().contains(&needle) {
                    hits.push(e);
                    if hits.len() == 100 {
                        return hits;
                    }
                }
            }
        }
        hits
    })
    .await
    .map_err(|e| e.to_string())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lists_one_level_and_searches_only_text() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir(root.path().join("chapter")).unwrap();
        for f in ["readme.MD", "image.png", ".hidden.md", "chapter/nested.md"] {
            fs::write(root.path().join(f), "").unwrap()
        }
        let names = children(root.path())
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect::<Vec<_>>();
        assert_eq!(names, ["chapter", "readme.MD"]);
    }
}
