export type DeviceCategory = "mobile" | "tablet" | "laptop" | "desktop";

export type CaptureMode = "viewport" | "full_page" | "batch";

export type ImageFormat = "png" | "webp";

export type ColorScheme = "dark" | "light";

export interface DeviceProfile {
  id: string;
  name: string;
  category: DeviceCategory;
  width: number;
  height: number;
  dpr: number;
  userAgent: string;
  hasTouch: boolean;
  isCustom?: boolean;
}

export interface CaptureItem {
  id: string;
  url: string;
  deviceName: string;
  width: number;
  height: number;
  mode: string;
  format: ImageFormat;
  bezel: boolean;
  path: string;
  createdAt: string;
}

export interface AppSettings {
  outputDir: string;
  defaultFormat?: ImageFormat;
  defaultBezel?: boolean;
}

export interface AppData {
  history: string[];
  favorites: string[];
  customDevices: DeviceProfile[];
  captures: CaptureItem[];
  settings: AppSettings;
}

export type TunnelProvider = "none" | "cloudflare" | "pinggy";

export interface DetectedProject {
  stack: string;
  command: string;
  args: string[];
  cwd: string;
  label: string;
}

export interface TunnelResult {
  publicUrl: string;
  qrSvg: string;
  provider: string;
}

export interface RunnerStatus {
  running: boolean;
  projectDir: string | null;
  stack: string | null;
  localUrl: string | null;
  port: number | null;
  tunnelUrl: string | null;
  qrSvg: string | null;
  logs: string[];
}

export type RunnerEventPayload =
  | { event: "log"; data: { line?: string; stream?: string; message?: string } | string }
  | { event: "port_detected"; data: { port: number; localUrl: string } }
  | { event: "tunnel_ready"; data: TunnelResult }
  | { event: "stopped"; data?: { code?: number | null } }
  | { event: "error"; data: { message?: string } | string };
