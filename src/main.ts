import { Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { PdfSidebarView, VIEW_TYPE_PDF_READER } from "./view";

export default class PdfSidebarPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerView(VIEW_TYPE_PDF_READER, (leaf) => new PdfSidebarView(leaf));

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
      void this.activateView(false, previousLeaf);
    });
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
      const view = leaf.view;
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
