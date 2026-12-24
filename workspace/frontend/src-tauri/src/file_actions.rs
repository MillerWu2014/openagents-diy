use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

fn existing(path: &str) -> Result<PathBuf, String> {
    if !Path::new(path).is_absolute() {
        return Err("Expected an absolute file path".into());
    }
    fs::canonicalize(path).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn file_path(
    root: Option<String>,
    relative: Option<String>,
    file_id: Option<String>,
) -> Result<String, String> {
    if let Some(id) = file_id {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err("Invalid file ID".into());
        }
        let storage = std::env::var_os("FILE_STORAGE_PATH")
            .map(PathBuf::from)
            .unwrap_or_else(|| super::teams_root().join("files"));
        let mut matches = Vec::new();
        for entry in fs::read_dir(&storage).map_err(|e| e.to_string())? {
            let folder = entry.map_err(|e| e.to_string())?.path().join(&id);
            if !folder.is_dir() {
                continue;
            }
            for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
                let path = entry.map_err(|e| e.to_string())?.path();
                if path.is_file() {
                    matches.push(super::checked_path(
                        &storage.to_string_lossy(),
                        &path.to_string_lossy(),
                    )?);
                }
            }
        }
        if matches.len() != 1 {
            return Err("Local file not found or ambiguous".into());
        }
        return Ok(matches[0].to_string_lossy().into_owned());
    }
    let path = super::checked_path(
        &root.ok_or("Missing project directory")?,
        &relative.ok_or("Missing file path")?,
    )?;
    Ok(path.to_string_lossy().into_owned())
}
#[tauri::command]
pub fn cache_remote_file(file_id: String, name: String, data: Vec<u8>) -> Result<String, String> {
    if file_id.is_empty()
        || !file_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
        || name.is_empty()
        || name == "."
        || name == ".."
        || name.contains(['/', '\\'])
        || data.len() > 64 * 1024 * 1024
    {
        return Err("Invalid cached file".into());
    }
    let root = super::teams_root().join("file-cache");
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let folder = root.join(file_id);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let folder = super::checked_path(&root.to_string_lossy(), &folder.to_string_lossy())?;
    let path = folder.join(name);
    if path
        .symlink_metadata()
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Invalid cached file path".into());
    }
    fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}
#[tauri::command]
pub async fn copy_file_path(path: String) -> Result<(), String> {
    copy_text(existing(&path)?.to_string_lossy().into_owned()).await
}
#[tauri::command]
pub async fn copy_text(text: String) -> Result<(), String> {
    if text.len() > 10 * 1024 * 1024 {
        return Err("Clipboard text exceeds 10 MB".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Write;
        use std::process::Stdio;
        #[cfg(target_os = "macos")]
        let mut command = {
            let mut c = Command::new("/usr/bin/pbcopy");
            // A Finder-launched app has locale C. pbcopy then reads these UTF-8
            // bytes as MacRoman, so Chinese is stored as mojibake.
            c.env("LC_ALL", "en_US.UTF-8");
            c
        };
        #[cfg(target_os = "windows")]
        let mut command = { let mut c = Command::new("powershell.exe"); c.args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::InputEncoding = [System.Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())"]); c };
        #[cfg(target_os = "linux")]
        let mut command = if std::env::var_os("WAYLAND_DISPLAY").is_some() { Command::new("wl-copy") } else { let mut c = Command::new("xclip"); c.args(["-selection", "clipboard"]); c };
        let mut child = command.stdin(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e|e.to_string())?;
        child.stdin.take().ok_or("Clipboard input unavailable")?.write_all(text.as_bytes()).map_err(|e|e.to_string())?;
        let output = child.wait_with_output().map_err(|e|e.to_string())?;
        if output.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&output.stderr).into_owned()) }
    }).await.map_err(|e|e.to_string())?
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardImage {
    content_type: String,
    data_base64: String,
}

