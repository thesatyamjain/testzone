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
