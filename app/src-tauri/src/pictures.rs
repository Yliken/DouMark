use crate::folders::valid_name;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

pub const LIMIT: usize = 8 * 1024 * 1024;
pub fn raster(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(&[255, 216, 255]) {
        Some("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else {
        None
    }
}
fn save(document: &Path, folder: &str, name: &str, bytes: &[u8]) -> io::Result<String> {
    let ext = raster(bytes)
        .filter(|_| bytes.len() <= LIMIT)
        .ok_or_else(|| io::Error::other("仅支持 8 MiB 以内的 PNG、JPEG、GIF、WebP 图片"))?;
    let document = document.canonicalize()?;
    if !document.is_file() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let root = document.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut dir = root.to_owned();
    if !folder.is_empty() {
        let parts: Vec<_> = folder.split('/').collect();
        if !parts.iter().all(|p| valid_name(p)) {
            return Err(io::Error::other("图片目录必须是文档内的相对目录"));
        }
        for part in parts {
            dir.push(part);
            match fs::create_dir(&dir) {
                Ok(()) => {}
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                Err(e) => return Err(e),
            }
            dir = dir.canonicalize()?;
            if !dir.starts_with(root) || !dir.is_dir() {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
        }
    }
    let stem = Path::new(name)
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| valid_name(s) && s.len() <= 100)
        .unwrap_or("image");
    let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
    tmp.write_all(bytes)?;
    for n in 1..=10000 {
        let name = if n == 1 {
            format!("{stem}.{ext}")
        } else {
            format!("{stem}-{n}.{ext}")
        };
        match tmp.persist_noclobber(dir.join(&name)) {
            Ok(_) => {
                return Ok(if folder.is_empty() {
                    format!("./{name}")
                } else {
                    format!("./{folder}/{name}")
                })
            }
            Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => tmp = e.file,
            Err(e) => return Err(e.error),
        }
    }
    Err(io::Error::other("同名图片过多，请修改图片名称"))
}
#[tauri::command]
pub async fn store_picture(
    document: PathBuf,
    folder: String,
    name: String,
    data: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if data.len() > LIMIT.div_ceil(3) * 4 {
            return Err("图片超过 8 MiB".to_owned());
        }
        let bytes = STANDARD
            .decode(data)
            .map_err(|_| "无效图片数据".to_owned())?;
        save(&document, &folder, &name, &bytes).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stores_relative_rasters_and_never_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        let doc = tmp.path().join("旅行.md");
        fs::write(&doc, "原文").unwrap();
        let bytes = b"GIF89a123";
        for folder in ["旅行_image", "images", "", "正文/图"] {
            let rel = save(&doc, folder, "photo.png", bytes).unwrap();
            assert_eq!(fs::read(tmp.path().join(rel)).unwrap(), bytes);
            let rel = save(&doc, folder, "photo.png", b"GIF89a456").unwrap();
            assert!(rel.ends_with("photo-2.gif"));
        }
        for folder in [
            "../逃逸",
            "子目录/../外部",
            "C:/图",
            "bad\\path",
            "NUL",
            "/abs",
        ] {
            assert!(save(&doc, folder, "x", bytes).is_err());
        }
        assert!(save(&doc, "", "x.png", b"not an image").is_err());
        assert_eq!(fs::read_to_string(doc).unwrap(), "原文");
    }
}
