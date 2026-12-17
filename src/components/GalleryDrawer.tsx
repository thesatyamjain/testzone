import React, { useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  ArrowSquareOut,
  Check,
  Copy,
  FolderOpen,
  Images,
  SpinnerGap,
  Trash,
  X
} from "@phosphor-icons/react";
import { CaptureItem } from "../types/device";

interface GalleryDrawerProps {
  isOpen: boolean;
  captures: CaptureItem[];
  isLoading: boolean;
  onClose: () => void;
  onCopy: (path: string) => Promise<void>;
  onOpenFile: (path: string) => Promise<void>;
  onShowInFolder: (path: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export const GalleryDrawer: React.FC<GalleryDrawerProps> = ({
  isOpen,
  captures,
  isLoading,
  onClose,
  onCopy,
  onOpenFile,
  onShowInFolder,
  onDelete
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCopy = async (item: CaptureItem) => {
    await onCopy(item.path);
    setCopiedId(item.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === item.id ? null : prev));
    }, 1500);
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="gallery-drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="Captures Gallery"
      >
        <div className="drawer-header">
          <div className="drawer-title">
            <Images size={17} weight="bold" className="accent-icon" />
            <span>Captures</span>
            <span className="count-badge">{captures.length}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Close Gallery"
            aria-label="Close Gallery"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="drawer-body">
          {isLoading ? (
            <div className="drawer-state">
              <SpinnerGap size={24} className="spin" />
              <span>Loading captures...</span>
            </div>
          ) : captures.length === 0 ? (
            <div className="drawer-state">
              <Images size={32} weight="thin" className="muted-icon" />
              <div className="state-title">No captures yet</div>
              <div className="state-sub">
                Take a Viewport, Full-Page, or Batch screenshot from the top
                toolbar.
              </div>
            </div>
          ) : (
            <div className="capture-list">
              {captures.map((item) => {
                const src = convertFileSrc(item.path);
                const isCopied = copiedId === item.id;
                return (
                  <article key={item.id} className="capture-card">
                    <div
                      className="capture-thumb-wrap"
                      onClick={() => onOpenFile(item.path)}
                      title="Open screenshot"
                    >
                      <img
                        src={src}
                        alt={`${item.deviceName} capture`}
                        className="capture-thumb"
                        loading="lazy"
                      />
                    </div>
                    <div className="capture-meta">
                      <div className="capture-title-row">
                        <span className="capture-device truncate">
                          {item.deviceName}
                        </span>
                        <span className="capture-dims tabular-nums">
                          {item.width}×{item.height}
                        </span>
                      </div>
                      <div className="capture-url truncate" title={item.url}>
                        {item.url}
                      </div>
                      <div className="capture-actions">
                        <button
                          type="button"
                          className={`action-chip ${isCopied ? "is-copied" : ""}`}
                          onClick={() => handleCopy(item)}
                          title="Copy image to clipboard"
                        >
                          {isCopied ? (
                            <Check size={13} weight="bold" />
                          ) : (
                            <Copy size={13} />
                          )}
                          <span>{isCopied ? "Copied" : "Copy"}</span>
                        </button>
                        <button
                          type="button"
                          className="action-chip"
                          onClick={() => onOpenFile(item.path)}
                          title="Open file"
                        >
                          <ArrowSquareOut size={13} />
                          <span>Open</span>
                        </button>
                        <button
                          type="button"
                          className="action-chip"
                          onClick={() => onShowInFolder(item.path)}
                          title="Show in folder"
                        >
                          <FolderOpen size={13} />
                        </button>
                        <button
                          type="button"
                          className="action-chip is-danger"
                          onClick={() => onDelete(item.id)}
                          title="Delete capture"
                          aria-label="Delete capture"
                        >
                          <Trash size={13} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
