import React, { useEffect, useRef, useState } from "react";
import {
  Desktop,
  DeviceMobile,
  DeviceRotate,
  DeviceTablet,
  Laptop,
  Plus,
  Trash
} from "@phosphor-icons/react";
import { DeviceCategory, DeviceProfile } from "../types/device";

interface DeviceBarProps {
  presets: DeviceProfile[];
  customDevices: DeviceProfile[];
  activeDeviceId: string;
  isRotated: boolean;
  onSelectDevice: (deviceId: string) => void;
  onToggleRotate: () => void;
  onAddCustomDevice: (device: DeviceProfile) => void;
  onDeleteCustomDevice: (deviceId: string) => void;
  isCustomOpen: boolean;
  onCustomOpenChange: (open: boolean) => void;
}

const DEFAULT_UA =
  "Mozilla/5.0 (Linux; Android 15; Custom) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

function CategoryIcon({ category }: { category: DeviceCategory }) {
  switch (category) {
    case "mobile":
      return <DeviceMobile size={14} weight="bold" />;
    case "tablet":
      return <DeviceTablet size={14} weight="bold" />;
    case "laptop":
      return <Laptop size={14} weight="bold" />;
    case "desktop":
      return <Desktop size={14} weight="bold" />;
  }
}

export const DeviceBar: React.FC<DeviceBarProps> = ({
  presets,
  customDevices,
  activeDeviceId,
  isRotated,
  onSelectDevice,
  onToggleRotate,
  onAddCustomDevice,
  onDeleteCustomDevice,
  isCustomOpen,
  onCustomOpenChange
}) => {
  const allDevices = [...presets, ...customDevices];
  const activeDevice =
    allDevices.find((d) => d.id === activeDeviceId) ?? presets[0];

  const effWidth = isRotated ? activeDevice.height : activeDevice.width;
  const effHeight = isRotated ? activeDevice.width : activeDevice.height;

  const [name, setName] = useState("Custom Device");
  const [width, setWidth] = useState("430");
  const [height, setHeight] = useState("932");
  const [dpr, setDpr] = useState("3");
  const [hasTouch, setHasTouch] = useState(true);
  const [userAgent, setUserAgent] = useState(DEFAULT_UA);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isCustomOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onCustomOpenChange(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCustomOpenChange(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isCustomOpen, onCustomOpenChange]);

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Math.max(240, Math.min(7680, parseInt(width, 10) || 430));
    const h = Math.max(240, Math.min(4320, parseInt(height, 10) || 932));
    const d = Math.max(1, Math.min(4, parseFloat(dpr) || 2));
    const category: DeviceCategory =
      w < 640 ? "mobile" : w < 1024 ? "tablet" : w < 1600 ? "laptop" : "desktop";

    const newDevice: DeviceProfile = {
      id: `custom-${Date.now()}`,
      name: name.trim() || `${w}x${h}`,
      category,
      width: w,
      height: h,
      dpr: d,
      hasTouch,
      userAgent: userAgent.trim() || DEFAULT_UA,
      isCustom: true
    };
    onAddCustomDevice(newDevice);
    onCustomOpenChange(false);
  };

  return (
    <div className="devicebar">
      <div className="preset-list">
        {allDevices.map((device) => {
          const isActive = device.id === activeDevice.id;
          return (
            <div key={device.id} className="preset-item-wrap">
              <button
                type="button"
                className={`preset-pill ${isActive ? "is-active" : ""}`}
                onClick={() => onSelectDevice(device.id)}
              >
                <CategoryIcon category={device.category} />
                <span>{device.name}</span>
              </button>
              {device.isCustom && (
                <button
                  type="button"
                  className="preset-delete-btn"
                  onClick={() => onDeleteCustomDevice(device.id)}
                  title={`Remove ${device.name}`}
                  aria-label={`Remove ${device.name}`}
                >
                  <Trash size={12} />
                </button>
              )}
            </div>
          );
        })}

        <div ref={wrapRef} className="custom-device-wrap">
          <button
            type="button"
            className={`preset-pill custom-add-pill ${isCustomOpen ? "is-active" : ""}`}
            onClick={() => onCustomOpenChange(!isCustomOpen)}
          >
            <Plus size={13} weight="bold" />
            <span>Custom</span>
          </button>

          {isCustomOpen && (
            <form
              className="popover custom-device-popover"
              onSubmit={handleCreateCustom}
            >
              <div className="popover-label">Custom Device Profile</div>
              <label className="field">
                <span>Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>

              <div className="field-grid">
                <label className="field">
                  <span>Width (px)</span>
                  <input
                    type="number"
                    min={240}
                    max={7680}
                    value={width}
                    onChange={(e) => setWidth(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>Height (px)</span>
                  <input
                    type="number"
                    min={240}
                    max={4320}
                    value={height}
                    onChange={(e) => setHeight(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>DPR</span>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    step={0.125}
                    value={dpr}
                    onChange={(e) => setDpr(e.target.value)}
                    required
                  />
                </label>
              </div>

              <div className="option-row">
                <span className="option-name">Touch Emulation</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hasTouch}
                  className={`toggle-switch ${hasTouch ? "is-on" : ""}`}
                  onClick={() => setHasTouch(!hasTouch)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <label className="field">
                <span>User-Agent</span>
                <textarea
                  rows={2}
                  value={userAgent}
                  onChange={(e) => setUserAgent(e.target.value)}
                />
              </label>

              <div className="popover-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onCustomOpenChange(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save & Apply
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <div className="device-readout-group">
        <div className="dimension-readout" title="Logical Viewport & DPR">
          <span className="tabular-nums">
            {effWidth} × {effHeight}
          </span>
          <span className="readout-sep">·</span>
          <span className="tabular-nums">{activeDevice.dpr}x</span>
          {activeDevice.hasTouch && <span className="touch-tag">TOUCH</span>}
        </div>
        <button
          type="button"
          className={`icon-btn ${isRotated ? "is-active" : ""}`}
          onClick={onToggleRotate}
          title="Rotate Orientation (W <-> H)"
          aria-label="Rotate Orientation"
        >
          <DeviceRotate size={16} weight="bold" />
        </button>
      </div>
    </div>
  );
};
