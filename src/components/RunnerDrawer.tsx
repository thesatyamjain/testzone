import React, { useEffect, useRef, useState } from "react";
import {
  ArrowsClockwise,
  Check,
  Copy,
  FolderOpen,
  Globe,
  LinkSimple,
  Play,
  QrCode,
  Stop,
  TerminalWindow,
  Trash,
  X
} from "@phosphor-icons/react";
import { DetectedProject, RunnerStatus, TunnelProvider } from "../types/device";

interface RunnerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  status: RunnerStatus;
  detected: DetectedProject | null;
  logs: string[];
  isBusy: boolean;
  isTunnelBusy: boolean;
  onPickProjectDir: () => Promise<void>;
  onStartProject: () => Promise<void>;
  onStopProject: () => Promise<void>;
  onRestartProject: () => Promise<void>;
  onStartTunnel: (provider: Exclude<TunnelProvider, "none">) => Promise<void>;
  onStopTunnel: () => Promise<void>;
  onLoadLocalUrl: (url: string) => void;
  onClearLogs: () => void;
}

export const RunnerDrawer: React.FC<RunnerDrawerProps> = ({
  isOpen,
  onClose,
  status,
  detected,
  logs,
  isBusy,
  isTunnelBusy,
  onPickProjectDir,
  onStartProject,
  onStopProject,
  onRestartProject,
  onStartTunnel,
  onStopTunnel,
  onLoadLocalUrl,
  onClearLogs
}) => {
  const [copiedTunnel, setCopiedTunnel] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      logEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, isOpen]);

  if (!isOpen) return null;

  const handleCopyTunnel = async () => {
    if (!status.tunnelUrl) return;
    await navigator.clipboard.writeText(status.tunnelUrl);
    setCopiedTunnel(true);
    window.setTimeout(() => setCopiedTunnel(false), 1500);
  };

  const stackLabel = detected?.label ?? detected?.stack ?? status.stack;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="gallery-drawer runner-drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="Project Runner"
      >
        <div className="drawer-header">
          <div className="drawer-title">
            <TerminalWindow size={17} weight="bold" className="accent-icon" />
            <span>Project Runner</span>
            <span
              className={`runner-status-pill ${status.running ? "is-running" : ""}`}
            >
              <span className="status-dot" />
              <span>{status.running ? "Running" : "Stopped"}</span>
            </span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Close Runner"
            aria-label="Close Runner"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="drawer-body runner-body">
          <section className="runner-section">
            <div className="runner-section-head">
              <span className="popover-label">Project Workspace</span>
              {stackLabel && <span className="stack-badge">{stackLabel}</span>}
            </div>

            <button
              type="button"
              className="folder-picker-btn"
              onClick={() => void onPickProjectDir()}
              title={status.projectDir || "Select project folder"}
            >
              <FolderOpen size={14} />
              <span className="truncate">
                {status.projectDir || "Select project folder..."}
              </span>
            </button>

            {detected && (
              <div className="runner-cmd-preview tabular-nums truncate">
                {detected.command} {detected.args.join(" ")}
              </div>
            )}

            <div className="runner-controls">
              {!status.running ? (
                <button
                  type="button"
                  className="btn-primary runner-action-btn"
                  disabled={!status.projectDir || isBusy}
                  onClick={() => void onStartProject()}
                >
                  <Play size={13} weight="fill" />
                  <span>{isBusy ? "Starting..." : "Start"}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-danger-outline runner-action-btn"
                    disabled={isBusy}
                    onClick={() => void onStopProject()}
                  >
                    <Stop size={13} weight="fill" />
                    <span>Stop</span>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary runner-action-btn"
                    disabled={isBusy}
                    onClick={() => void onRestartProject()}
                  >
                    <ArrowsClockwise size={13} weight="bold" />
                    <span>Restart</span>
                  </button>
                </>
              )}
            </div>

            {status.localUrl && (
              <button
                type="button"
                className="local-url-pill"
                onClick={() => onLoadLocalUrl(status.localUrl!)}
                title="Load in Viewport"
              >
                <Globe size={13} className="accent-icon" />
                <span className="truncate tabular-nums">{status.localUrl}</span>
              </button>
            )}
          </section>

          <section className="runner-section">
            <div className="runner-section-head">
              <span className="popover-label">Public Tunnel & QR</span>
              <QrCode size={14} className="muted-icon" />
            </div>

            <div className="tunnel-controls">
              <button
                type="button"
                className="action-chip"
                disabled={!status.port || isTunnelBusy}
                onClick={() => void onStartTunnel("cloudflare")}
              >
                <LinkSimple size={13} />
                <span>Cloudflare</span>
              </button>
              <button
                type="button"
                className="action-chip"
                disabled={!status.port || isTunnelBusy}
                onClick={() => void onStartTunnel("pinggy")}
              >
                <LinkSimple size={13} />
                <span>Pinggy</span>
              </button>
              {status.tunnelUrl && (
                <button
                  type="button"
                  className="action-chip is-danger"
                  disabled={isTunnelBusy}
                  onClick={() => void onStopTunnel()}
                >
                  <Stop size={12} weight="fill" />
                  <span>Stop Tunnel</span>
                </button>
              )}
            </div>

            {status.tunnelUrl && (
              <div className="tunnel-result">
                <div className="tunnel-url-row">
                  <span
                    className="tunnel-url-text truncate"
                    title={status.tunnelUrl}
                  >
                    {status.tunnelUrl}
                  </span>
                  <button
                    type="button"
                    className={`action-chip ${copiedTunnel ? "is-copied" : ""}`}
                    onClick={() => void handleCopyTunnel()}
                  >
                    {copiedTunnel ? (
                      <Check size={12} weight="bold" />
                    ) : (
                      <Copy size={12} />
                    )}
                    <span>{copiedTunnel ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                {status.qrSvg && (
                  <div
                    className="qr-preview-box"
                    dangerouslySetInnerHTML={{ __html: status.qrSvg }}
                    aria-label="Tunnel QR Code"
                  />
                )}
              </div>
            )}
          </section>

          <section className="runner-section runner-logs-section">
            <div className="runner-section-head">
              <span className="popover-label">Output Logs</span>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={onClearLogs}
                title="Clear logs"
                aria-label="Clear logs"
              >
                <Trash size={12} />
              </button>
            </div>
            <div className="runner-log-viewer">
              {logs.length === 0 ? (
                <div className="runner-log-empty">
                  No output yet. Select a project and click Start.
                </div>
              ) : (
                logs.map((line, idx) => (
                  <div key={idx} className="runner-log-line">
                    {line}
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
};
