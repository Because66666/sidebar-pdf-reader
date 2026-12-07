import { App, FileSystemAdapter, Platform, TFile } from "obsidian";

export interface PdfSource {
  /** 规范化后的绝对路径；无法确定时为 null（此时不会持久化）。 */
  absolutePath: string | null;
  /** 库内相对路径；文件在库外时为 null。 */
  vaultPath: string | null;
  /** 显示用文件名。 */
  fileName: string;
}

export interface LoadedPdf {
  data: ArrayBuffer;
  source: PdfSource;
}

type NodeRequire = (id: string) => unknown;

function nodeRequire<T>(id: string): T | null {
  try {
    const holder = window as unknown as { require?: NodeRequire };
    const req =
      typeof holder.require === "function"
        ? holder.require
        : typeof require === "function"
          ? require
          : null;
    if (!req) {
      return null;
    }
    return req(id) as T;
  } catch {
    return null;
  }
}

function isDesktop(): boolean {
  return Platform.isDesktopApp;
}

export function isAbsolutePath(value: string): boolean {
  return (
    /^[a-zA-Z]:[\\/]/.test(value) ||
    value.startsWith("\\\\") ||
    value.startsWith("/")
  );
}

/**
 * 把用户/系统提供的路径规范化为绝对路径。
 * 支持 Windows、macOS、Linux 以及 file:// URI；桌面端用 Node 的 path.resolve 归一化。
 */
export function normalizeAbsolutePath(value: string): string {
  let candidate = value.trim();
  if (!candidate) {
    return "";
  }
  if (/^file:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^file:\/\//i, "");
    if (/^\/[a-zA-Z]:[\\/]/.test(candidate)) {
      candidate = candidate.slice(1);
    }
    try {
      candidate = decodeURIComponent(candidate);
    } catch {
      // 保留未经解码的原始路径。
    }
  }
  if (isDesktop()) {
    const path = nodeRequire<typeof import("path")>("path");
    if (path) {
      try {
        return path.resolve(candidate);
      } catch {
        // 退回未归一化的值。
      }
    }
  }
  return candidate;
}

export function baseName(value: string): string {
  const parts = value
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part.length > 0);
  const last = parts.pop();
  if (last) {
    return last;
  }
  return value;
}

function slashed(value: string): string {
  return value.replace(/\\/g, "/");
}

function folded(value: string): string {
  const normalized = slashed(value).replace(/\/+$/, "");
  return Platform.isWin || Platform.isMacOS
    ? normalized.toLowerCase()
    : normalized;
}

export function vaultBasePath(app: App): string | null {
  try {
    const adapter = app.vault.adapter;
    if (adapter instanceof FileSystemAdapter) {
      return adapter.getBasePath();
    }
    const candidate = adapter as unknown as { getBasePath?: () => string };
    if (typeof candidate.getBasePath === "function") {
      return candidate.getBasePath();
    }
  } catch {
    // 移动端或特殊适配器没有本地基路径。
  }
  return null;
}

export function absoluteFromVaultPath(app: App, vaultPath: string): string | null {
  const base = vaultBasePath(app);
  if (!base) {
    return null;
  }
  const clean = vaultPath.replace(/^[\\/]+/, "");
  const path = nodeRequire<typeof import("path")>("path");
  if (path) {
    return path.join(base, ...clean.split("/"));
  }
  return slashed(base).replace(/\/+$/, "") + "/" + clean;
}

/** 绝对路径在库内时返回库内相对路径，否则返回 null。 */
export function toVaultRelative(app: App, absolutePath: string): string | null {
  const base = vaultBasePath(app);
  if (!base) {
    return null;
  }
  const foldedAbsolute = folded(absolutePath);
  const foldedBase = folded(base);
  if (foldedAbsolute === foldedBase) {
    return "";
  }
  if (!foldedAbsolute.startsWith(foldedBase + "/")) {
    return null;
  }
  const baseLength = slashed(base).replace(/\/+$/, "").length;
  return slashed(absolutePath).slice(baseLength + 1);
}

/**
 * 取得 File 对象对应的绝对路径。
 * 新版 Electron 移除了 File.path，需要退回 electron.webUtils.getPathForFile。
 */
export function absolutePathForFile(file: File): string | null {
  const legacy = (file as File & { path?: unknown }).path;
  if (typeof legacy === "string" && legacy.length > 0) {
    return legacy;
  }
  if (!isDesktop()) {
    return null;
  }
  const electron = nodeRequire<{
    webUtils?: { getPathForFile?: (file: File) => string };
  }>("electron");
  try {
    const resolved = electron?.webUtils?.getPathForFile?.(file);
    return typeof resolved === "string" && resolved.length > 0 ? resolved : null;
  } catch {
    return null;
  }
}

export function sourceForFile(app: App, file: File): PdfSource {
  const rawPath = absolutePathForFile(file);
  if (!rawPath) {
    return { absolutePath: null, vaultPath: null, fileName: file.name };
  }
  const absolutePath = normalizeAbsolutePath(rawPath);
  let vaultPath = toVaultRelative(app, absolutePath);
  if (vaultPath !== null) {
    const target = app.vault.getAbstractFileByPath(vaultPath);
    if (!(target instanceof TFile)) {
      vaultPath = null;
    }
  }
  return { absolutePath, vaultPath, fileName: file.name };
}

/**
 * 按绝对路径读取 PDF：库内文件走 vault API，库外文件走 Node 文件系统。
 * 路径不存在、不是文件或读取失败时返回 null（调用方回到选择界面）。
 */
export async function loadPdfByAbsolutePath(
  app: App,
  absolutePath: string,
): Promise<LoadedPdf | null> {
  const normalized = normalizeAbsolutePath(absolutePath);
  if (!normalized) {
    return null;
  }

  const vaultPath = toVaultRelative(app, normalized);
  if (vaultPath !== null) {
    const target = vaultPath ? app.vault.getAbstractFileByPath(vaultPath) : null;
    if (!(target instanceof TFile) || target.extension.toLowerCase() !== "pdf") {
      return null;
    }
    try {
      const data = await app.vault.readBinary(target);
      return {
        data,
        source: {
          absolutePath: normalized,
          vaultPath: target.path,
          fileName: target.name,
        },
      };
    } catch (error) {
      console.warn("[sidebar-pdf-reader] 读取库内 PDF 失败：", error);
      return null;
    }
  }

  if (!isDesktop()) {
    return null;
  }
  const fs = nodeRequire<typeof import("fs")>("fs");
  if (!fs) {
    return null;
  }
  try {
    const stats = await fs.promises.stat(normalized);
    if (!stats.isFile()) {
      return null;
    }
    const buffer = await fs.promises.readFile(normalized);
    const data = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
    return {
      data,
      source: {
        absolutePath: normalized,
        vaultPath: null,
        fileName: baseName(normalized),
      },
    };
  } catch (error) {
    console.warn("[sidebar-pdf-reader] 读取本地 PDF 失败：", error);
    return null;
  }
}
