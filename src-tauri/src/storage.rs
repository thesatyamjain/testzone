use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceProfile {
    pub id: String,
    pub name: String,
    pub category: String,
    pub width: u32,
    pub height: u32,
    pub dpr: f64,
    pub user_agent: String,
    pub has_touch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureItem {
    pub id: String,
    pub url: String,
    pub device_name: String,
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub mode: String,
    pub bezel: bool,
    pub color_scheme: String,
    pub path: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub output_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppData {
    pub history: Vec<String>,
    pub favorites: Vec<String>,
    pub custom_devices: Vec<DeviceProfile>,
    pub settings: Settings,
    pub captures: Vec<CaptureItem>,
}

pub fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    Ok(dir)
}

pub fn default_output_dir(app: &AppHandle) -> PathBuf {
    if let Ok(pictures) = app.path().picture_dir() {
        return pictures.join("ViewportLab");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("captures")
}

fn read_json_or_default<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> T {
    match fs::read_to_string(path) {
        Ok(contents) => serde_json::from_str(&contents).unwrap_or_default(),
        Err(_) => T::default(),
    }
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dir: {e}"))?;
    }
    let json = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Failed to serialize JSON: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

pub fn load_app_data(app: &AppHandle) -> Result<AppData, String> {
    let dir = app_data_dir(app)?;
    let history: Vec<String> = read_json_or_default(&dir.join("history.json"));
    let favorites: Vec<String> = read_json_or_default(&dir.join("favorites.json"));
    let custom_devices: Vec<DeviceProfile> = read_json_or_default(&dir.join("custom_devices.json"));
    let captures: Vec<CaptureItem> = read_json_or_default(&dir.join("captures.json"));

    let settings_path = dir.join("settings.json");
    let settings: Settings = match fs::read_to_string(&settings_path)
        .ok()
        .and_then(|s| serde_json::from_str::<Settings>(&s).ok())
    {
        Some(s) if !s.output_dir.trim().is_empty() => s,
        _ => {
            let def = Settings {
                output_dir: default_output_dir(app).to_string_lossy().to_string(),
            };
            let _ = write_json(&settings_path, &def);
            def
        }
    };

    Ok(AppData {
        history,
        favorites,
        custom_devices,
        settings,
        captures,
    })
}

pub fn save_favorites_list(app: &AppHandle, favorites: Vec<String>) -> Result<Vec<String>, String> {
    let dir = app_data_dir(app)?;
    write_json(&dir.join("favorites.json"), &favorites)?;
    Ok(favorites)
}

pub fn add_history_entry(app: &AppHandle, url: String) -> Result<Vec<String>, String> {
    let dir = app_data_dir(app)?;
    let path = dir.join("history.json");
    let mut history: Vec<String> = read_json_or_default(&path);
    history.retain(|item| item != &url);
    history.insert(0, url);
    history.truncate(50);
    write_json(&path, &history)?;
    Ok(history)
}

pub fn save_custom_devices_list(
    app: &AppHandle,
    devices: Vec<DeviceProfile>,
) -> Result<Vec<DeviceProfile>, String> {
    let dir = app_data_dir(app)?;
    write_json(&dir.join("custom_devices.json"), &devices)?;
    Ok(devices)
}

pub fn save_output_dir(app: &AppHandle, output_dir: String) -> Result<Settings, String> {
    let dir = app_data_dir(app)?;
    let settings = Settings { output_dir };
    write_json(&dir.join("settings.json"), &settings)?;
    Ok(settings)
}

pub fn append_captures(app: &AppHandle, new_items: &[CaptureItem]) -> Result<Vec<CaptureItem>, String> {
    let dir = app_data_dir(app)?;
    let path = dir.join("captures.json");
    let mut captures: Vec<CaptureItem> = read_json_or_default(&path);
    for item in new_items.iter().rev() {
        captures.insert(0, item.clone());
    }
    captures.truncate(200);
    write_json(&path, &captures)?;
    Ok(captures)
}

pub fn remove_capture(app: &AppHandle, id: &str) -> Result<Vec<CaptureItem>, String> {
    if id.trim().is_empty() {
        return Err("Capture ID cannot be empty".to_string());
    }
    let dir = app_data_dir(app)?;
    let path = dir.join("captures.json");
    let mut captures: Vec<CaptureItem> = read_json_or_default(&path);
    if let Some(pos) = captures.iter().position(|c| c.id == id) {
        let removed = captures.remove(pos);
        let file_path = Path::new(&removed.path);
        if file_path.is_file() {
            let _ = fs::remove_file(file_path);
        }
    }
    write_json(&path, &captures)?;
    Ok(captures)
}

pub fn copy_image_file_to_clipboard(path: &str) -> Result<(), String> {
    let img = image::open(path).map_err(|e| format!("Failed to open image {path}: {e}"))?;
    let rgba = img.to_rgba8();
    let (width, height) = rgba.dimensions();
    let img_data = arboard::ImageData {
        width: width as usize,
        height: height as usize,
        bytes: Cow::Owned(rgba.into_raw()),
    };
    let mut clipboard =
        arboard::Clipboard::new().map_err(|e| format!("Failed to access clipboard: {e}"))?;
    clipboard
        .set_image(img_data)
        .map_err(|e| format!("Failed to copy image to clipboard: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_roundtrip_works() {
        let tmp = std::env::temp_dir().join(format!("viewportlab_test_{}.json", uuid::Uuid::new_v4()));
        let devices = vec![DeviceProfile {
            id: "test-1".to_string(),
            name: "Test Phone".to_string(),
            category: "mobile".to_string(),
            width: 390,
            height: 844,
            dpr: 3.0,
            user_agent: "TestUA".to_string(),
            has_touch: true,
        }];
        write_json(&tmp, &devices).unwrap();
        let loaded: Vec<DeviceProfile> = read_json_or_default(&tmp);
        assert_eq!(loaded, devices);
        let _ = fs::remove_file(&tmp);
    }
}