#[tauri::command]
pub async fn clipboard_image() -> Result<Option<ClipboardImage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            let script = r#"ObjC.import('AppKit'); function run() { var pb = $.NSPasteboard.generalPasteboard; var png = pb.dataForType('public.png'); if (png && !png.isNil()) return JSON.stringify({ contentType: 'image/png', dataBase64: ObjC.unwrap(png.base64EncodedStringWithOptions(0)) }); var jpeg = pb.dataForType('public.jpeg'); if (jpeg && !jpeg.isNil()) return JSON.stringify({ contentType: 'image/jpeg', dataBase64: ObjC.unwrap(jpeg.base64EncodedStringWithOptions(0)) }); var tiff = pb.dataForType('public.tiff'); if (tiff && !tiff.isNil()) { var rep = $.NSBitmapImageRep.imageRepWithData(tiff); if (rep && !rep.isNil()) { var out = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})); if (out && !out.isNil()) return JSON.stringify({ contentType: 'image/png', dataBase64: ObjC.unwrap(out.base64EncodedStringWithOptions(0)) }); } } return ''; }"#;
            let output = Command::new("/usr/bin/osascript")
                .args(["-l", "JavaScript", "-e", script])
                .output()
                .map_err(|e| e.to_string())?;
            if !output.status.success() {
                return Err(String::from_utf8_lossy(&output.stderr).into_owned());
            }
            let raw = String::from_utf8_lossy(&output.stdout);
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return Ok(None);
            }
            if trimmed.len() > 28 * 1024 * 1024 {
                return Err("Clipboard image exceeds 20 MB".into());
            }
            #[derive(serde::Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct RawImage {
                content_type: String,
                data_base64: String,
            }
            let img: RawImage = serde_json::from_str(trimmed).map_err(|e| e.to_string())?;
            Ok(Some(ClipboardImage {
                content_type: img.content_type,
                data_base64: img.data_base64,
            }))
        }
        #[cfg(target_os = "windows")]
        {
            let script = "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $img = [System.Windows.Forms.Clipboard]::GetImage(); if ($null -ne $img) { $ms = New-Object System.IO.MemoryStream; $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); [Convert]::ToBase64String($ms.ToArray()) }";
            let output = Command::new("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", script])
                .output()
                .map_err(|e| e.to_string())?;
            if !output.status.success() {
                return Ok(None);
            }
            let b64 = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if b64.is_empty() {
                return Ok(None);
            }
            if b64.len() > 28 * 1024 * 1024 {
                return Err("Clipboard image exceeds 20 MB".into());
            }
            Ok(Some(ClipboardImage {
                content_type: "image/png".into(),
                data_base64: b64,
            }))
        }
        #[cfg(target_os = "linux")]
        {
            Ok(None)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct FileApplication {
    name: String,
    path: String,
}
#[tauri::command]
pub async fn file_applications(path: String) -> Result<Vec<FileApplication>, String> {
    let path = existing(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            let script = r#"ObjC.import('AppKit'); function run(args) { const urls = $.NSWorkspace.sharedWorkspace.URLsForApplicationsToOpenURL($.NSURL.fileURLWithPath(args[0])); const result = []; for(let i=0; i<urls.count; i++) { const path=ObjC.unwrap(urls.objectAtIndex(i).path); result.push({name:ObjC.unwrap($.NSFileManager.defaultManager.displayNameAtPath(path)),path:path}); } return JSON.stringify(result); }"#;
            let output = Command::new("/usr/bin/osascript").args(["-l", "JavaScript", "-e", script, "--"]).arg(path).output().map_err(|e| e.to_string())?;
            if !output.status.success() { return Err(String::from_utf8_lossy(&output.stderr).into_owned()); }
            #[derive(serde::Deserialize)] struct App { name: String, path: String }
            let apps: Vec<App> = serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
            Ok(apps.into_iter().map(|a| FileApplication{name:a.name,path:a.path}).collect())
        }
        #[cfg(not(target_os = "macos"))]
        { let _ = path; Ok(Vec::new()) }
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn system_file_action(
    path: String,
    action: String,
    application: Option<String>,
) -> Result<(), String> {
    let path = existing(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut command;
        #[cfg(target_os = "macos")]
        {
            command = Command::new("/usr/bin/open");
            match action.as_str() {
                "reveal" => {
                    command.arg("-R");
                }
                "open_with" => {
                    let app = existing(&application.ok_or("Missing application")?)?;
                    if app.extension().and_then(|s| s.to_str()) != Some("app") {
                        return Err("Choose an application bundle".into());
                    }
                    command.arg("-a").arg(app);
                }
                "open" => {}
                _ => return Err("Unknown file action".into()),
            }
            command.arg(path);
        }
        #[cfg(target_os = "windows")]
        {
            let _ = application;
            command = match action.as_str() {
                "reveal" => {
                    let mut c = Command::new("explorer.exe");
                    c.arg(format!("/select,{}", path.display()));
                    c
                }
                "open_with" => {
                    let mut c = Command::new("OpenWith.exe");
                    c.arg(&path);
                    c
                }
                "open" => {
                    let mut c = Command::new("explorer.exe");
                    c.arg(&path);
                    c
                }
                _ => return Err("Unknown file action".into()),
            };
        }
        #[cfg(target_os = "linux")]
        {
            command = match action.as_str() {
                "open_with" => Command::new(existing(&application.ok_or("Missing application")?)?),
                "open" | "reveal" => Command::new("xdg-open"),
                _ => return Err("Unknown file action".into()),
            };
            command.arg(if action == "reveal" {
                path.parent().ok_or("Missing parent directory")?
            } else {
                &path
            });
        }
        let output = command.output().map_err(|e| e.to_string())?;
        if output.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&output.stderr).into_owned())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn file_actions_resolve_real_paths_and_reject_escapes() {
        let base = std::env::temp_dir().join(format!("teams-menu-{}", std::process::id()));
        let root = base.join("project");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("a b 中文.md"), "# document").unwrap();
        fs::write(base.join("outside.md"), "outside").unwrap();
        let resolved = file_path(
            Some(root.to_string_lossy().into_owned()),
            Some("a b 中文.md".into()),
            None,
        )
        .unwrap();
        assert_eq!(
            PathBuf::from(resolved),
            fs::canonicalize(root.join("a b 中文.md")).unwrap()
        );
        assert!(file_path(
            Some(root.to_string_lossy().into_owned()),
            Some("../outside.md".into()),
            None
        )
        .is_err());
        assert!(file_path(None, None, Some("../escape".into())).is_err());
        assert!(cache_remote_file("valid-id".into(), "../bad.md".into(), vec![]).is_err());
        assert!(existing("relative.md").is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
