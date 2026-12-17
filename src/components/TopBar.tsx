import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowClockwise,
  ArrowsClockwise,
  Camera,
  CaretDown,
  CheckCircle,
  DownloadSimple,
  FolderOpen,
  Globe,
  Images,
  Moon,
  Star,
  Sun,
  SlidersHorizontal,
  TerminalWindow,
  Trash
} from "@phosphor-icons/react";
import { QUICK_LOCAL_URLS } from "../data/presets";
import { CaptureMode, ColorScheme, ImageFormat } from "../types/device";

export type TopBarOverlay = "url" | "capture-menu" | "capture-options" | null;

interface TopBarProps {
  url: string;
  onNavigate: (url: string) => void;
  onBack: () => void;
  onForward: () => void;
  onReload: (hard: boolean) => void;
  history: string[];
  favorites: string[];
  onToggleFavorite: (url: string) => void;
  colorScheme: ColorScheme;
  onToggleColorScheme: () => void;
  captureMode: CaptureMode;
  onCaptureModeChange: (mode: CaptureMode) => void;
  onCapture: (mode?: CaptureMode) => void;
  isCapturing: boolean;
  format: ImageFormat;
  onFormatChange: (format: ImageFormat) => void;
  bezel: boolean;
  onBezelChange: (bezel: boolean) => void;
  outputDir: string;
  onPickOutputDir: () => void;
  captureCount: number;
  isGalleryOpen: boolean;
  onToggleGallery: () => void;
  isRunnerOpen: boolean;
  isRunnerRunning: boolean;
  onToggleRunner: () => void;
  updateAvailableVersion: string | null;
  isCheckingUpdate: boolean;
  onCheckUpdates: () => void;
  activeOverlay: TopBarOverlay;
  onOverlayChange: (overlay: TopBarOverlay) => void;
  urlInputRef?: React.RefObject<HTMLInputElement>;
}

const CAPTURE_MODE_LABELS: Record<CaptureMode, string> = {
  viewport: "Viewport",
  full_page: "Full Page",
  batch: "Batch All Presets"
};

