import { Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { PdfSidebarView, VIEW_TYPE_PDF_READER } from "./view";
import {
  absoluteFromVaultPath,
  isAbsolutePath,
  loadPdfByAbsolutePath,
  normalizeAbsolutePath,
} from "./source";

interface PersistedPdfState {
  /** 绝对路径；1.0.4 及更早版本保存的是库内相对路径，读取时自动兼容。 */
  path: string;
  page: number;
  zoom: number;
}

interface PersistedPluginData {
  lastPdf?: PersistedPdfState;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export default class PdfSidebarPlugin extends Plugin {
  private persisted: PersistedPluginData = {};
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    try {
      const stored = (await this.loadData()) as PersistedPluginData | null;
      this.persisted =
        stored && typeof stored === "object" && !Array.isArray(stored)
          ? stored
          : {};
    } catch {
      this.persisted = {};
    }
    const last = this.persisted.lastPdf;
    if (!last || typeof last.path !== "string" || last.path.length === 0) {
      this.persisted.lastPdf = undefined;
    } else {
      this.persisted.lastPdf = {
        path: last.path,
        page:
          Number.isFinite(last.page) && last.page >= 1
            ? Math.round(last.page)
            : 1,
        zoom: clampZoom(last.zoom),
      };
    }

    this.registerView(
      VIEW_TYPE_PDF_READER,
      (leaf) => new PdfSidebarView(leaf, this),
    );

    this.addRibbonIcon("book-open", "打开 PDF 侧边栏", () => {
      void this.activateView(true);
    });

    this.addCommand({
      id: "open-pdf-reader",
      name: "打开 PDF 阅读侧边栏",
      callback: () => {
        void this.activateView(true);
      },
    });

    this.addCommand({
      id: "choose-pdf-in-reader",
      name: "从库中选择 PDF 并在侧边栏打开",
      callback: async () => {
        const view = await this.activateView(true);
        view?.choosePdfFromVault();
      },
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== "pdf") {
          return;
        }
        menu.addItem((item) => {
          item
            .setTitle("在侧边栏中打开")
            .setIcon("book-open")
            .onClick(async () => {
              const view = await this.activateView(true);
              await view?.openVaultFile(file);
            });
        });
      }),
    );

    this.app.workspace.onLayoutReady(() => {
      const previousLeaf = this.app.workspace.getMostRecentLeaf(
        this.app.workspace.rootSplit,
      );
      void this.restoreLastPdf(previousLeaf);
    });
  }

  onunload(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    void this.saveData(this.persisted).catch(() => undefined);
  }

  rememberPdf(path: string, page: number, zoom: number): void {
    if (!path) {
      return;
    }
    const normalizedPage = Math.max(1, Math.round(page));
    const normalizedZoom = clampZoom(zoom);
    const current = this.persisted.lastPdf;
    if (
      current &&
      current.path === path &&
      current.page === normalizedPage &&
      current.zoom === normalizedZoom
    ) {
      return;
    }
    this.persisted.lastPdf = {
      path,
      page: normalizedPage,
      zoom: normalizedZoom,
    };
    this.scheduleSave();
  }

  forgetPdf(): void {
    if (!this.persisted.lastPdf) {
      return;
    }
    this.persisted.lastPdf = undefined;
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveData(this.persisted).catch(() => undefined);
    }, 300);
  }

  private async restoreLastPdf(
    previousLeaf: WorkspaceLeaf | null,
  ): Promise<void> {
    const view = await this.activateView(false, previousLeaf);
    if (!view) {
      return;
    }
    // ensureSideLeaf 返回时视图的 onOpen 可能还没执行完，必须等阅读器就绪。
    await view.whenReady;
    const last = this.persisted.lastPdf;
    if (!last) {
      return;
    }

    const absolutePath = isAbsolutePath(last.path)
      ? normalizeAbsolutePath(last.path)
      : absoluteFromVaultPath(this.app, last.path);
    if (!absolutePath) {
      this.persisted.lastPdf = undefined;
      await this.flush();
      return;
    }

    const loaded = await loadPdfByAbsolutePath(this.app, absolutePath);
    if (!loaded) {
      // 文件不在原来的路径：保持空状态的选择界面，等用户重新选择。
      console.warn(
        "[sidebar-pdf-reader] 上次打开的 PDF 已不在原路径，回到选择界面：" +
          absolutePath,
      );
      return;
    }
    await view.openDocument(loaded.data, loaded.source, last.page, last.zoom);
  }

  private async flush(): Promise<void> {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      await this.saveData(this.persisted);
    } catch {
      // 下次启动会再次尝试。
    }
  }

  private async activateView(
    focus: boolean,
    previousLeaf: WorkspaceLeaf | null = null,
  ): Promise<PdfSidebarView | null> {
    try {
      this.removeDuplicateViews();
      const leaf = await this.app.workspace.ensureSideLeaf(VIEW_TYPE_PDF_READER, "right", {
        active: focus,
        reveal: true,
      });
      if (!focus && previousLeaf && previousLeaf !== leaf) {
        this.app.workspace.setActiveLeaf(previousLeaf, { focus: true });
      }
      let view = leaf.view;
      if (!(view instanceof PdfSidebarView)) {
        // 工作区恢复的叶子可能是延迟加载的，先强制加载再判断。
        const deferred = leaf as WorkspaceLeaf & {
          loadIfDeferred?: () => Promise<void>;
        };
        if (typeof deferred.loadIfDeferred === "function") {
          await deferred.loadIfDeferred();
          view = leaf.view;
        }
      }
      if (view instanceof PdfSidebarView) {
        return view;
      }
      new Notice("PDF 侧边栏视图加载失败，请重试。");
      return null;
    } catch (error) {
      if (focus) {
        const message = error instanceof Error ? error.message : String(error);
        new Notice("无法打开 PDF 侧边栏：" + message);
      }
      return null;
    }
  }

  private removeDuplicateViews(): void {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_PDF_READER);
    if (leaves.length <= 1) {
      return;
    }
    const keep =
      leaves.find((leaf) => {
        const width = leaf.view?.containerEl?.getBoundingClientRect().width ?? 0;
        return width > 0;
      }) ?? leaves[0];
    for (const leaf of leaves) {
      if (leaf !== keep) {
        leaf.detach();
      }
    }
  }
}
