mod runner;
mod sidecar;
mod storage;
mod webview_manager;

use chrono::Utc;
use runner::RunnerManager;
use sidecar::SidecarManager;
use std::path::PathBuf;
use storage::{
    add_history_entry, append_captures, copy_image_file_to_clipboard, load_app_data,
    remove_capture, save_custom_devices_list, save_favorites_list, save_output_dir, AppData,
    CaptureItem, DeviceProfile,
};
use tauri::{AppHandle, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use webview_manager::ViewportState;

#[tauri::command(rename_all = "camelCase")]
#[allow(clippy::too_many_arguments)]
fn sync_viewport_webview(
    app: AppHandle,
    state: State<'_, ViewportState>,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    device_width: u32,
    device_height: u32,
    dpr: f64,
    user_agent: String,
    has_touch: bool,
    color_scheme: String,
) -> Result<(), String> {
    webview_manager::sync_viewport(
        &app,
        &state,
        url,
        x,
        y,
        width,
        height,
        device_width,
        device_height,
        dpr,
        user_agent,
        has_touch,
        color_scheme,
    )
}

#[tauri::command(rename_all = "camelCase")]
fn navigate_viewport(
    app: AppHandle,
    state: State<'_, ViewportState>,
    url: String,
) -> Result<(), String> {
    webview_manager::navigate(&app, &state, url)
}

#[tauri::command(rename_all = "camelCase")]
fn reload_viewport(app: AppHandle, hard: bool) -> Result<(), String> {
    webview_manager::reload(&app, hard)
}

#[tauri::command(rename_all = "camelCase")]
fn go_back_viewport(app: AppHandle) -> Result<(), String> {
    webview_manager::go_back(&app)
}

#[tauri::command(rename_all = "camelCase")]
fn go_forward_viewport(app: AppHandle) -> Result<(), String> {
    webview_manager::go_forward(&app)
}

#[tauri::command(rename_all = "camelCase")]
fn set_viewport_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    webview_manager::set_visible(&app, visible)
}

#[tauri::command(rename_all = "camelCase")]
async fn capture_screenshot(
    app: AppHandle,
    sidecar: State<'_, SidecarManager>,
    url: String,
    mode: String,
    format: String,
    bezel: bool,
    color_scheme: String,
    device: Option<DeviceProfile>,
    presets: Option<Vec<DeviceProfile>>,
) -> Result<Vec<CaptureItem>, String> {
    let normalized_url = webview_manager::normalize_url(&url)?.to_string();
    let app_data = load_app_data(&app)?;
    let output_dir = app_data.settings.output_dir;
    std::fs::create_dir_all(&output_dir)
        .map_err(|e| format!("Failed to create output dir {output_dir}: {e}"))?;

    let is_batch = mode == "batch";
    let (action, payload) = if is_batch {
        let devices = presets.unwrap_or_default();
        (
            "capture_batch",
            serde_json::json!({
                "url": normalized_url,
                "format": format,
                "bezel": bezel,
                "colorScheme": color_scheme,
                "outputDir": output_dir,
                "devices": devices,
            }),
        )
    } else {
        let dev = device.ok_or_else(|| "Device profile is required for single capture".to_string())?;
        (
            "capture_single",
            serde_json::json!({
                "url": normalized_url,
                "mode": mode,
                "format": format,
                "bezel": bezel,
                "colorScheme": color_scheme,
                "outputDir": output_dir,
                "device": dev,
            }),
        )
    };

    let resp = sidecar.request(&app, action, payload).await?;
    if !resp.ok {
        return Err(resp
            .error
            .unwrap_or_else(|| "Unknown screenshot sidecar error".to_string()));
    }

    let now = Utc::now().to_rfc3339();
    let new_items: Vec<CaptureItem> = resp
        .files
        .into_iter()
        .map(|f| CaptureItem {
            id: uuid::Uuid::new_v4().to_string(),
            url: normalized_url.clone(),
            device_name: f.device_name,
            width: f.width,
            height: f.height,
            format: format.clone(),
            mode: mode.clone(),
            bezel,
            color_scheme: color_scheme.clone(),
            path: f.path,
            created_at: now.clone(),
        })
        .collect();

    append_captures(&app, &new_items)?;
    Ok(new_items)
}

#[tauri::command(rename_all = "camelCase")]
fn get_app_data(app: AppHandle) -> Result<AppData, String> {
    load_app_data(&app)
}

#[tauri::command(rename_all = "camelCase")]
fn save_favorites(app: AppHandle, favorites: Vec<String>) -> Result<Vec<String>, String> {
    save_favorites_list(&app, favorites)
}

#[tauri::command(rename_all = "camelCase")]
fn add_history(app: AppHandle, url: String) -> Result<Vec<String>, String> {
    add_history_entry(&app, url)
}

#[tauri::command(rename_all = "camelCase")]
fn save_custom_devices(
    app: AppHandle,
    custom_devices: Vec<DeviceProfile>,
) -> Result<Vec<DeviceProfile>, String> {
    save_custom_devices_list(&app, custom_devices)
}

#[tauri::command(rename_all = "camelCase")]
async fn pick_output_dir(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder);
    });
    let selected = rx
        .await
        .map_err(|_| "Folder picker dialog closed unexpectedly".to_string())?;
    match selected {
        Some(file_path) => {
            let path_buf: PathBuf = file_path
                .into_path()
                .map_err(|e| format!("Invalid selected folder path: {e}"))?;
            let path_str = path_buf.to_string_lossy().to_string();
            save_output_dir(&app, path_str.clone())?;
            Ok(Some(path_str))
        }
        None => Ok(None),
    }
}

