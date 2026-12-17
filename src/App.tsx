import React, { useCallback, useEffect, useRef, useState } from "react";
import { DEVICE_PRESETS } from "./data/presets";
import { TopBar, TopBarOverlay } from "./components/TopBar";
import { DeviceBar } from "./components/DeviceBar";
import { ViewportCanvas } from "./components/ViewportCanvas";
import { GalleryDrawer } from "./components/GalleryDrawer";
import {
  addHistory,
  captureScreenshot,
  copyImageToClipboard,
  deleteCapture,
  getAppData,
  goBackViewport,
  goForwardViewport,
  navigateViewport,
  openPath,
  pickOutputDir,
  reloadViewport,
  saveCustomDevices,
  saveFavorites
} from "./services/tauri";
import {
  CaptureItem,
  CaptureMode,
  ColorScheme,
  DeviceProfile,
  ImageFormat
} from "./types/device";

export const App: React.FC = () => {
  const [url, setUrl] = useState("http://localhost:5173");
  const [activeDeviceId, setActiveDeviceId] = useState(DEVICE_PRESETS[0].id);
  const [isRotated, setIsRotated] = useState(false);
  const [colorScheme, setColorScheme] = useState<ColorScheme>("dark");

  const [history, setHistory] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [customDevices, setCustomDevices] = useState<DeviceProfile[]>([]);
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [outputDir, setOutputDir] = useState("");

  const [captureMode, setCaptureMode] = useState<CaptureMode>("viewport");
  const [format, setFormat] = useState<ImageFormat>("png");
  const [bezel, setBezel] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [topOverlay, setTopOverlay] = useState<TopBarOverlay>(null);
  const [isCustomOpen, setIsCustomOpen] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    getAppData()
      .then((data) => {
        if (!active) return;
        setHistory(data.history ?? []);
        setFavorites(data.favorites ?? []);
        setCustomDevices(data.customDevices ?? []);
        setCaptures(data.captures ?? []);
        setOutputDir(data.settings?.outputDir ?? "");
        if (data.settings?.defaultFormat) setFormat(data.settings.defaultFormat);
        if (typeof data.settings?.defaultBezel === "boolean") {
          setBezel(data.settings.defaultBezel);
        }
        if (data.history?.length) {
          setUrl(data.history[0]);
        }
      })
      .catch((err) => {
        console.error("get_app_data failed:", err);
      })
      .finally(() => {
        if (active) setIsLoadingData(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allDevices = [...DEVICE_PRESETS, ...customDevices];
  const activeDevice =
    allDevices.find((d) => d.id === activeDeviceId) ?? DEVICE_PRESETS[0];

  const hasOverlayOpen =
    topOverlay !== null || isCustomOpen || isGalleryOpen || statusError !== null;

  const handleNavigate = useCallback(async (nextUrl: string) => {
    setUrl(nextUrl);
    setStatusError(null);
    try {
      await navigateViewport(nextUrl);
      const updatedHistory = await addHistory(nextUrl);
      if (Array.isArray(updatedHistory)) {
        setHistory(updatedHistory);
      }
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  const handleToggleFavorite = useCallback(
    async (targetUrl: string) => {
      const next = favorites.includes(targetUrl)
        ? favorites.filter((u) => u !== targetUrl)
        : [targetUrl, ...favorites];
      setFavorites(next);
      try {
        await saveFavorites(next);
      } catch (err) {
        console.error("save_favorites failed:", err);
      }
    },
    [favorites]
  );

  const handleAddCustomDevice = useCallback(
    async (device: DeviceProfile) => {
      const next = [...customDevices, device];
      setCustomDevices(next);
      setActiveDeviceId(device.id);
      setIsRotated(false);
      try {
        await saveCustomDevices(next);
      } catch (err) {
        console.error("save_custom_devices failed:", err);
      }
    },
    [customDevices]
  );

  const handleDeleteCustomDevice = useCallback(
    async (deviceId: string) => {
      const next = customDevices.filter((d) => d.id !== deviceId);
      setCustomDevices(next);
      if (activeDeviceId === deviceId) {
        setActiveDeviceId(DEVICE_PRESETS[0].id);
      }
      try {
        await saveCustomDevices(next);
      } catch (err) {
        console.error("save_custom_devices failed:", err);
      }
    },
    [customDevices, activeDeviceId]
  );

  const handlePickOutputDir = useCallback(async () => {
    try {
      const chosen = await pickOutputDir();
      if (chosen) setOutputDir(chosen);
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  const handleCapture = useCallback(
    async (modeOverride?: CaptureMode) => {
      const modeToRun = modeOverride ?? captureMode;
      setIsCapturing(true);
      setStatusError(null);
      try {
        const effectiveDevice: DeviceProfile = isRotated
          ? {
              ...activeDevice,
              width: activeDevice.height,
              height: activeDevice.width
            }
          : activeDevice;
        const created = await captureScreenshot({
          url,
          mode: modeToRun,
          format,
          bezel,
          colorScheme,
          device: effectiveDevice,
          presets: DEVICE_PRESETS
        });
        if (created.length > 0) {
          setCaptures((prev) => [...created, ...prev]);
          setIsGalleryOpen(true);
        }
      } catch (err) {
        setStatusError(String(err));
      } finally {
        setIsCapturing(false);
      }
    },
    [captureMode, isRotated, activeDevice, url, format, bezel, colorScheme]
  );

  const handleDeleteCapture = useCallback(async (id: string) => {
    setCaptures((prev) => prev.filter((c) => c.id !== id));
    try {
      await deleteCapture(id);
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  const handleBack = useCallback(async () => {
    try {
      await goBackViewport();
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  const handleForward = useCallback(async () => {
    try {
      await goForwardViewport();
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  const handleReload = useCallback(async (hard: boolean) => {
    try {
      await reloadViewport(hard);
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  const handleCopyCapture = useCallback(async (path: string) => {
    try {
      await copyImageToClipboard(path);
    } catch (err) {
      setStatusError(String(err));
      throw err;
    }
  }, []);

  const handleOpenPath = useCallback(async (path: string, reveal: boolean) => {
    try {
      await openPath(path, reveal);
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "l") {
        e.preventDefault();
        urlInputRef.current?.focus();
        urlInputRef.current?.select();
      } else if ((mod && e.key.toLowerCase() === "r") || e.key === "F5") {
        e.preventDefault();
        void handleReload(e.shiftKey);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!isCapturing) {
          void handleCapture();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleReload, handleCapture, isCapturing]);

  return (
    <div className="app-shell">
      <TopBar
        url={url}
        onNavigate={handleNavigate}
        onBack={() => void handleBack()}
        onForward={() => void handleForward()}
        onReload={(hard) => void handleReload(hard)}
        urlInputRef={urlInputRef}
        history={history}
        favorites={favorites}
        onToggleFavorite={handleToggleFavorite}
        colorScheme={colorScheme}
        onToggleColorScheme={() =>
          setColorScheme((prev) => (prev === "dark" ? "light" : "dark"))
        }
        captureMode={captureMode}
        onCaptureModeChange={setCaptureMode}
        onCapture={handleCapture}
        isCapturing={isCapturing}
        format={format}
        onFormatChange={setFormat}
        bezel={bezel}
        onBezelChange={setBezel}
        outputDir={outputDir}
        onPickOutputDir={handlePickOutputDir}
        captureCount={captures.length}
        isGalleryOpen={isGalleryOpen}
        onToggleGallery={() => {
          setTopOverlay(null);
          setIsCustomOpen(false);
          setIsGalleryOpen((prev) => !prev);
        }}
        activeOverlay={topOverlay}
        onOverlayChange={(overlay) => {
          if (overlay !== null) {
            setIsCustomOpen(false);
            setIsGalleryOpen(false);
          }
          setTopOverlay(overlay);
        }}
      />

      <DeviceBar
        presets={DEVICE_PRESETS}
        customDevices={customDevices}
        activeDeviceId={activeDevice.id}
        isRotated={isRotated}
        onSelectDevice={(id) => {
          setActiveDeviceId(id);
          setIsRotated(false);
        }}
        onToggleRotate={() => setIsRotated((prev) => !prev)}
        onAddCustomDevice={handleAddCustomDevice}
        onDeleteCustomDevice={handleDeleteCustomDevice}
        isCustomOpen={isCustomOpen}
        onCustomOpenChange={(open) => {
          if (open) {
            setTopOverlay(null);
            setIsGalleryOpen(false);
          }
          setIsCustomOpen(open);
        }}
      />

      {statusError && (
        <div className="error-banner" role="alert">
          <span className="truncate">{statusError}</span>
          <button
            type="button"
            className="error-dismiss"
            onClick={() => setStatusError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <ViewportCanvas
        url={url}
        device={activeDevice}
        isRotated={isRotated}
        colorScheme={colorScheme}
        hasOverlayOpen={hasOverlayOpen}
      />

      <GalleryDrawer
        isOpen={isGalleryOpen}
        captures={captures}
        isLoading={isLoadingData}
        onClose={() => setIsGalleryOpen(false)}
        onCopy={handleCopyCapture}
        onOpenFile={(path) => handleOpenPath(path, false)}
        onShowInFolder={(path) => handleOpenPath(path, true)}
        onDelete={handleDeleteCapture}
      />
    </div>
  );
};

export default App;
