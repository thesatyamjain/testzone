import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import {
  AppData,
  CaptureItem,
  CaptureMode,
  ColorScheme,
  DetectedProject,
  DeviceProfile,
  ImageFormat,
  RunnerEventPayload,
  RunnerStatus,
  TunnelProvider,
  TunnelResult
} from "../types/device";

export interface SyncViewportArgs {
  url: string;
  x: number;
  y: number;
  width: number;
  height: number;
  deviceWidth: number;
  deviceHeight: number;
  dpr: number;
  userAgent: string;
  hasTouch: boolean;
  colorScheme: ColorScheme;
}

export interface CaptureScreenshotArgs {
  url: string;
  mode: CaptureMode;
  format: ImageFormat;
  bezel: boolean;
  colorScheme: ColorScheme;
  device: DeviceProfile;
  presets: DeviceProfile[];
}

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function syncViewportWebview(args: SyncViewportArgs): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("sync_viewport_webview", { ...args });
}

export async function navigateViewport(url: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("navigate_viewport", { url });
}

export async function reloadViewport(hard: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("reload_viewport", { hard });
}

export async function goBackViewport(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("go_back_viewport");
}

export async function goForwardViewport(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("go_forward_viewport");
}

export async function setViewportVisible(visible: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_viewport_visible", { visible });
}

export async function captureScreenshot(
  args: CaptureScreenshotArgs
): Promise<CaptureItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CaptureItem[]>("capture_screenshot", { ...args });
}

export async function getAppData(): Promise<AppData> {
  if (!isTauriRuntime()) {
    return {
      history: [],
      favorites: [],
      customDevices: [],
      captures: [],
      settings: { outputDir: "" }
    };
  }
  return invoke<AppData>("get_app_data");
}

export async function saveFavorites(favorites: string[]): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_favorites", { favorites });
}

export async function addHistory(url: string): Promise<string[]> {
  if (!isTauriRuntime()) return [url];
  return invoke<string[]>("add_history", { url });
}

export async function saveCustomDevices(
  customDevices: DeviceProfile[]
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_custom_devices", { customDevices });
}

export async function pickOutputDir(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("pick_output_dir");
}

export async function copyImageToClipboard(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("copy_image_to_clipboard", { path });
}

export async function openPath(path: string, reveal?: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_path", { path, reveal: reveal ?? false });
}

export async function deleteCapture(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_capture", { id });
}

export async function pickProjectDir(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("pick_project_dir");
}

export async function runnerDetectProject(
  projectDir: string
): Promise<DetectedProject> {
  if (!isTauriRuntime()) {
    return {
      stack: "static",
      command: "static-server",
      args: [],
      cwd: projectDir,
      label: "Static HTML"
    };
  }
  return invoke<DetectedProject>("runner_detect_project", { projectDir });
}

export async function runnerStartProject(
  projectDir: string,
  port?: number,
  tunnelProvider?: TunnelProvider
): Promise<RunnerStatus> {
  if (!isTauriRuntime()) {
    return {
      running: true,
      projectDir,
      stack: "static",
      localUrl: `http://localhost:${port ?? 5173}`,
      port: port ?? 5173,
      tunnelUrl: null,
      qrSvg: null,
      logs: []
    };
  }
  return invoke<RunnerStatus>("runner_start_project", {
    projectDir,
    port: port ?? null,
    tunnelProvider: tunnelProvider ?? null
  });
}

export async function runnerStopProject(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("runner_stop_project");
}

export async function runnerStartTunnel(
  port: number,
  provider: Exclude<TunnelProvider, "none">
): Promise<TunnelResult> {
  if (!isTauriRuntime()) {
    return { publicUrl: "", qrSvg: "", provider };
  }
  return invoke<TunnelResult>("runner_start_tunnel", { port, provider });
}

export async function runnerStopTunnel(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("runner_stop_tunnel");
}

export async function runnerGenerateQr(url: string): Promise<{ qrSvg: string }> {
  if (!isTauriRuntime()) return { qrSvg: "" };
  return invoke<{ qrSvg: string }>("runner_generate_qr", { url });
}

export async function runnerGetStatus(): Promise<RunnerStatus> {
  if (!isTauriRuntime()) {
    return {
      running: false,
      projectDir: null,
      stack: null,
      localUrl: null,
      port: null,
      tunnelUrl: null,
      qrSvg: null,
      logs: []
    };
  }
  return invoke<RunnerStatus>("runner_get_status");
}

export async function listenRunnerEvents(
  handler: (payload: RunnerEventPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<RunnerEventPayload>("runner://event", (ev) => {
    handler(ev.payload);
  });
}
