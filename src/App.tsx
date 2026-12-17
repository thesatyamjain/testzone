import React, { useCallback, useEffect, useRef, useState } from "react";
import { check, Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { DEVICE_PRESETS } from "./data/presets";
import { TopBar, TopBarOverlay } from "./components/TopBar";
import { DeviceBar } from "./components/DeviceBar";
import { ViewportCanvas } from "./components/ViewportCanvas";
import { GalleryDrawer } from "./components/GalleryDrawer";
import { RunnerDrawer } from "./components/RunnerDrawer";
import {
  addHistory,
  captureScreenshot,
  copyImageToClipboard,
  deleteCapture,
  getAppData,
  goBackViewport,
  goForwardViewport,
  isTauriRuntime,
  listenRunnerEvents,
  navigateViewport,
  openPath,
  pickOutputDir,
  pickProjectDir,
  reloadViewport,
  runnerDetectProject,
  runnerGetStatus,
  runnerStartProject,
  runnerStartTunnel,
  runnerStopProject,
  runnerStopTunnel,
  saveCustomDevices,
  saveFavorites
} from "./services/tauri";
import {
  CaptureItem,
  CaptureMode,
  ColorScheme,
  DetectedProject,
  DeviceProfile,
  ImageFormat,
  RunnerStatus,
  TunnelProvider
} from "./types/device";

export const App: React.FC = () => {
  const [url, setUrl] = useState("https://example.com");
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
  const [isRunnerOpen, setIsRunnerOpen] = useState(false);
  const [runnerStatus, setRunnerStatus] = useState<RunnerStatus>({
    running: false,
    projectDir: null,
    stack: null,
    localUrl: null,
    port: null,
    tunnelUrl: null,
    qrSvg: null,
    logs: []
  });
  const [detectedProject, setDetectedProject] =
    useState<DetectedProject | null>(null);
  const [runnerLogs, setRunnerLogs] = useState<string[]>([]);
  const [isRunnerBusy, setIsRunnerBusy] = useState(false);
  const [isTunnelBusy, setIsTunnelBusy] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [updateStatusNotice, setUpdateStatusNotice] = useState<string | null>(
    null
  );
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
    topOverlay !== null ||
    isCustomOpen ||
    isGalleryOpen ||
    isRunnerOpen ||
    statusError !== null;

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
    let active = true;
    runnerGetStatus()
      .then((st) => {
        if (!active) return;
        setRunnerStatus(st);
        if (st.logs?.length) setRunnerLogs(st.logs);
      })
      .catch((err) => {
        console.error("runner_get_status failed:", err);
      });

    let unlistenFn: (() => void) | null = null;
    listenRunnerEvents((ev) => {
      if (!active) return;
      if (ev.event === "log") {
        const line =
          typeof ev.data === "string"
            ? ev.data
            : ev.data.line ?? ev.data.message ?? "";
        if (line) {
          setRunnerLogs((prev) => [...prev.slice(-499), line]);
        }
      } else if (ev.event === "port_detected") {
        const { port, localUrl } = ev.data;
        setRunnerStatus((prev) => ({
          ...prev,
          running: true,
          port,
          localUrl
        }));
        void handleNavigate(localUrl);
      } else if (ev.event === "tunnel_ready") {
        setRunnerStatus((prev) => ({
          ...prev,
          tunnelUrl: ev.data.publicUrl,
          qrSvg: ev.data.qrSvg
        }));
      } else if (ev.event === "stopped") {
        setRunnerStatus((prev) => ({
          ...prev,
          running: false,
          port: null,
          localUrl: null,
          tunnelUrl: null,
          qrSvg: null
        }));
      } else if (ev.event === "error") {
        const msg =
          typeof ev.data === "string"
            ? ev.data
            : ev.data.message ?? "Runner error";
        setStatusError(msg);
        setRunnerLogs((prev) => [...prev.slice(-499), `[error] ${msg}`]);
      }
    })
      .then((fn) => {
        unlistenFn = fn;
      })
      .catch((err) => {
        console.error("listenRunnerEvents failed:", err);
      });

    return () => {
      active = false;
      unlistenFn?.();
    };
  }, [handleNavigate]);

  const handlePickProjectDir = useCallback(async () => {
    try {
      const dir = await pickProjectDir();
      if (!dir) return;
      setRunnerStatus((prev) => ({ ...prev, projectDir: dir }));
      const detected = await runnerDetectProject(dir);
      setDetectedProject(detected);
      setRunnerStatus((prev) => ({
        ...prev,
        projectDir: dir,
        stack: detected.stack
      }));
    } catch (err) {
      setStatusError(String(err));
    }
  }, []);

  const handleStartProject = useCallback(async () => {
    if (!runnerStatus.projectDir) return;
    setIsRunnerBusy(true);
    setStatusError(null);
    try {
      const next = await runnerStartProject(runnerStatus.projectDir);
      setRunnerStatus(next);
      if (next.localUrl) {
        void handleNavigate(next.localUrl);
      }
    } catch (err) {
      setStatusError(String(err));
    } finally {
      setIsRunnerBusy(false);
    }
  }, [runnerStatus.projectDir, handleNavigate]);

  const handleStopProject = useCallback(async () => {
    setIsRunnerBusy(true);
    try {
      await runnerStopProject();
      setRunnerStatus((prev) => ({
        ...prev,
        running: false,
        port: null,
        localUrl: null,
        tunnelUrl: null,
        qrSvg: null
      }));
    } catch (err) {
      setStatusError(String(err));
    } finally {
      setIsRunnerBusy(false);
    }
  }, []);

  const handleRestartProject = useCallback(async () => {
    await handleStopProject();
    await handleStartProject();
  }, [handleStopProject, handleStartProject]);

  const handleStartTunnel = useCallback(
    async (provider: Exclude<TunnelProvider, "none">) => {
      if (!runnerStatus.port) return;
      setIsTunnelBusy(true);
      setStatusError(null);
      try {
        const res = await runnerStartTunnel(runnerStatus.port, provider);
        setRunnerStatus((prev) => ({
          ...prev,
          tunnelUrl: res.publicUrl,
          qrSvg: res.qrSvg
        }));
      } catch (err) {
        setStatusError(String(err));
      } finally {
        setIsTunnelBusy(false);
      }
    },
    [runnerStatus.port]
  );

  const handleStopTunnel = useCallback(async () => {
    setIsTunnelBusy(true);
    try {
      await runnerStopTunnel();
      setRunnerStatus((prev) => ({
        ...prev,
        tunnelUrl: null,
        qrSvg: null
      }));
    } catch (err) {
      setStatusError(String(err));
    } finally {
      setIsTunnelBusy(false);
    }
  }, []);

  const handleCheckUpdates = useCallback(async (silent = false) => {
    if (!isTauriRuntime()) {
      if (!silent) {
        setUpdateStatusNotice("Up to date");
        window.setTimeout(() => setUpdateStatusNotice(null), 3500);
      }
      return;
    }
    setIsCheckingUpdate(true);
    if (!silent) {
      setUpdateStatusNotice(null);
    }
    try {
      const update = await check();
      if (update) {
        setAvailableUpdate(update);
      } else if (!silent) {
        setUpdateStatusNotice("Up to date");
        window.setTimeout(() => setUpdateStatusNotice(null), 3500);
      }
    } catch (err) {
      if (!silent) {
        setStatusError(`Update check failed: ${String(err)}`);
      }
    } finally {
      setIsCheckingUpdate(false);
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    if (!availableUpdate) return;
    setIsInstallingUpdate(true);
    setUpdateProgress(0);
    setStatusError(null);
    try {
      let totalBytes = 0;
      let downloadedBytes = 0;
      await availableUpdate.downloadAndInstall((event) => {
        if (event.event === "Started") {
          totalBytes = event.data.contentLength ?? 0;
          downloadedBytes = 0;
          setUpdateProgress(0);
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          if (totalBytes > 0) {
            setUpdateProgress(
              Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
            );
          }
        } else if (event.event === "Finished") {
          setUpdateProgress(100);
        }
      });
      await relaunch();
    } catch (err) {
      setStatusError(`Update install failed: ${String(err)}`);
      setIsInstallingUpdate(false);
      setUpdateProgress(null);
    }
  }, [availableUpdate]);

  useEffect(() => {
    void handleCheckUpdates(true);
  }, [handleCheckUpdates]);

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
          setIsRunnerOpen(false);
          setIsGalleryOpen((prev) => !prev);
        }}
        isRunnerOpen={isRunnerOpen}
        isRunnerRunning={runnerStatus.running}
        onToggleRunner={() => {
          setTopOverlay(null);
          setIsCustomOpen(false);
          setIsGalleryOpen(false);
          setIsRunnerOpen((prev) => !prev);
        }}
        updateAvailableVersion={availableUpdate?.version ?? null}
        isCheckingUpdate={isCheckingUpdate}
        onCheckUpdates={() => void handleCheckUpdates(false)}
        activeOverlay={topOverlay}
        onOverlayChange={(overlay) => {
          if (overlay !== null) {
            setIsCustomOpen(false);
            setIsGalleryOpen(false);
            setIsRunnerOpen(false);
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
            setIsRunnerOpen(false);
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

      {updateStatusNotice && !availableUpdate && (
        <div className="status-banner" role="status">
          <span>{updateStatusNotice}</span>
          <button
            type="button"
            className="status-dismiss"
            onClick={() => setUpdateStatusNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {availableUpdate && (
        <div className="update-banner" role="status">
          <span>
            Update available: <strong className="tabular-nums">v{availableUpdate.version}</strong>
            {isInstallingUpdate && updateProgress !== null
              ? ` — Downloading (${updateProgress}%)`
              : ""}
          </span>
          <div className="update-banner-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={isInstallingUpdate}
              onClick={() => void handleInstallUpdate()}
            >
              {isInstallingUpdate ? "Updating..." : "Update & Restart"}
            </button>
            {!isInstallingUpdate && (
              <button
                type="button"
                className="status-dismiss"
                onClick={() => setAvailableUpdate(null)}
              >
                Later
              </button>
            )}
          </div>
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

      <RunnerDrawer
        isOpen={isRunnerOpen}
        onClose={() => setIsRunnerOpen(false)}
        status={runnerStatus}
        detected={detectedProject}
        logs={runnerLogs}
        isBusy={isRunnerBusy}
        isTunnelBusy={isTunnelBusy}
        onPickProjectDir={handlePickProjectDir}
        onStartProject={handleStartProject}
        onStopProject={handleStopProject}
        onRestartProject={handleRestartProject}
        onStartTunnel={handleStartTunnel}
        onStopTunnel={handleStopTunnel}
        onLoadLocalUrl={(localUrl) => void handleNavigate(localUrl)}
        onClearLogs={() => setRunnerLogs([])}
      />
    </div>
  );
};

export default App;