export const TopBar: React.FC<TopBarProps> = ({
  url,
  onNavigate,
  onBack,
  onForward,
  onReload,
  history,
  favorites,
  onToggleFavorite,
  colorScheme,
  onToggleColorScheme,
  captureMode,
  onCaptureModeChange,
  onCapture,
  isCapturing,
  format,
  onFormatChange,
  bezel,
  onBezelChange,
  outputDir,
  onPickOutputDir,
  captureCount,
  isGalleryOpen,
  onToggleGallery,
  isRunnerOpen,
  isRunnerRunning,
  onToggleRunner,
  updateAvailableVersion,
  isCheckingUpdate,
  onCheckUpdates,
  activeOverlay,
  onOverlayChange,
  urlInputRef
}) => {
  const [inputValue, setInputValue] = useState(url);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInputValue(url);
  }, [url]);

  useEffect(() => {
    if (!activeOverlay) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        onOverlayChange(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOverlayChange(null);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeOverlay, onOverlayChange]);

  const isFavorite = favorites.includes(url);

  const normalizeAndSubmit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `http://${trimmed}`;
    setInputValue(normalized);
    onOverlayChange(null);
    onNavigate(normalized);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    normalizeAndSubmit(inputValue);
  };

  const toggleOverlay = (target: Exclude<TopBarOverlay, null>) => {
    onOverlayChange(activeOverlay === target ? null : target);
  };

  return (
    <header ref={barRef} className="topbar">
      <div className="topbar-nav">
        <button
          type="button"
          className="icon-btn"
          onClick={onBack}
          title="Back"
          aria-label="Back"
        >
          <ArrowLeft size={16} weight="bold" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onForward}
          title="Forward"
          aria-label="Forward"
        >
          <ArrowRight size={16} weight="bold" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onReload(false)}
          title="Reload"
          aria-label="Reload"
        >
          <ArrowClockwise size={16} weight="bold" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onReload(true)}
          title="Hard Reload (Bypass Cache)"
          aria-label="Hard Reload"
        >
          <ArrowsClockwise size={16} weight="bold" />
        </button>
      </div>

      <div className="url-container">
        <form className="url-form" onSubmit={handleSubmit}>
          <Globe size={15} weight="regular" className="url-icon" />
          <input
            ref={urlInputRef}
            type="text"
            className="url-input"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onFocus={() => onOverlayChange("url")}
            placeholder="http://localhost:5173"
            spellCheck={false}
            aria-label="Target URL"
          />
          <button
            type="button"
            className={`icon-btn url-star ${isFavorite ? "is-active" : ""}`}
            onClick={() => onToggleFavorite(url)}
            title={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
            aria-label="Toggle Favorite"
          >
            <Star size={15} weight={isFavorite ? "fill" : "regular"} />
          </button>
        </form>

        {activeOverlay === "url" && (
          <div className="popover url-popover">
            <div className="popover-section">
              <div className="popover-label">Localhost Quick Ports</div>
              <div className="quick-pills">
                {QUICK_LOCAL_URLS.map((quickUrl) => {
                  const port = quickUrl.split(":").pop();
                  return (
                    <button
                      key={quickUrl}
                      type="button"
                      className={`pill-btn ${url === quickUrl ? "is-active" : ""}`}
                      onClick={() => normalizeAndSubmit(quickUrl)}
                    >
                      :{port}
                    </button>
                  );
                })}
              </div>
            </div>

            {favorites.length > 0 && (
              <div className="popover-section">
                <div className="popover-label">Favorites</div>
                <div className="url-list">
                  {favorites.map((fav) => (
                    <div key={fav} className="url-list-row">
                      <button
                        type="button"
                        className="url-list-item"
                        onClick={() => normalizeAndSubmit(fav)}
                      >
                        <Star size={13} weight="fill" className="accent-icon" />
                        <span className="truncate">{fav}</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn-sm"
                        onClick={() => onToggleFavorite(fav)}
                        title="Remove favorite"
                        aria-label={`Remove ${fav}`}
                      >
                        <Trash size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="popover-section">
              <div className="popover-label">Recent History</div>
              {history.length === 0 ? (
                <div className="popover-empty">No recent URLs yet.</div>
              ) : (
                <div className="url-list">
                  {history.slice(0, 8).map((item) => (
                    <button
                      key={item}
                      type="button"
                      className="url-list-item"
                      onClick={() => normalizeAndSubmit(item)}
                    >
                      <Globe size={13} className="muted-icon" />
                      <span className="truncate">{item}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleColorScheme}
          title={`Emulated Color Scheme: ${colorScheme}`}
          aria-label="Toggle Color Scheme"
        >
          {colorScheme === "dark" ? (
            <Moon size={16} weight="bold" />
          ) : (
            <Sun size={16} weight="bold" />
          )}
        </button>

        <div className="split-btn-wrap">
          <div className="split-btn">
            <button
              type="button"
              className="split-btn-main"
              onClick={() => onCapture(captureMode)}
              disabled={isCapturing}
            >
              <Camera size={15} weight="bold" />
              <span>
                {isCapturing ? "Capturing..." : CAPTURE_MODE_LABELS[captureMode]}
              </span>
            </button>
            <button
              type="button"
              className="split-btn-caret"
              onClick={() => toggleOverlay("capture-menu")}
              disabled={isCapturing}
              title="Select Capture Mode"
              aria-label="Select Capture Mode"
            >
              <CaretDown size={13} weight="bold" />
            </button>
          </div>

          {activeOverlay === "capture-menu" && (
            <div className="popover menu-popover">
              {(["viewport", "full_page", "batch"] as CaptureMode[]).map(
                (mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`menu-item ${captureMode === mode ? "is-active" : ""}`}
                    onClick={() => {
                      onCaptureModeChange(mode);
                      onOverlayChange(null);
                      onCapture(mode);
                    }}
                  >
                    <span>{CAPTURE_MODE_LABELS[mode]}</span>
                    <span className="menu-hint">
                      {mode === "viewport"
                        ? "Active frame"
                        : mode === "full_page"
                          ? "Scroll height"
                          : "All presets"}
                    </span>
                  </button>
                )
              )}
            </div>
          )}
        </div>

        <div className="options-wrap">
          <button
            type="button"
            className={`icon-btn ${activeOverlay === "capture-options" ? "is-active" : ""}`}
            onClick={() => toggleOverlay("capture-options")}
            title="Capture Options"
            aria-label="Capture Options"
          >
            <SlidersHorizontal size={16} weight="bold" />
          </button>

          {activeOverlay === "capture-options" && (
            <div className="popover options-popover">
              <div className="popover-label">Capture Options</div>
              <div className="option-row">
                <span className="option-name">Format</span>
                <div className="segmented">
                  {(["png", "webp"] as ImageFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      className={`seg-btn ${format === fmt ? "is-active" : ""}`}
                      onClick={() => onFormatChange(fmt)}
                    >
                      {fmt.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="option-row">
                <span className="option-name">Hardware Bezel</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={bezel}
                  className={`toggle-switch ${bezel ? "is-on" : ""}`}
                  onClick={() => onBezelChange(!bezel)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div className="option-col">
                <span className="option-name">Output Folder</span>
                <button
                  type="button"
                  className="folder-picker-btn"
                  onClick={onPickOutputDir}
                  title={outputDir || "Pictures/ViewportLab"}
                >
                  <FolderOpen size={14} />
                  <span className="truncate">
                    {outputDir || "Default (Pictures/ViewportLab)"}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`icon-btn ${updateAvailableVersion ? "is-active" : ""}`}
          onClick={onCheckUpdates}
          disabled={isCheckingUpdate}
          title={
            updateAvailableVersion
              ? `Update available: v${updateAvailableVersion}`
              : isCheckingUpdate
                ? "Checking for updates..."
                : "Check for Updates"
          }
          aria-label="Check for Updates"
        >
          {updateAvailableVersion ? (
            <DownloadSimple size={16} weight="bold" />
          ) : isCheckingUpdate ? (
            <ArrowsClockwise size={16} weight="bold" className="spin" />
          ) : (
            <CheckCircle size={16} weight="bold" />
          )}
        </button>

        <button
          type="button"
          className={`gallery-toggle-btn ${isRunnerOpen ? "is-active" : ""}`}
          onClick={onToggleRunner}
          title="Toggle Project Runner"
        >
          <TerminalWindow size={16} weight="bold" />
          <span>Runner</span>
          {isRunnerRunning && <span className="live-dot" aria-label="Running" />}
        </button>

        <button
          type="button"
          className={`gallery-toggle-btn ${isGalleryOpen ? "is-active" : ""}`}
          onClick={onToggleGallery}
          title="Toggle Captures Gallery"
        >
          <Images size={16} weight="bold" />
          <span>Captures</span>
          <span className="count-badge">{captureCount}</span>
        </button>
      </div>
    </header>
  );
};
