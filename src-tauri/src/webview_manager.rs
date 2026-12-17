use std::sync::Mutex;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};

pub const VIEWPORT_LABEL: &str = "viewport";

#[derive(Default)]
pub struct ViewportState {
    pub current_url: Mutex<String>,
}

pub fn normalize_url(raw: &str) -> Result<tauri::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL cannot be empty".to_string());
    }
    let has_scheme = trimmed.contains("://")
        || trimmed
            .split_once(':')
            .map(|(prefix, rest)| {
                !prefix.is_empty()
                    && prefix.chars().all(|c| c.is_ascii_alphabetic())
                    && !prefix.eq_ignore_ascii_case("localhost")
                    && !rest.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false)
            })
            .unwrap_or(false);
    let with_scheme = if has_scheme {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };
    let parsed = tauri::Url::parse(&with_scheme)
        .map_err(|e| format!("Invalid URL '{with_scheme}': {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(format!(
            "Unsupported URL scheme '{other}': only http:// and https:// are allowed"
        )),
    }
}

#[allow(clippy::too_many_arguments)]
pub fn sync_viewport(
    app: &AppHandle,
    state: &ViewportState,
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
    let parsed_url = normalize_url(&url)?;
    let w = width.max(1.0);
    let h = height.max(1.0);

    let webview = if let Some(existing) = app.get_webview(VIEWPORT_LABEL) {
        existing
            .set_position(LogicalPosition::new(x, y))
            .map_err(|e| format!("Failed to set viewport position: {e}"))?;
        existing
            .set_size(LogicalSize::new(w, h))
            .map_err(|e| format!("Failed to set viewport size: {e}"))?;

        let mut last_url = state.current_url.lock().unwrap();
        if *last_url != parsed_url.as_str() {
            existing
                .navigate(parsed_url.clone())
                .map_err(|e| format!("Failed to navigate viewport: {e}"))?;
            *last_url = parsed_url.to_string();
        }
        existing
    } else {
        let main_window = app
            .get_window("main")
            .ok_or_else(|| "Main window not found".to_string())?;

        let app_for_new_win = app.clone();
        let builder = WebviewBuilder::new(VIEWPORT_LABEL, WebviewUrl::External(parsed_url.clone()))
            .user_agent(&user_agent)
            .on_new_window(move |target_url, _features| {
                if matches!(target_url.scheme(), "http" | "https") {
                    if let Some(vp) = app_for_new_win.get_webview(VIEWPORT_LABEL) {
                        let _ = vp.navigate(target_url);
                    }
                }
                tauri::webview::NewWindowResponse::Deny
            });

        let created = main_window
            .add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(w, h))
            .map_err(|e| format!("Failed to create child viewport webview: {e}"))?;

        *state.current_url.lock().unwrap() = parsed_url.to_string();
        created
    };

    let zoom_scale = if device_width > 0 {
        (w / (device_width as f64)).clamp(0.1, 1.0)
    } else {
        1.0
    };

    apply_emulation(
        &webview,
        device_width,
        device_height,
        dpr,
        zoom_scale,
        &user_agent,
        has_touch,
        &color_scheme,
    )?;

    Ok(())
}

pub fn navigate(app: &AppHandle, state: &ViewportState, url: String) -> Result<(), String> {
    let parsed_url = normalize_url(&url)?;
    let webview = app
        .get_webview(VIEWPORT_LABEL)
        .ok_or_else(|| "Viewport webview not initialized".to_string())?;
    webview
        .navigate(parsed_url.clone())
        .map_err(|e| format!("Failed to navigate viewport: {e}"))?;
    *state.current_url.lock().unwrap() = parsed_url.to_string();
    Ok(())
}

