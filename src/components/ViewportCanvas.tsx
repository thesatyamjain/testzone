import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  isTauriRuntime,
  setViewportVisible,
  syncViewportWebview
} from "../services/tauri";
import { ColorScheme, DeviceProfile } from "../types/device";

interface ViewportCanvasProps {
  url: string;
  device: DeviceProfile;
  isRotated: boolean;
  colorScheme: ColorScheme;
  hasOverlayOpen: boolean;
}

interface CanvasBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

const STUDIO_PAD_X = 48;
const STUDIO_PAD_Y = 56;

export const ViewportCanvas: React.FC<ViewportCanvasProps> = ({
  url,
  device,
  isRotated,
  colorScheme,
  hasOverlayOpen
}) => {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState<CanvasBounds>({
    left: 0,
    top: 96,
    width: 0,
    height: 0
  });

  const effWidth = isRotated ? device.height : device.width;
  const effHeight = isRotated ? device.width : device.height;

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      setBounds({
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const layout = useMemo(() => {
    const availW = Math.max(0, bounds.width - STUDIO_PAD_X * 2);
    const availH = Math.max(0, bounds.height - STUDIO_PAD_Y * 2);
    if (availW <= 0 || availH <= 0) {
      return { scale: 1, frameW: 0, frameH: 0, x: 0, y: 0 };
    }

    const scale = Math.min(1, availW / effWidth, availH / effHeight);
    const frameW = Math.max(120, Math.round(effWidth * scale));
    const frameH = Math.max(120, Math.round(effHeight * scale));
    const x = Math.round(bounds.left + (bounds.width - frameW) / 2);
    const y = Math.round(bounds.top + (bounds.height - frameH) / 2);

    return { scale, frameW, frameH, x, y };
  }, [bounds, effWidth, effHeight]);

  useEffect(() => {
    setViewportVisible(!hasOverlayOpen).catch((err) => {
      console.error("set_viewport_visible failed:", err);
    });
  }, [hasOverlayOpen]);

  useEffect(() => {
    if (layout.frameW <= 0 || layout.frameH <= 0) return;

    const dprScale = window.devicePixelRatio || 1;
    // Sync logical client coordinates; backend WebView2 handles DPI scaling via LogicalPosition/LogicalSize
    void dprScale;

    syncViewportWebview({
      url,
      x: layout.x,
      y: layout.y,
      width: layout.frameW,
      height: layout.frameH,
      deviceWidth: effWidth,
      deviceHeight: effHeight,
      dpr: device.dpr,
      userAgent: device.userAgent,
      hasTouch: device.hasTouch,
      colorScheme
    }).catch((err) => {
      console.error("sync_viewport_webview failed:", err);
    });
  }, [
    url,
    layout.x,
    layout.y,
    layout.frameW,
    layout.frameH,
    effWidth,
    effHeight,
    device.dpr,
    device.userAgent,
    device.hasTouch,
    colorScheme
  ]);

  const zoomPercent = Math.round(layout.scale * 100);
  const inTauri = isTauriRuntime();

  return (
    <main ref={canvasRef} className="viewport-canvas">
      {layout.frameW > 0 && layout.frameH > 0 && (
        <div
          className="studio-frame"
          style={{
            width: `${layout.frameW}px`,
            height: `${layout.frameH}px`
          }}
        >
          <div className="studio-frame-meta">
            <span>{device.name}</span>
            <span className="tabular-nums">
              {effWidth} × {effHeight} · {zoomPercent}%
            </span>
          </div>

          {!inTauri && (
            <div className="browser-preview-fallback">
              <div className="fallback-title">ViewportLab Native Surface</div>
              <div className="fallback-sub tabular-nums">
                {url} — {effWidth}×{effHeight} @ {device.dpr}x ({colorScheme})
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
};
