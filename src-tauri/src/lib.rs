#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::{collections::HashMap, path::PathBuf, process::Stdio, sync::Arc};

use serde_json::{json, Value};
use tauri::{Emitter, Manager};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, Command},
    sync::{oneshot, Mutex},
    time::{timeout, Duration},
};

type PendingResponse = oneshot::Sender<Result<Value, String>>;

struct Backend {
    stdin: Arc<Mutex<ChildStdin>>,
    child: Arc<Mutex<Child>>,
    pending: Arc<Mutex<HashMap<String, PendingResponse>>>,
}

impl Backend {
    async fn start(app: tauri::AppHandle) -> Result<Self, String> {
        let script = backend_script_path(&app)?;
        let node = bundled_runtime_path(&app, "node.exe")
            .filter(|path| path.exists())
            .map(|path| path.into_os_string())
            .or_else(|| std::env::var_os("GW_NODE_COMMAND"))
            .unwrap_or_else(|| "node".into());
        let user_data = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        std::fs::create_dir_all(&user_data).map_err(|error| error.to_string())?;

        let mut command = Command::new(node);
        command
            .arg(script)
            .current_dir(&user_data)
            .env("GW_USER_DATA", &user_data)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if let Some(grok) = bundled_runtime_path(&app, "grok.exe").filter(|path| path.exists()) {
            // Keep the packaged binary immutable. The Node host resolves a
            // user-data managed official kernel first, then falls back here.
            command.env("RINO_BUNDLED_GROK_COMMAND", grok);
        }

        // node.exe is a console application. A GUI-subsystem parent would otherwise
        // cause Windows to flash or keep a second console window beside the app.
        #[cfg(target_os = "windows")]
        command.as_std_mut().creation_flags(0x0800_0000);

        let mut child = command
            .spawn()
            .map_err(|error| format!("Could not start Grok backend: {error}"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Backend stdin unavailable".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Backend stdout unavailable".to_string())?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| "Backend stderr unavailable".to_string())?;
        let pending = Arc::new(Mutex::new(HashMap::<String, PendingResponse>::new()));

        let response_map = pending.clone();
        let event_app = app.clone();
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let Ok(message) = serde_json::from_str::<Value>(&line) else {
                    eprintln!("[grok-sidecar] invalid output: {line}");
                    continue;
                };
                match message.get("kind").and_then(Value::as_str) {
                    Some("response") => {
                        if let Some(id) = message.get("id").and_then(Value::as_str) {
                            if let Some(sender) = response_map.lock().await.remove(id) {
                                let response = if let Some(error) =
                                    message.get("error").and_then(Value::as_str)
                                {
                                    Err(error.to_string())
                                } else {
                                    Ok(message.get("result").cloned().unwrap_or(Value::Null))
                                };
                                let _ = sender.send(response);
                            }
                        }
                    }
                    Some("event") => {
                        if let (Some(event), Some(payload)) = (
                            message.get("event").and_then(Value::as_str),
                            message.get("payload"),
                        ) {
                            let _ = event_app.emit(event, payload.clone());
                        }
                    }
                    Some("log") => {
                        if let Some(text) = message.get("message").and_then(Value::as_str) {
                            eprintln!("[grok-sidecar] {text}");
                        }
                    }
                    _ => {}
                }
            }
        });

        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                eprintln!("[grok-sidecar] {line}");
            }
        });

        Ok(Self {
            stdin: Arc::new(Mutex::new(stdin)),
            child: Arc::new(Mutex::new(child)),
            pending,
        })
    }

    async fn request(&self, channel: String, payload: Option<Value>) -> Result<Value, String> {
        let id = uuid::Uuid::new_v4().to_string();
        let (sender, receiver) = oneshot::channel();
        self.pending.lock().await.insert(id.clone(), sender);

        let request = json!({ "id": id, "channel": channel, "payload": payload });
        let line = serde_json::to_string(&request).map_err(|error| error.to_string())?;
        let write_result = async {
            let mut stdin = self.stdin.lock().await;
            stdin.write_all(line.as_bytes()).await?;
            stdin.write_all(b"\n").await?;
            stdin.flush().await
        }
        .await;

        if let Err(error) = write_result {
            self.pending.lock().await.remove(&id);
            return Err(format!("Could not write to Grok backend: {error}"));
        }

        timeout(Duration::from_secs(600), receiver)
            .await
            .map_err(|_| "Grok backend request timed out".to_string())?
            .map_err(|_| "Grok backend response channel closed".to_string())?
    }

    async fn shutdown(&self) {
        let _ = self.child.lock().await.kill().await;
    }
}

fn backend_script_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let packaged = app
        .path()
        .resource_dir()
        .map_err(|error| error.to_string())?
        .join("tauri-sidecar")
        .join("index.js");

    if packaged.exists() {
        return Ok(packaged);
    }

    let development = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("dist")
        .join("tauri-sidecar")
        .join("index.js");
    if development.exists() {
        return Ok(development);
    }

    Err(format!(
        "Bundled backend script is missing: {}",
        packaged.display()
    ))
}

fn bundled_runtime_path(app: &tauri::AppHandle, name: &str) -> Option<PathBuf> {
    app.path()
        .resource_dir()
        .ok()
        .map(|path| path.join("runtime").join(name))
}

#[tauri::command]
async fn gw_invoke(
    backend: tauri::State<'_, Backend>,
    channel: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    backend.request(channel, payload).await
}

#[tauri::command]
fn clear_browser_data(app: tauri::AppHandle, label: String) -> Result<(), String> {
    let webview = app
        .get_webview(&label)
        .ok_or_else(|| format!("Browser surface not found: {label}"))?;
    webview
        .clear_all_browsing_data()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn reveal_in_file_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(path);
    let folder = if target.is_dir() {
        target
    } else {
        target
            .parent()
            .map(PathBuf::from)
            .ok_or_else(|| "The selected file has no containing folder".to_string())?
    };

    if !folder.exists() {
        return Err(format!(
            "The containing folder does not exist: {}",
            folder.display()
        ));
    }

    #[cfg(target_os = "windows")]
    let mut command = std::process::Command::new("explorer.exe");
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = std::process::Command::new("xdg-open");

    command
        .arg(&folder)
        .spawn()
        .map_err(|error| format!("Could not open {}: {error}", folder.display()))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let backend = tauri::async_runtime::block_on(Backend::start(app.handle().clone()))
                .map_err(std::io::Error::other)?;
            app.manage(backend);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            gw_invoke,
            clear_browser_data,
            reveal_in_file_explorer
        ])
        .build(tauri::generate_context!())
        .expect("error while building rino");

    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(backend) = app.try_state::<Backend>() {
                tauri::async_runtime::block_on(backend.shutdown());
            }
        }
    });
}
