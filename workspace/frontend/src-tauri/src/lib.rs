mod file_actions;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, State};

#[derive(Default)]
struct Services {
    api: Option<Child>,
    connector: Option<Child>,
}
#[derive(Default)]
struct Runtime {
    bridge_tasks: Mutex<Vec<u32>>,
    services: Mutex<Services>,
    preferences: Mutex<Preferences>,
}
#[derive(Default, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Preferences {
    minimize_to_tray: bool,
    #[serde(default)]
    language: String,
}
fn home() -> PathBuf {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(PathBuf::from)
        .expect("User home directory is required")
}
fn source(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let path = match name {
            "backend" => root.join("workspace/backend"),
            "agent-connector" => root.join("packages/agent-connector"),
            _ => root.join(name),
        };
        if path.exists() {
            return Ok(path);
        }
    }
    let path = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join(name);
    if path.exists() {
        Ok(path)
    } else {
        Err(format!("Missing bundled runtime: {name}"))
    }
}
fn binary(name: &str, override_key: &str) -> PathBuf {
    if let Some(path) = std::env::var_os(override_key) {
        return path.into();
    }
    for dir in [
        teams_root().join("nodejs/bin"),
        teams_root().join("nodejs"),
        home().join("miniconda3/bin"),
        home().join("anaconda3/bin"),
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
    ] {
        let path = dir.join(name);
        if path.exists() {
            return path;
        }
        if cfg!(windows) {
            let executable = dir.join(format!("{name}.exe"));
            if executable.exists() {
                return executable;
            }
        }
    }
    // Bootstrap migration with the old portable Node only before migration completes.
    if name == "node" && !teams_root().join(".teams-migration-v1.json").exists() {
        for dir in [
            home().join(".openagents/nodejs/bin"),
            home().join(".openagents/nodejs"),
        ] {
            let path = dir.join(if cfg!(windows) { "node.exe" } else { "node" });
            if path.exists() {
                return path;
            }
        }
    }
    name.into()
}
fn version_parts(text: &str) -> Option<(u32, u32)> {
    let start = text.find(|c: char| c.is_ascii_digit())?;
    let mut nums = text[start..]
        .split(|c: char| !c.is_ascii_digit())
        .filter(|part| !part.is_empty());
    let major = nums.next()?.parse().ok()?;
    let minor = nums.next()?.parse().ok()?;
    Some((major, minor))
}
fn tool_version(path: &Path) -> Option<(u32, u32)> {
    let output = Command::new(path)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    version_parts(&text)
}
fn command_works(path: &Path) -> bool {
    Command::new(path)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}
fn macos_clt_missing() -> bool {
    if !cfg!(target_os = "macos") {
        return false;
    }
    // `--version` still works when the tools are absent. `-p` does not,
    // and calling the python3 stub then opens an install dialog.
    !Command::new("/usr/bin/xcode-select")
        .arg("-p")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}
