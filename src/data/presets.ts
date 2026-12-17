import { DeviceProfile } from "../types/device";

export const DEVICE_PRESETS: DeviceProfile[] = [
  {
    id: "iphone-16-pro",
    name: "iPhone 16 Pro",
    category: "mobile",
    width: 393,
    height: 852,
    dpr: 3,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
  },
  {
    id: "pixel-9",
    name: "Pixel 9",
    category: "mobile",
    width: 412,
    height: 915,
    dpr: 2.625,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
  },
  {
    id: "ipad-pro-11",
    name: 'iPad Pro 11"',
    category: "tablet",
    width: 834,
    height: 1194,
    dpr: 2,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
  },
  {
    id: "laptop-13",
    name: 'Laptop 13"',
    category: "laptop",
    width: 1280,
    height: 800,
    dpr: 2,
    hasTouch: false,
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  },
  {
    id: "desktop-1080p",
    name: "Desktop 1080p",
    category: "desktop",
    width: 1920,
    height: 1080,
    dpr: 1,
    hasTouch: false,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  },
  {
    id: "desktop-4k",
    name: "4K UHD",
    category: "desktop",
    width: 3840,
    height: 2160,
    dpr: 1,
    hasTouch: false,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  }
];

export const QUICK_LOCAL_URLS: string[] = [
  "http://localhost:3000",
  "http://localhost:5173",
  "http://localhost:4321",
  "http://localhost:8080"
];