#[tauri::command(rename_all = "camelCase")]
fn copy_image_to_clipboard(path: String) -> Result<(), String> {
    copy_image_file_to_clipboard(&path)
}

#[tauri::command(rename_all = "camelCase")]
fn open_path(app: AppHandle, path: String, reveal: Option<bool>) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Path cannot be empty".to_string());
    }
    let target = std::path::Path::new(trimmed);
    if target
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("Parent directory traversal ('..') is not allowed".to_string());
    }
    if !target.exists() {
        return Err(format!("Path does not exist: {trimmed}"));
    }
    if reveal.unwrap_or(false) {
        app.opener()
            .reveal_item_in_dir(target)
            .map_err(|e| format!("Failed to reveal path: {e}"))
    } else {
        app.opener()
            .open_path(trimmed, None::<&str>)
            .map_err(|e| format!("Failed to open path: {e}"))
    }
}

#[tauri::command(rename_all = "camelCase")]
fn delete_capture(app: AppHandle, id: String) -> Result<Vec<CaptureItem>, String> {
    remove_capture(&app, &id)
}

#[tauri::command(rename_all = "camelCase")]
async fn pick_project_dir(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder);
    });
    let selected = rx
        .await
        .map_err(|_| "Folder picker dialog closed unexpectedly".to_string())?;
    match selected {
        Some(file_path) => {
            let path_buf: PathBuf = file_path
                .into_path()
                .map_err(|e| format!("Invalid selected folder path: {e}"))?;
            Ok(Some(path_buf.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

#[tauri::command(rename_all = "camelCase")]
async fn runner_detect_project(
    app: AppHandle,
    runner: State<'_, RunnerManager>,
    project_dir: String,
) -> Result<serde_json::Value, String> {
    runner
        .request(
            &app,
            "detect_project",
            serde_json::json!({ "projectDir": project_dir }),
        )
        .await
}

#[tauri::command(rename_all = "camelCase")]
async fn runner_start_project(
    app: AppHandle,
    runner: State<'_, RunnerManager>,
    project_dir: String,
    port: Option<u16>,
    tunnel_provider: Option<String>,
) -> Result<serde_json::Value, String> {
    runner
        .request(
            &app,
            "start_project",
            serde_json::json!({
                "projectDir": project_dir,
                "port": port,
                "tunnelProvider": tunnel_provider,
            }),
        )
        .await
}

#[tauri::command(rename_all = "camelCase")]
async fn runner_stop_project(
    app: AppHandle,
    runner: State<'_, RunnerManager>,
) -> Result<serde_json::Value, String> {
    runner
        .request(&app, "stop_project", serde_json::json!({}))
        .await
}

#[tauri::command(rename_all = "camelCase")]
async fn runner_start_tunnel(
    app: AppHandle,
    runner: State<'_, RunnerManager>,
    port: u16,
    provider: String,
) -> Result<serde_json::Value, String> {
    runner
        .request(
            &app,
            "start_tunnel",
            serde_json::json!({ "port": port, "provider": provider }),
        )
        .await
}

#[tauri::command(rename_all = "camelCase")]
async fn runner_stop_tunnel(
    app: AppHandle,
    runner: State<'_, RunnerManager>,
) -> Result<serde_json::Value, String> {
    runner
        .request(&app, "stop_tunnel", serde_json::json!({}))
        .await
}

#[tauri::command(rename_all = "camelCase")]
async fn runner_generate_qr(
    app: AppHandle,
    runner: State<'_, RunnerManager>,
    url: String,
) -> Result<serde_json::Value, String> {
    runner
        .request(&app, "generate_qr", serde_json::json!({ "url": url }))
        .await
}

#[tauri::command(rename_all = "camelCase")]
async fn runner_get_status(
    app: AppHandle,
    runner: State<'_, RunnerManager>,
) -> Result<serde_json::Value, String> {
    runner
        .request(&app, "get_status", serde_json::json!({}))
        .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(ViewportState::default())
        .manage(SidecarManager::default())
        .manage(RunnerManager::default())
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Resized(size) => {
                if window.label() == "main" {
                    if let Some(main_wv) = window.app_handle().get_webview("main") {
                        let _ = main_wv.set_size(*size);
                    }
                }
            }
            tauri::WindowEvent::CloseRequested { .. } => {
                if window.label() == "main" {
                    let app = window.app_handle();
                    app.state::<SidecarManager>().shutdown();
                    app.state::<RunnerManager>().shutdown();
                    if let Some(vp) = app.get_webview("viewport") {
                        let _ = vp.close();
                    }
                    app.exit(0);
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            sync_viewport_webview,
            navigate_viewport,
            reload_viewport,
            go_back_viewport,
            go_forward_viewport,
            set_viewport_visible,
            capture_screenshot,
            get_app_data,
            save_favorites,
            add_history,
            save_custom_devices,
            pick_output_dir,
            copy_image_to_clipboard,
            open_path,
            delete_capture,
            pick_project_dir,
            runner_detect_project,
            runner_start_project,
            runner_stop_project,
            runner_start_tunnel,
            runner_stop_tunnel,
            runner_generate_qr,
            runner_get_status,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let RunEvent::Exit = event {
                app_handle.state::<SidecarManager>().shutdown();
                app_handle.state::<RunnerManager>().shutdown();
            }
        });
}