pub fn reload(app: &AppHandle, hard: bool) -> Result<(), String> {
    let webview = app
        .get_webview(VIEWPORT_LABEL)
        .ok_or_else(|| "Viewport webview not initialized".to_string())?;
    if hard {
        #[cfg(target_os = "windows")]
        {
            call_cdp(&webview, "Page.reload", r#"{"ignoreCache":true}"#)?;
            return Ok(());
        }
    }
    webview
        .eval("window.location.reload()")
        .map_err(|e| format!("Failed to reload viewport: {e}"))
}

pub fn go_back(app: &AppHandle) -> Result<(), String> {
    let webview = app
        .get_webview(VIEWPORT_LABEL)
        .ok_or_else(|| "Viewport webview not initialized".to_string())?;
    webview
        .eval("window.history.back()")
        .map_err(|e| format!("Failed to go back: {e}"))
}

pub fn go_forward(app: &AppHandle) -> Result<(), String> {
    let webview = app
        .get_webview(VIEWPORT_LABEL)
        .ok_or_else(|| "Viewport webview not initialized".to_string())?;
    webview
        .eval("window.history.forward()")
        .map_err(|e| format!("Failed to go forward: {e}"))
}

pub fn set_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    if let Some(webview) = app.get_webview(VIEWPORT_LABEL) {
        if visible {
            webview
                .show()
                .map_err(|e| format!("Failed to show viewport: {e}"))?;
        } else {
            webview
                .hide()
                .map_err(|e| format!("Failed to hide viewport: {e}"))?;
        }
    }
    Ok(())
}

fn apply_emulation(
    webview: &tauri::Webview,
    device_width: u32,
    device_height: u32,
    dpr: f64,
    zoom_scale: f64,
    user_agent: &str,
    has_touch: bool,
    color_scheme: &str,
) -> Result<(), String> {
    let metrics_json = serde_json::json!({
        "width": device_width,
        "height": device_height,
        "deviceScaleFactor": dpr,
        "mobile": has_touch,
        "scale": zoom_scale
    })
    .to_string();

    let ua_json = serde_json::json!({
        "userAgent": user_agent
    })
    .to_string();

    let touch_json = serde_json::json!({
        "enabled": has_touch
    })
    .to_string();

    let scheme = if color_scheme == "light" { "light" } else { "dark" };
    let media_json = serde_json::json!({
        "features": [
            { "name": "prefers-color-scheme", "value": scheme }
        ]
    })
    .to_string();

    #[cfg(target_os = "windows")]
    {
        call_cdp(webview, "Emulation.setDeviceMetricsOverride", &metrics_json)?;
        call_cdp(webview, "Emulation.setUserAgentOverride", &ua_json)?;
        call_cdp(webview, "Emulation.setTouchEmulationEnabled", &touch_json)?;
        call_cdp(webview, "Emulation.setEmulatedMedia", &media_json)?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (webview, metrics_json, ua_json, touch_json, media_json);
    }

    Ok(())
}

#[cfg(target_os = "windows")]
fn call_cdp(webview: &tauri::Webview, method: &str, params_json: &str) -> Result<(), String> {
    let method = method.to_string();
    let params_json = params_json.to_string();
    webview
        .with_webview(move |platform_webview| {
            unsafe {
                if let Ok(core) = platform_webview.controller().CoreWebView2() {
                    let method_h = windows_core::HSTRING::from(&method);
                    let params_h = windows_core::HSTRING::from(&params_json);
                    let handler = webview2_com::CallDevToolsProtocolMethodCompletedHandler::create(
                        Box::new(|_hr, _result| Ok(())),
                    );
                    let _ = core.CallDevToolsProtocolMethod(&method_h, &params_h, &handler);
                }
            }
        })
        .map_err(|e| format!("with_webview failed: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_urls() {
        assert_eq!(
            normalize_url("localhost:3000").unwrap().as_str(),
            "http://localhost:3000/"
        );
        assert_eq!(
            normalize_url("https://example.com/test").unwrap().as_str(),
            "https://example.com/test"
        );
        assert!(normalize_url("   ").is_err());
        assert!(normalize_url("file:///C:/Windows/System32").is_err());
        assert!(normalize_url("javascript:alert(1)").is_err());
        assert!(normalize_url("data:text/html,<h1>hi</h1>").is_err());
    }
}