fn runtime_binary(name: &str, override_key: &str) -> Option<PathBuf> {
    let path = binary(name, override_key);
    // macOS ships a python3 stub that opens the Command Line Tools dialog.
    if name == "python3" && macos_clt_missing() && !path.is_absolute() {
        return None;
    }
    if path.is_file() || (!path.is_absolute() && command_works(&path)) {
        Some(path)
    } else {
        None
    }
}
fn managed_python() -> PathBuf {
    let root = teams_root().join("runtime/venv");
    if cfg!(windows) {
        root.join("Scripts/python.exe")
    } else {
        root.join("bin/python3")
    }
}
fn python_version_ok(path: &Path) -> bool {
    tool_version(path)
        .map(|(major, minor)| major > 3 || (major == 3 && minor >= 12))
        .unwrap_or(false)
}
fn python_imports(path: &Path) -> bool {
    Command::new(path)
        .args(["-c", "import uvicorn, fastapi, sqlalchemy"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}
fn system_python() -> Option<PathBuf> {
    runtime_binary("python3", "OPENAGENTS_PYTHON").filter(|path| python_version_ok(path))
}
fn launch_python() -> PathBuf {
    let managed = managed_python();
    if managed.is_file() && python_imports(&managed) {
        return managed;
    }
    if let Some(path) = system_python() {
        if python_imports(&path) {
            return path;
        }
    }
    if managed.is_file() && python_version_ok(&managed) {
        return managed;
    }
    system_python().unwrap_or_else(|| binary("python3", "OPENAGENTS_PYTHON"))
}
fn output_tail(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim();
    let count = text.chars().count();
    if count <= 500 {
        text.to_string()
    } else {
        text.chars().skip(count - 500).collect()
    }
}
fn open_https(url: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(url).status();
    #[cfg(target_os = "windows")]
    let status = Command::new("cmd").args(["/C", "start", "", url]).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = Command::new("xdg-open").arg(url).status();
    if status.map_err(|e| format!("无法打开下载页面：{e}"))?.success() {
        Ok(())
    } else {
        Err("无法打开下载页面".into())
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeReport {
    node: bool,
    python: bool,
    python_ready: bool,
}
fn runtime_report() -> RuntimeReport {
    let node = runtime_binary("node", "OPENAGENTS_NODE")
        .and_then(|path| tool_version(&path))
        .map(|(major, _)| major >= 18)
        .unwrap_or(false);
    let managed = managed_python();
    let system = system_python();
    let python_ready = (managed.is_file() && python_imports(&managed))
        || system.as_ref().is_some_and(|path| python_imports(path));
    let python = system.is_some() || (managed.is_file() && python_version_ok(&managed));
    RuntimeReport {
        node,
        python,
        python_ready,
    }
}
#[tauri::command]
fn runtime_status() -> RuntimeReport {
    runtime_report()
}
#[tauri::command]
fn open_runtime_install(target: String) -> Result<(), String> {
    let url = match target.as_str() {
        "node" => "https://nodejs.org/en/download",
        "python" => "https://www.python.org/downloads/",
        _ => return Err("未知的运行环境".into()),
    };
    open_https(url)
}
fn prepare_python_inner(app: &tauri::AppHandle) -> Result<(), String> {
    let base = runtime_binary("python3", "OPENAGENTS_PYTHON")
        .filter(|path| python_version_ok(path))
        .ok_or("未找到 Python 3.12 或更新版本")?;
    let requirements = source(app, "backend")?.join("requirements.txt");
    if !requirements.is_file() {
        return Err("找不到后端依赖清单".into());
    }
    let venv = teams_root().join("runtime/venv");
    let managed = managed_python();
    if !managed.is_file() {
        let status = Command::new(&base)
            .args(["-m", "venv"])
            .arg(&venv)
            .status()
            .map_err(|e| format!("无法创建 Python 环境：{e}"))?;
        if !status.success() || !managed.is_file() {
            return Err("无法创建 Python 环境。请安装官方 Python 3.12 或更新版本后重试。".into());
        }
    }
    let output = Command::new(&managed)
        .args(["-m", "pip", "install", "--disable-pip-version-check", "-r"])
        .arg(&requirements)
        .env("PYTHONNOUSERSITE", "1")
        .output()
        .map_err(|e| format!("无法安装后端依赖：{e}"))?;
    if !python_imports(&managed) {
        let detail = output_tail(&output.stderr);
        if detail.is_empty() {
            return Err("安装后端依赖失败".into());
        }
        return Err(format!("安装后端依赖失败。{detail}"));
    }
    Ok(())
}
#[tauri::command]
async fn prepare_python(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || prepare_python_inner(&app))
        .await
        .map_err(|e| e.to_string())?
}
const SQLITE_MIGRATION: &str = r#"import sqlite3,sys,os,tempfile,pathlib
src,dst=sys.argv[1:]
if not os.path.exists(dst):
 fd,tmp=tempfile.mkstemp(prefix='.database-migration-',dir=os.path.dirname(dst)); os.close(fd)
 try:
  s=sqlite3.connect(pathlib.Path(src).resolve().as_uri()+'?mode=ro',uri=True)
  d=sqlite3.connect(tmp); s.backup(d); d.close(); s.close(); os.chmod(tmp,0o600)
  try: os.link(tmp,dst)
  except FileExistsError: pass
 finally:
  if os.path.exists(tmp): os.unlink(tmp)
"#;
fn teams_root() -> PathBuf {
    home().join(".teams")
}
fn copy_missing(source: &Path, target: &Path) -> Result<(), String> {
    if !source.exists() {
        return Ok(());
    }
    let info = fs::symlink_metadata(source).map_err(|e| e.to_string())?;
    if info.file_type().is_symlink() {
        return Ok(());
    }
    if info.is_dir() {
        if target.exists()
            && !fs::symlink_metadata(target)
                .map_err(|e| e.to_string())?
                .is_dir()
        {
            return Err("Storage destination is not a directory".into());
        }
        fs::create_dir_all(target).map_err(|e| e.to_string())?;
        for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_missing(&entry.path(), &target.join(entry.file_name()))?;
        }
    } else if info.is_file() && !target.exists() {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut output = match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(target)
        {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => return Ok(()),
            Err(error) => return Err(error.to_string()),
        };
        let result = std::io::copy(
            &mut fs::File::open(source).map_err(|e| e.to_string())?,
            &mut output,
        );
        if let Err(error) = result {
            let _ = fs::remove_file(target);
            return Err(error.to_string());
        }
    }
    Ok(())
}
fn db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("OPENAGENTS_DATABASE_PATH") {
        return Ok(path.into());
    }
    let root = teams_root();
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let destination = root.join("local-workspace.sqlite");
    if destination.exists() {
        return Ok(destination);
    }
    let legacy = if cfg!(target_os = "macos") {
        home().join("Library/Application Support/OpenAgents")
    } else if cfg!(windows) {
        PathBuf::from(std::env::var_os("APPDATA").ok_or("APPDATA unavailable")?).join("OpenAgents")
    } else {
        home().join(".config/OpenAgents")
    };
    for directory in [
        legacy,
        app.path().app_data_dir().map_err(|e| e.to_string())?,
        home().join(".openagents"),
    ] {
        let source = directory.join("local-workspace.sqlite");
        if source.exists() {
            // SQLite's backup API includes committed WAL data; never copy a live database file alone.
            let script = SQLITE_MIGRATION;
            let status = Command::new(binary("python3", "OPENAGENTS_PYTHON"))
                .args(["-c", script])
                .arg(&source)
                .arg(&destination)
                .status()
                .map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("Could not migrate the existing project database to .teams".into());
            }
            break;
        }
    }
    Ok(destination)
}
fn preferences_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = teams_root().join("preferences.json");
    let legacy = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("preferences.json");
    copy_missing(&legacy, &path)?;
    Ok(path)
}
fn prepare_storage(app: &tauri::AppHandle) -> Result<(), String> {
    // Node is only required to move an older Connector config. A new install
    // can bring the API up with Python alone and install Node afterwards.
    if let Some(node) = runtime_binary("node", "OPENAGENTS_NODE") {
        let migration = source(app, "agent-connector")?.join("src/storage-home.cjs");
        let status = Command::new(node)
            .arg(migration)
            .status()
            .map_err(|e| e.to_string())?;
        if !status.success() {
            return Err("Could not migrate local configuration to .teams. Close the previous Connector and retry.".into());
        }
    }
    let files = teams_root().join("files");
    let marker = teams_root().join(".files-migrated-v1");
    if !marker.exists() {
        copy_missing(&PathBuf::from("/tmp/openagents_files"), &files)?;
        fs::write(marker, b"1").map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn healthy() -> bool {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(1))
        .build()
        .and_then(|c| c.get("http://127.0.0.1:18765/v1/local/project").send())
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}
fn start_api_inner(app: &tauri::AppHandle, runtime: &Runtime) -> Result<(), String> {
    prepare_storage(app)?;
    if healthy() {
        return Ok(());
    }
    let mut services = runtime.services.lock().map_err(|e| e.to_string())?;
    if let Some(child) = services.api.as_mut() {
        if child.try_wait().map_err(|e| e.to_string())?.is_none() {
            return Err("本地 API 正在启动，请稍后重试".into());
        }
    }
    let backend = source(app, "backend")?;
    let database = db_path(app)?;
    let mut command = Command::new(launch_python());
    command
        .args([
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "0.0.0.0",
            "--port",
            "18765",
        ])
        .current_dir(&backend)
        .env("DATABASE_URL", format!("sqlite:///{}", database.display()))
        .env("FILE_STORAGE_BACKEND", "local")
        .env(
            "FILE_STORAGE_PATH",
            std::env::var_os("FILE_STORAGE_PATH")
                .map(PathBuf::from)
                .unwrap_or_else(|| teams_root().join("files")),
        )
        .env("BACKGROUND_JOBS_ENABLED", "true")
        .env("LOCAL_LAN_GUARD", "1")
        .env("LOCAL_WORKSPACE_PORT", "18765")
        .env("FRONTEND_BASE_URL", "http://127.0.0.1:18765")
        .env("PUBLIC_API_BASE", "http://127.0.0.1:18765")
        .env(
            "CORS_ORIGINS",
            "http://127.0.0.1:1420,http://localhost:1420,tauri://localhost,http://tauri.localhost",
        )
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    services.api = Some(
        command
            .spawn()
            .map_err(|e| format!("无法启动 Python API：{e}"))?,
    );
    drop(services);
    for _ in 0..80 {
        if healthy() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err("本地 API 启动超时，请检查 Python 后端依赖".into())
}
#[tauri::command]
async fn start_api(app: tauri::AppHandle, state: State<'_, Runtime>) -> Result<(), String> {
    let handle = app.clone();
    let _ = state;
    tauri::async_runtime::spawn_blocking(move || {
        start_api_inner(&handle, &handle.state::<Runtime>())
    })
    .await
    .map_err(|e| e.to_string())?
}
fn bridge(app: &tauri::AppHandle, action: &str, payload: Value) -> Result<Value, String> {
    let script = source(app, "agent-connector")?.join("src/desktop-bridge.cjs");
    let mut command = Command::new(binary("node", "OPENAGENTS_NODE"));
    command
        .arg(script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("无法启动 Node.js Connector：{e}"))?;
    let pid = child.id();
    app.state::<Runtime>()
        .bridge_tasks
        .lock()
        .map_err(|e| e.to_string())?
        .push(pid);
    let mut stdin = child.stdin.take().ok_or("Connector stdin unavailable")?;
    let written = stdin
        .write_all(
            json!({"action":action,"payload":payload})
                .to_string()
                .as_bytes(),
        )
        .map_err(|e| e.to_string());
    drop(stdin);
    if let Err(error) = written {
        stop_child(&mut child);
        if let Ok(mut tasks) = app.state::<Runtime>().bridge_tasks.lock() {
            tasks.retain(|id| *id != pid);
        }
        return Err(error);
    }
    let result = child.wait_with_output();
    if let Ok(mut tasks) = app.state::<Runtime>().bridge_tasks.lock() {
        tasks.retain(|id| *id != pid);
    }
    let output = result.map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).into_owned());
    }
    serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())
}
fn start_connector(app: &tauri::AppHandle, runtime: &Runtime) -> Result<(), String> {
    let status = bridge(app, "daemon-status", json!({}))?;
    if status["running"] == true {
        return Ok(());
    }
    let mut services = runtime.services.lock().map_err(|e| e.to_string())?;
    let script = source(app, "agent-connector")?.join("src/desktop-bridge.cjs");
    let mut command = Command::new(binary("node", "OPENAGENTS_NODE"));
    command
        .args([script.to_string_lossy().as_ref(), "daemon"])
        .env("OPENAGENTS_ENDPOINT", "http://127.0.0.1:18765")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    services.connector = Some(command.spawn().map_err(|e| e.to_string())?);
    Ok(())
}
#[tauri::command]
async fn connector(app: tauri::AppHandle, action: String, payload: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Runtime>();
        match action.as_str() {
            "start" => {
                start_connector(&app, &state)?;
                Ok(json!({"ok":true}))
            }
            "stop" => {
                let mut services = state.services.lock().map_err(|e| e.to_string())?;
                if let Some(mut child) = services.connector.take() {
                    stop_child(&mut child);
                    Ok(json!({"ok":true}))
                } else {
                    Err("连接器由其他进程启动，请在原启动位置停止它".into())
                }
            }
            "enable" => {
                let result = bridge(&app, &action, payload)?;
                start_connector(&app, &state)?;
                Ok(result)
            }
            "configure" => {
                let enabled = payload["enabled"].as_bool().unwrap_or(false);
                let result = bridge(&app, &action, payload)?;
                if enabled {
                    start_connector(&app, &state)?;
                }
                Ok(result)
            }
            "status" | "catalog" | "detail" | "install" | "models" | "probe" | "disable"
            | "rebind" => bridge(&app, &action, payload),
            _ => Err("Unsupported connector action".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\"'\"'"))
}
#[tauri::command]
async fn connector_login(app: tauri::AppHandle, payload: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let plan = bridge(&app, "login-plan", payload)?;
        let executable = plan["binary"].as_str().ok_or("未找到 CLI 命令")?;
        let directory = plan["directory"].as_str().ok_or("未找到工作目录")?;
        let args: Vec<&str> = plan["args"]
            .as_array()
            .ok_or("授权命令无效")?
            .iter()
            .filter_map(Value::as_str)
            .collect();
        let folder = teams_root().join("cache/cli-login");
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            #[cfg(not(target_os = "macos"))]
            use std::os::unix::process::ExitStatusExt;
            let file = folder.join(format!("login-{stamp}.command"));
            let mut script = format!("#!/bin/sh\ncd {} || exit 1\n", shell_quote(directory));
            if let Some(variables) = plan["clearEnv"].as_array() {
                for name in variables.iter().filter_map(Value::as_str) {
                    if name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                        script.push_str(&format!("unset {name}\n"));
                    }
                }
            }
            if let Some(env) = plan["env"].as_object() {
                for (name, value) in env {
                    if name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                        script.push_str(&format!(
                            "export {name}={}\n",
                            shell_quote(value.as_str().unwrap_or(""))
                        ));
                    }
                }
            }
            script.push_str(&format!(
                "{} {}\nprintf '\\n授权流程结束，请返回 AgentTeams 重新检测。\\n'\nrm -- {}\n",
                shell_quote(executable),
                args.iter()
                    .map(|a| shell_quote(a))
                    .collect::<Vec<_>>()
                    .join(" "),
                shell_quote(file.to_string_lossy().as_ref())
            ));
            fs::write(&file, script).map_err(|e| e.to_string())?;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o700))
                .map_err(|e| e.to_string())?;
            #[cfg(target_os = "macos")]
            let status = Command::new("open")
                .args(["-a", "Terminal"])
                .arg(&file)
                .status();
            #[cfg(not(target_os = "macos"))]
            let status = Command::new("x-terminal-emulator")
                .args(["-e", "/bin/sh"])
                .arg(&file)
                .spawn()
                .map(|_| std::process::ExitStatus::from_raw(0));
            if !status
                .map_err(|e| format!("无法打开授权终端：{e}"))?
                .success()
            {
                return Err("无法打开授权终端，请手动运行界面中的登录命令".into());
            }
        }
        #[cfg(windows)]
        {
            let quote = |v: &str| format!("'{}'", v.replace('\'', "''"));
            let file = folder.join(format!("login-{stamp}.ps1"));
            let mut script = format!("Set-Location -LiteralPath {}\n", quote(directory));
            if let Some(variables) = plan["clearEnv"].as_array() {
                for name in variables.iter().filter_map(Value::as_str) {
                    if name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                        script.push_str(&format!(
                            "Remove-Item Env:{name} -ErrorAction SilentlyContinue\n"
                        ));
                    }
                }
            }
            if let Some(env) = plan["env"].as_object() {
                for (name, value) in env {
                    if name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                        script.push_str(&format!(
                            "$env:{name}={}\n",
                            quote(value.as_str().unwrap_or(""))
                        ));
                    }
                }
            }
            script.push_str(&format!(
                "& {} {}\nRead-Host '完成后返回 AgentTeams 重新检测'\n",
                quote(executable),
                args.iter().map(|a| quote(a)).collect::<Vec<_>>().join(" ")
            ));
            fs::write(&file, script).map_err(|e| e.to_string())?;
            Command::new("cmd")
                .args(["/C", "start", "", "powershell", "-NoProfile", "-File"])
                .arg(file)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
