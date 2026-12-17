use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;

const SIDECAR_REQUEST_TIMEOUT: Duration = Duration::from_secs(90);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarRequest {
    pub id: String,
    pub action: String,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SidecarFile {
    pub device_name: String,
    pub width: u32,
    pub height: u32,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SidecarResponse {
    pub id: String,
    pub ok: bool,
    #[serde(default)]
    pub files: Vec<SidecarFile>,
    pub error: Option<String>,
}

struct RunningSidecar {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

pub struct SidecarManager {
    process: Mutex<Option<RunningSidecar>>,
}

impl Default for SidecarManager {
    fn default() -> Self {
        Self {
            process: Mutex::new(None),
        }
    }
}

pub fn resolve_worker_script(resource_dir: Option<PathBuf>) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Some(res_dir) = resource_dir {
        candidates.push(res_dir.join("sidecar").join("screenshot-worker.mjs"));
        candidates.push(res_dir.join("screenshot-worker.mjs"));
    }

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("sidecar").join("screenshot-worker.mjs"));
        candidates.push(cwd.join("..").join("sidecar").join("screenshot-worker.mjs"));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("sidecar").join("screenshot-worker.mjs"));
            candidates.push(dir.join("..").join("sidecar").join("screenshot-worker.mjs"));
            candidates.push(
                dir.join("..")
                    .join("..")
                    .join("sidecar")
                    .join("screenshot-worker.mjs"),
            );
            candidates.push(
                dir.join("..")
                    .join("..")
                    .join("..")
                    .join("sidecar")
                    .join("screenshot-worker.mjs"),
            );
        }
    }

    // Fallback to compile-time workspace root parent (src-tauri/.. -> workspace/sidecar)
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(workspace_root) = manifest_dir.parent() {
        candidates.push(workspace_root.join("sidecar").join("screenshot-worker.mjs"));
    }

    for candidate in &candidates {
        if candidate.is_file() {
            return Ok(candidate.canonicalize().unwrap_or_else(|_| candidate.clone()));
        }
    }

    Err(format!(
        "Could not locate sidecar/screenshot-worker.mjs (checked {} paths)",
        candidates.len()
    ))
}

fn spawn_worker(resource_dir: Option<PathBuf>) -> Result<RunningSidecar, String> {
    let script_path = resolve_worker_script(resource_dir)?;
    let working_dir = script_path
        .parent()
        .ok_or_else(|| "Invalid sidecar script path".to_string())?;

    let mut cmd = Command::new("node");
    cmd.arg(&script_path)
        .current_dir(working_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn node sidecar: {e}"))?;

    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to open sidecar stdin".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to open sidecar stdout".to_string())?;

    Ok(RunningSidecar {
        child,
        stdin,
        stdout: BufReader::new(stdout),
    })
}

async fn send_once(proc: &mut RunningSidecar, req: &SidecarRequest) -> Result<SidecarResponse, String> {
    let mut line =
        serde_json::to_string(req).map_err(|e| format!("Failed to serialize request: {e}"))?;
    line.push('\n');

    proc.stdin
        .write_all(line.as_bytes())
        .await
        .map_err(|e| format!("Failed to write to sidecar stdin: {e}"))?;
    proc.stdin
        .flush()
        .await
        .map_err(|e| format!("Failed to flush sidecar stdin: {e}"))?;

    let mut resp_line = String::new();
    let bytes = proc
        .stdout
        .read_line(&mut resp_line)
        .await
        .map_err(|e| format!("Failed to read sidecar stdout: {e}"))?;

    if bytes == 0 {
        return Err("Sidecar closed stdout unexpectedly".to_string());
    }

    serde_json::from_str::<SidecarResponse>(resp_line.trim())
        .map_err(|e| format!("Invalid JSON from sidecar: {e} (line: {resp_line})"))
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.process.try_lock() {
            if let Some(mut proc) = guard.take() {
                let _ = proc.child.start_kill();
            }
        }
    }
}

impl SidecarManager {
    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.process.try_lock() {
            if let Some(mut proc) = guard.take() {
                let _ = proc.child.start_kill();
            }
        }
    }

    pub async fn request(
        &self,
        app: &AppHandle,
        action: &str,
        payload: serde_json::Value,
    ) -> Result<SidecarResponse, String> {
        let resource_dir = app.path().resource_dir().ok();
        let req = SidecarRequest {
            id: uuid::Uuid::new_v4().to_string(),
            action: action.to_string(),
            payload,
        };

        let mut guard = self.process.lock().await;

        let needs_spawn = match guard.as_mut() {
            Some(proc) => matches!(proc.child.try_wait(), Ok(Some(_)) | Err(_)),
            None => true,
        };

        if needs_spawn {
            *guard = Some(spawn_worker(resource_dir.clone())?);
        }

        let proc = guard.as_mut().unwrap();
        match tokio::time::timeout(SIDECAR_REQUEST_TIMEOUT, send_once(proc, &req)).await {
            Ok(Ok(resp)) => Ok(resp),
            Ok(Err(_first_err)) => {
                // Auto-restart once on process exit / broken pipe
                if let Some(mut old) = guard.take() {
                    let _ = old.child.start_kill();
                }
                *guard = Some(spawn_worker(resource_dir)?);
                let proc = guard.as_mut().unwrap();
                match tokio::time::timeout(SIDECAR_REQUEST_TIMEOUT, send_once(proc, &req)).await {
                    Ok(res) => res,
                    Err(_) => {
                        if let Some(mut timed_out) = guard.take() {
                            let _ = timed_out.child.start_kill();
                        }
                        Err("Screenshot sidecar timed out after 90s".to_string())
                    }
                }
            }
            Err(_) => {
                if let Some(mut timed_out) = guard.take() {
                    let _ = timed_out.child.start_kill();
                }
                Err("Screenshot sidecar timed out after 90s".to_string())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sidecar_response() {
        let raw = r#"{"id":"123","ok":true,"files":[{"deviceName":"iPhone 16 Pro","width":393,"height":852,"path":"C:\\tmp\\shot.png"}]}"#;
        let parsed: SidecarResponse = serde_json::from_str(raw).unwrap();
        assert!(parsed.ok);
        assert_eq!(parsed.files.len(), 1);
        assert_eq!(parsed.files[0].device_name, "iPhone 16 Pro");
    }
}
