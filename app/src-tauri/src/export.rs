use serde::Deserialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Pdf,
    Html,
}
impl Format {
    fn extension(&self) -> &'static str {
        match self {
            Self::Pdf => "pdf",
            Self::Html => "html",
        }
    }
}

fn validate_target(path: &Path, format: &Format, source: Option<&Path>) -> Result<(), String> {
    if !path
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case(format.extension()))
    {
        return Err(format!("请选择 .{} 文件名。", format.extension()));
    }
    if let (Ok(dest), Some(original)) = (
        path.canonicalize(),
        source.and_then(|p| p.canonicalize().ok()),
    ) {
        if dest == original {
            return Err("导出不能替换当前稿纸。".into());
        }
    }
    Ok(())
}

#[cfg(windows)]
async fn print_pdf(window: tauri::WebviewWindow, path: &Path) -> Result<(), String> {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::ICoreWebView2_7, PrintToPdfCompletedHandler,
    };
    use windows_core::{Interface, HSTRING};
    let path = HSTRING::from(path.as_os_str());
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    window
        .with_webview(move |view| {
            let done = tx.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, success| {
                let outcome = result.map_err(|e| e.to_string()).and_then(|()| {
                    if success {
                        Ok(())
                    } else {
                        Err("WebView2 未能生成 PDF。".into())
                    }
                });
                let _ = done.try_send(outcome);
                Ok(())
            }));
            // COM objects stay on the WebView UI thread; only the completion result crosses threads.
            let start = unsafe {
                view.controller()
                    .CoreWebView2()
                    .and_then(|v| v.cast::<ICoreWebView2_7>())
                    .and_then(|v| v.PrintToPdf(&path, None, &handler))
            };
            if let Err(e) = start {
                let _ = tx.try_send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or("PDF 导出已中断。")?
}
#[cfg(not(windows))]
async fn print_pdf(_: tauri::WebviewWindow, _: &Path) -> Result<(), String> {
    Err("请通过系统打印对话框保存为 PDF。".into())
}

#[tauri::command]
pub async fn export_document(
    window: tauri::WebviewWindow,
    format: Format,
    name: String,
    source_path: Option<PathBuf>,
    html: Option<String>,
) -> Result<(), String> {
    let ext = format.extension();
    let name = Path::new(&name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("稿纸");
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title(format!("导出为 {}", ext.to_uppercase()))
        .set_file_name(format!("{name}.{ext}"))
        .add_filter(ext.to_uppercase(), &[ext])
        .save_file()
        .await
    else {
        return Ok(());
    };
    let dest = file.path();
    validate_target(dest, &format, source_path.as_deref())?;
    // Publish only a completed file; a failed renderer must not truncate a previous export.
    let dir =
        tempfile::tempdir_in(dest.parent().ok_or("无效导出路径")?).map_err(|e| e.to_string())?;
    let staged = dir.path().join(format!("export.{ext}"));
    match format {
        Format::Pdf => print_pdf(window, &staged).await?,
        Format::Html => {
            fs::write(&staged, html.ok_or("缺少 HTML 内容")?).map_err(|e| e.to_string())?
        }
    }
    fs::rename(staged, dest).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn export_requires_matching_extension_and_never_replaces_source() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("稿.html");
        fs::write(&doc, "original").unwrap();
        assert!(validate_target(&doc, &Format::Pdf, None).is_err());
        assert!(validate_target(&doc, &Format::Html, Some(&doc)).is_err());
        assert!(validate_target(&dir.path().join("稿.PDF"), &Format::Pdf, Some(&doc)).is_ok());
    }
}
