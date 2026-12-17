use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{oneshot, Mutex};
use tokio::task::JoinHandle;

const RUNNER_REQUEST_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerRequest {
    pub id: String,
    pub action: String,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerResponse {
    pub id: String,
    pub ok: bool,
    pub data: Option<serde_json::Value>,
    pub error: Option<String>,
}

type PendingMap = Arc<Mutex<HashMap<String, oneshot::Sender<RunnerResponse>>>>;

struct RunningRunner {
    child: Child,
    stdin: ChildStdin,
    reader_task: JoinHandle<()>,
    pending: PendingMap,
}

pub struct RunnerManager {
    process: Mutex<Option<RunningRunner>>,
}

impl Default for RunnerManager {
    fn default() -> Self {
        Self {
            process: Mutex::new(None),
        }
    }
}

pub fn resolve_runner_script(resource_dir: Option<PathBuf>) -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Some(res_dir) = resource_dir {
        candidates.push(res_dir.join("sidecar").join("runner-worker.mjs"));
        candidates.push(res_dir.join("runner-worker.mjs"));
    }

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("sidecar").join("runner-worker.mjs"));
        candidates.push(cwd.join("..").join("sidecar").join("runner-worker.mjs"));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("sidecar").join("runner-worker.mjs"));
            candidates.push(dir.join("..").join("sidecar").join("runner-worker.mjs"));
            candidates.push(
                dir.join("..")
                    .join("..")
                    .join("sidecar")
                    .join("runner-worker.mjs"),
            );
            candidates.push(
                dir.join("..")
                    .join("..")
                    .join("..")
                    .join("sidecar")
                    .join("runner-worker.mjs"),
            );
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(workspace_root) = manifest_dir.parent() {
        candidates.push(workspace_root.join("sidecar").join("runner-worker.mjs"));
    }

    for candidate in &candidates {
        if candidate.is_file() {
            return Ok(candidate.canonicalize().unwrap_or_else(|_| candidate.clone()));
        }
    }

    Err(format!(
        "Could not locate sidecar/runner-worker.mjs (checked {} paths)",
        candidates.len()
    ))
}

fn spawn_runner(app: AppHandle, resource_dir: Option<PathBuf>) -> Result<RunningRunner, String> {
    let script_path = resolve_runner_script(resource_dir)?;
    let working_dir = script_path
        .parent()
        .ok_or_else(|| "Invalid runner script path".to_string())?;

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
        .map_err(|e| format!("Failed to spawn node runner worker: {e}"))?;

    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "Failed to open runner stdin".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to open runner stdout".to_string())?;

    let pending: PendingMap = Arc::new(Mutex::new(HashMap::new()));
    let pending_clone = Arc::clone(&pending);

    let reader_task = tokio::spawn(async move {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line).await {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                        if val.get("id").is_some() {
                            if let Ok(resp) = serde_json::from_value::<RunnerResponse>(val) {
                                if let Some(tx) = pending_clone.lock().await.remove(&resp.id) {
                                    let _ = tx.send(resp);
                                }
                            }
                        } else if val.get("event").is_some() {
                            let _ = app.emit("runner://event", val);
                        }
                    }
                }
            }
        }
        // Fail any still-pending callers if stdout closed
        pending_clone.lock().await.clear();
    });

    Ok(RunningRunner {
        child,
        stdin,
        reader_task,
        pending,
    })
}

impl Drop for RunnerManager {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.process.try_lock() {
            if let Some(mut proc) = guard.take() {
                proc.reader_task.abort();
                let _ = proc.child.start_kill();
            }
        }
    }
}

impl RunnerManager {
    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.process.try_lock() {
            if let Some(mut proc) = guard.take() {
                proc.reader_task.abort();
                let _ = proc.child.start_kill();
            }
        }
    }

    pub async fn request(
        &self,
        app: &AppHandle,
        action: &str,
        payload: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        let resource_dir = app.path().resource_dir().ok();
        let req_id = uuid::Uuid::new_v4().to_string();
        let req = RunnerRequest {
            id: req_id.clone(),
            action: action.to_string(),
            payload,
        };

        let mut line =
            serde_json::to_string(&req).map_err(|e| format!("Failed to serialize request: {e}"))?;
        line.push('\n');

        let rx = {
            let mut guard = self.process.lock().await;
            let needs_spawn = match guard.as_mut() {
                Some(proc) => matches!(proc.child.try_wait(), Ok(Some(_)) | Err(_)),
                None => true,
            };

            if needs_spawn {
                if let Some(mut old) = guard.take() {
                    old.reader_task.abort();
                    let _ = old.child.start_kill();
                }
                *guard = Some(spawn_runner(app.clone(), resource_dir.clone())?);
            }

            let proc = guard.as_mut().unwrap();
            let (tx, rx) = oneshot::channel();
            proc.pending.lock().await.insert(req_id.clone(), tx);

            if let Err(_write_err) = proc.stdin.write_all(line.as_bytes()).await {
                proc.pending.lock().await.remove(&req_id);
                if let Some(mut old) = guard.take() {
                    old.reader_task.abort();
                    let _ = old.child.start_kill();
                }
                *guard = Some(spawn_runner(app.clone(), resource_dir)?);
                let proc = guard.as_mut().unwrap();
                let (tx2, rx2) = oneshot::channel();
                proc.pending.lock().await.insert(req_id.clone(), tx2);
                proc.stdin
                    .write_all(line.as_bytes())
                    .await
                    .map_err(|e| format!("Failed to write to runner stdin: {e}"))?;
                proc.stdin
                    .flush()
                    .await
                    .map_err(|e| format!("Failed to flush runner stdin: {e}"))?;
                rx2
            } else {
                proc.stdin
                    .flush()
                    .await
                    .map_err(|e| format!("Failed to flush runner stdin: {e}"))?;
                rx
            }
        };

        let resp = match tokio::time::timeout(RUNNER_REQUEST_TIMEOUT, rx).await {
            Ok(Ok(resp)) => resp,
            Ok(Err(_)) => return Err("Runner worker closed before responding".to_string()),
            Err(_) => {
                if let Some(mut guard) = self.process.try_lock().ok() {
                    if let Some(proc) = guard.as_ref() {
                        proc.pending.lock().await.remove(&req_id);
                    }
                }
                return Err("Runner worker timed out after 60s".to_string());
            }
        };

        if resp.ok {
            Ok(resp.data.unwrap_or(serde_json::Value::Null))
        } else {
            Err(resp
                .error
                .unwrap_or_else(|| "Unknown runner worker error".to_string()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_runner_response_and_event() {
        let raw_resp = r#"{"id":"abc","ok":true,"data":{"stack":"vite","port":5173}}"#;
        let parsed: RunnerResponse = serde_json::from_str(raw_resp).unwrap();
        assert!(parsed.ok);
        assert_eq!(parsed.id, "abc");
        assert_eq!(parsed.data.unwrap()["stack"], "vite");

        let raw_evt = r#"{"event":"port_detected","data":{"port":5173,"localUrl":"http://localhost:5173"}}"#;
        let evt_val: serde_json::Value = serde_json::from_str(raw_evt).unwrap();
        assert!(evt_val.get("id").is_none());
        assert_eq!(evt_val["event"], "port_detected");
    }
}