fn checked_path(root: &str, relative: &str) -> Result<PathBuf, String> {
    if root.is_empty() || !Path::new(root).is_absolute() {
        return Err("请选择绝对项目目录".into());
    }
    let root = fs::canonicalize(root).map_err(|e| e.to_string())?;
    let path = fs::canonicalize(root.join(relative)).map_err(|e| e.to_string())?;
    if !path.starts_with(&root) {
        return Err("无法访问项目目录之外的文件".into());
    }
    Ok(path)
}
#[derive(Serialize)]
struct FileEntry {
    name: String,
    path: String,
    directory: bool,
    size: u64,
    modified: u64,
}
#[tauri::command]
fn resolve_directory(path: String) -> Result<String, String> {
    if !Path::new(&path).is_absolute() {
        return Err("请选择绝对目录".into());
    }
    let path = fs::canonicalize(path).map_err(|e| e.to_string())?;
    if !path.is_dir() {
        return Err("工作路径必须是目录".into());
    }
    Ok(path.to_string_lossy().into_owned())
}
#[tauri::command]
fn list_files(root: String, relative: String) -> Result<Vec<FileEntry>, String> {
    let path = checked_path(&root, &relative)?;
    let canonical_root = fs::canonicalize(root).map_err(|e| e.to_string())?;
    let mut rows = Vec::new();
    for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let canonical = match fs::canonicalize(entry.path()) {
            Ok(p) if p.starts_with(&canonical_root) => p,
            _ => continue,
        };
        let meta = fs::metadata(&canonical).map_err(|e| e.to_string())?;
        rows.push(FileEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: entry
                .path()
                .strip_prefix(&canonical_root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/"),
            directory: meta.is_dir(),
            size: meta.len(),
            modified: meta
                .modified()
                .unwrap_or(SystemTime::now())
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
        });
    }
    rows.sort_by(|a, b| {
        b.directory
            .cmp(&a.directory)
            .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(rows)
}
fn project_relative(relative: &str) -> Result<String, String> {
    let rel = relative.replace('\\', "/");
    if rel.is_empty()
        || rel.starts_with('/')
        || rel.split('/').any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err("无法访问项目目录之外的文件".into());
    }
    Ok(rel)
}
fn git_run(root: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new("git")
        .args(args)
        .current_dir(root)
        .output()
        .map_err(|e| e.to_string())
}
fn clip_text(text: &str) -> String {
    const MAX: usize = 200_000;
    if text.len() <= MAX {
        return text.to_string();
    }
    let mut end = MAX;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &text[..end])
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitFile {
    path: String,
    added: u32,
    removed: u32,
    untracked: bool,
}
#[derive(Serialize)]
struct GitStatus {
    repo: bool,
    files: Vec<GitFile>,
}
fn line_count(path: &Path) -> u32 {
    match fs::metadata(path) {
        Ok(meta) if meta.is_file() && meta.len() <= 1_000_000 => {}
        _ => return 0,
    }
    fs::read_to_string(path)
        .map(|text| text.lines().count() as u32)
        .unwrap_or(0)
}
#[tauri::command]
fn git_status(root: String) -> Result<GitStatus, String> {
    let root = fs::canonicalize(&root).map_err(|e| e.to_string())?;
    if !root.is_dir() {
        return Err("工作路径必须是目录".into());
    }
    let output = git_run(&root, &["status", "--porcelain", "-uall", "--no-renames"])?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        if err.contains("not a git repository") {
            return Ok(GitStatus {
                repo: false,
                files: vec![],
            });
        }
        return Err(err.trim().to_string());
    }
    let mut counts = std::collections::HashMap::<String, (u32, u32)>::new();
    if let Ok(numstat) = git_run(&root, &["diff", "--numstat", "HEAD"]) {
        if numstat.status.success() {
            for line in String::from_utf8_lossy(&numstat.stdout).lines() {
                let mut parts = line.split('\t');
                let added = parts.next().unwrap_or("0");
                let removed = parts.next().unwrap_or("0");
                let path = parts.next().unwrap_or("");
                if path.is_empty() {
                    continue;
                }
                counts.insert(
                    path.to_string(),
                    (
                        added.parse::<u32>().unwrap_or(0),
                        removed.parse::<u32>().unwrap_or(0),
                    ),
                );
            }
        }
    }
    let mut files = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        if line.len() < 4 {
            continue;
        }
        let untracked = &line[..2] == "??";
        let mut path = line[3..].to_string();
        if let Some(index) = path.rfind(" -> ") {
            path = path[index + 4..].to_string();
        }
        if path.starts_with('"') && path.ends_with('"') && path.len() >= 2 {
            path = path[1..path.len() - 1]
                .replace("\\\"", "\"")
                .replace("\\\\", "\\");
        }
        let (added, removed) = if untracked {
            (line_count(&root.join(&path)), 0)
        } else {
            counts.get(&path).copied().unwrap_or((0, 0))
        };
        files.push(GitFile {
            path,
            added,
            removed,
            untracked,
        });
    }
    Ok(GitStatus { repo: true, files })
}
#[tauri::command]
fn git_file_diff(root: String, relative: String) -> Result<String, String> {
    let root = fs::canonicalize(&root).map_err(|e| e.to_string())?;
    let rel = project_relative(&relative)?;
    if let Ok(diff) = git_run(
        &root,
        &["diff", "--no-ext-diff", "--unified=3", "HEAD", "--", &rel],
    ) {
        if diff.status.success() {
            let text = String::from_utf8_lossy(&diff.stdout);
            if !text.trim().is_empty() {
                return Ok(clip_text(&text));
            }
        }
    }
    let file = root.join(&rel);
    if !file.is_file() {
        return Ok(String::new());
    }
    let null = if cfg!(windows) { "NUL" } else { "/dev/null" };
    let output = git_run(
        &root,
        &[
            "diff",
            "--no-ext-diff",
            "--unified=3",
            "--no-index",
            "--",
            null,
            &rel,
        ],
    )?;
    let code = output.status.code();
    if code != Some(0) && code != Some(1) {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(clip_text(&String::from_utf8_lossy(&output.stdout)))
}
#[tauri::command]
fn read_file(root: String, relative: String) -> Result<String, String> {
    let path = checked_path(&root, &relative)?;
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 2_000_000 {
        return Err("文件超过 2 MB，请使用本地编辑器打开".into());
    }
    fs::read_to_string(path).map_err(|_| "此文件无法作为文本预览".into())
}
#[tauri::command]
fn preferences(state: State<'_, Runtime>) -> Preferences {
    state.preferences.lock().unwrap().clone()
}
#[tauri::command]
fn set_preferences(
    app: tauri::AppHandle,
    state: State<'_, Runtime>,
    minimize_to_tray: bool,
) -> Result<(), String> {
    let mut guard = state.preferences.lock().map_err(|e| e.to_string())?;
    let mut value = guard.clone();
    value.minimize_to_tray = minimize_to_tray;
    let path = preferences_path(&app)?;
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(path, serde_json::to_vec(&value).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    *guard = value;
    Ok(())
}
fn tray_menu(
    app: &tauri::AppHandle,
    language: &str,
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let zh = language == "zh-CN";
    let show = tauri::menu::MenuItem::with_id(
        app,
        "show",
        if zh {
            "打开 AgentTeams"
        } else {
            "Open AgentTeams"
        },
        true,
        None::<&str>,
    )?;
    let quit = tauri::menu::MenuItem::with_id(
        app,
        "quit",
        if zh { "退出" } else { "Quit" },
        true,
        None::<&str>,
    )?;
    tauri::menu::Menu::with_items(app, &[&show, &quit])
}
#[tauri::command]
fn set_language(
    app: tauri::AppHandle,
    state: State<'_, Runtime>,
    language: String,
) -> Result<(), String> {
    if language != "en" && language != "zh-CN" {
        return Err("Unsupported language".into());
    }
    let menu = tray_menu(&app, &language).map_err(|e| e.to_string())?;
    if let Some(tray) = app.tray_by_id("main-tray") {
        tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    }
    let mut guard = state.preferences.lock().map_err(|e| e.to_string())?;
    let mut value = guard.clone();
    value.language = language;
    let path = preferences_path(&app)?;
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(path, serde_json::to_vec(&value).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    *guard = value;
    Ok(())
}
fn stop_child(child: &mut Child) {
    #[cfg(unix)]
    {
        let _ = Command::new("/bin/kill")
            .args(["-TERM", "--", &format!("-{}", child.id())])
            .status();
    }
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .status();
    }
    for _ in 0..20 {
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    #[cfg(unix)]
    {
        let _ = Command::new("/bin/kill")
            .args(["-KILL", "--", &format!("-{}", child.id())])
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}
fn cleanup(runtime: &Runtime) {
    if let Ok(mut tasks) = runtime.bridge_tasks.lock() {
        for pid in tasks.drain(..) {
            #[cfg(unix)]
            {
                let _ = Command::new("/bin/kill")
                    .args(["-KILL", "--", &format!("-{pid}")])
                    .status();
            }
            #[cfg(windows)]
            {
                let _ = Command::new("taskkill")
                    .args(["/PID", &pid.to_string(), "/T", "/F"])
                    .status();
            }
        }
    }

    if let Ok(mut services) = runtime.services.lock() {
        for child in [services.connector.take(), services.api.take()] {
            if let Some(mut child) = child {
                stop_child(&mut child);
            }
        }
    }
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .manage(Runtime::default())
        .invoke_handler(tauri::generate_handler![
            start_api,
            runtime_status,
            open_runtime_install,
            prepare_python,
            connector,
            connector_login,
            list_files,
            read_file,
            git_status,
            git_file_diff,
            file_actions::file_path,
            file_actions::copy_file_path,
            file_actions::copy_text,
            file_actions::cache_remote_file,
            file_actions::file_applications,
            file_actions::system_file_action,
            resolve_directory,
            preferences,
            set_preferences,
            set_language
        ])
        .setup(|app| {
            if let Ok(path) = preferences_path(app.handle()) {
                if let Ok(bytes) = fs::read(path) {
                    if let Ok(value) = serde_json::from_slice(&bytes) {
                        *app.state::<Runtime>().preferences.lock().unwrap() = value;
                    }
                }
            }
            let language = app
                .state::<Runtime>()
                .preferences
                .lock()
                .unwrap()
                .language
                .clone();
            let menu = tray_menu(app.handle(), &language)?;
            let icon = if cfg!(target_os = "macos") {
                tauri::include_image!("icons/tray-iconTemplate@2x.png")
            } else {
                tauri::include_image!("icons/tray-icon.png")
            };
            let tray = tauri::tray::TrayIconBuilder::with_id("main-tray");
            let tray = if cfg!(target_os = "macos") {
                tray.icon_templated(icon)
            } else {
                tray.icon(icon)
            };
            tray.tooltip("AgentTeams")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    _ => {}
                })
                .build(app)?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                if let Err(e) = start_api_inner(&handle, &handle.state::<Runtime>()) {
                    eprintln!("{e}");
                }
                // Agents only see a mention while their adapter is polling.
                // Quitting the app stops the connector; the next launch brings it back.
                if let Err(e) = start_connector(&handle, &handle.state::<Runtime>()) {
                    eprintln!("{e}");
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window
                    .state::<Runtime>()
                    .preferences
                    .lock()
                    .unwrap()
                    .minimize_to_tray
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Unable to build AgentTeams")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                cleanup(&app.state::<Runtime>());
            }
        });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocks_path_escape() {
        let root = std::env::temp_dir().join(format!("oa-path-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        assert!(checked_path(root.to_str().unwrap(), "..").is_err());
        assert!(checked_path("", "anything").is_err());
        fs::remove_dir(root).unwrap();
    }
    #[test]
    #[cfg(unix)]
    fn stops_owned_process_group() {
        use std::os::unix::process::CommandExt;
        let mut command = Command::new("/bin/sh");
        command.args(["-c", "sleep 30"]).process_group(0);
        let mut child = command.spawn().unwrap();
        stop_child(&mut child);
        assert!(child.try_wait().unwrap().is_some());
    }
    #[test]
    #[cfg(unix)]
    fn blocks_symlinks_outside_project() {
        use std::os::unix::fs::symlink;
        let root = std::env::temp_dir().join(format!("oa-symlink-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        symlink(std::env::temp_dir(), root.join("outside")).unwrap();
        assert!(checked_path(root.to_str().unwrap(), "outside").is_err());
        fs::remove_file(root.join("outside")).unwrap();
        fs::remove_dir(root).unwrap();
    }
    #[test]
    #[cfg(unix)]
    fn login_arguments_are_shell_data_not_commands() {
        let input = "name'; printf injected; # $(printf injected)";
        let output = Command::new("/bin/sh")
            .args(["-c", &format!("printf %s {}", shell_quote(input))])
            .output()
            .unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8(output.stdout).unwrap(), input);
    }
    #[test]
    fn database_migration_preserves_wal_and_existing_destination() {
        let root = std::env::temp_dir().join(format!("teams-db-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let script = r#"import sqlite3,sys,subprocess,pathlib
root=pathlib.Path(sys.argv[1]); migration=sys.argv[2]
src=root/'old # db.sqlite'; dst=root/'new db.sqlite'
s=sqlite3.connect(src); s.execute('pragma journal_mode=wal'); s.execute('create table messages(body text)'); s.execute("insert into messages values ('preserved')"); s.commit()
assert pathlib.Path(str(src)+'-wal').exists()
subprocess.run([sys.executable,'-c',migration,str(src),str(dst)],check=True)
d=sqlite3.connect(dst); assert d.execute('select body from messages').fetchone()[0]=='preserved'; d.close()
s.execute("update messages set body='legacy changed'"); s.commit()
subprocess.run([sys.executable,'-c',migration,str(src),str(dst)],check=True)
d=sqlite3.connect(dst); assert d.execute('select body from messages').fetchone()[0]=='preserved'; d.close(); s.close()
"#;
        let status = Command::new(binary("python3", "OPENAGENTS_PYTHON"))
            .args(["-c", script])
            .arg(&root)
            .arg(SQLITE_MIGRATION)
            .status()
            .unwrap();
        let _ = fs::remove_dir_all(root);
        assert!(status.success());
    }
    #[test]
    fn storage_copy_preserves_existing_files() {
        let root = std::env::temp_dir().join(format!("teams-files-test-{}", std::process::id()));
        let source = root.join("old");
        let target = root.join("new");
        fs::create_dir_all(&source).unwrap();
        fs::create_dir_all(&target).unwrap();
        fs::write(source.join("same"), b"old").unwrap();
        fs::write(target.join("same"), b"new").unwrap();
        fs::write(source.join("missing"), b"preserved").unwrap();
        copy_missing(&source, &target).unwrap();
        assert_eq!(fs::read(target.join("same")).unwrap(), b"new");
        assert_eq!(fs::read(target.join("missing")).unwrap(), b"preserved");
        let _ = fs::remove_dir_all(root);
    }
    #[test]
    fn reads_runtime_versions() {
        assert_eq!(version_parts("Python 3.13.1"), Some((3, 13)));
        assert_eq!(version_parts("v22.12.0"), Some((22, 12)));
        assert_eq!(version_parts("no digits"), None);
    }
}
