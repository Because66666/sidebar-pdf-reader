import {
  App,
  FuzzySuggestModal,
  ItemView,
  Notice,
  setIcon,
  TFile,
  WorkspaceLeaf,
} from "obsidian";
import { PdfReader, PdfReaderState } from "./reader";
import {
  absoluteFromVaultPath,
  isAbsolutePath,
  loadPdfByAbsolutePath,
  normalizeAbsolutePath,
  sourceForFile,
  PdfSource,
} from "./source";

export const VIEW_TYPE_PDF_READER = "sidebar-pdf-reader-view";

const PDF_EXTENSION = "pdf";

interface PdfPersistence {
  rememberPdf(path: string, page: number, zoom: number): void;
  forgetPdf(): void;
}

export class PdfSidebarView extends ItemView {
  /** onOpen 完成后兑现；启动恢复流程需要等阅读器创建好再打开文件。 */
  readonly whenReady: Promise<void>;

  private reader: PdfReader | null = null;
  private currentPath: string | null = null;
  private lastState: PdfReaderState | null = null;
  private resolveReady!: () => void;

  private toolbarEl!: HTMLElement;
  private fileNameEl!: HTMLElement;
  private scrollEl!: HTMLElement;
  private emptyEl!: HTMLElement;
  private loadingEl!: HTMLElement;
  private loadingTextEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private errorTextEl!: HTMLElement;
  private pageInputEl!: HTMLInputElement;
  private pageTotalEl!: HTMLElement;
  private zoomLabelEl!: HTMLButtonElement;
  private zoomOutBtn!: HTMLButtonElement;
  private zoomInBtn!: HTMLButtonElement;
  private fitBtn!: HTMLButtonElement;
  private prevButtonEl!: HTMLButtonElement;
  private nextButtonEl!: HTMLButtonElement;
  private fileInputEl!: HTMLInputElement;
  private dropOverlayEl!: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly persistence: PdfPersistence,
  ) {
    super(leaf);
    this.whenReady = new Promise<void>((resolve) => {
      this.resolveReady = resolve;
    });
  }

  getViewType(): string {
    return VIEW_TYPE_PDF_READER;
  }

  getDisplayText(): string {
    return "PDF 阅读器";
  }

  getIcon(): string {
    return "book-open";
  }

  async onOpen(): Promise<void> {
    try {
      this.contentEl.empty();
      this.contentEl.addClass("pdf-sidebar-view");
      this.buildLayout();
      this.reader = new PdfReader(this.scrollEl);
      this.reader.onStateChange = (state) => this.renderState(state);
      this.renderState(this.reader.getState());
    } finally {
      this.resolveReady();
    }
  }

  async onClose(): Promise<void> {
    this.reader?.destroy();
    this.reader = null;
    this.lastState = null;
    this.contentEl.empty();
  }

  async openVaultFile(file: TFile, pageNumber = 1, zoom = 1): Promise<void> {
    if (file.extension.toLowerCase() !== PDF_EXTENSION) {
      new Notice("请选择 PDF 文件。");
      return;
    }
    try {
      const data = await this.app.vault.readBinary(file);
      await this.openDocument(
        data,
        {
          absolutePath: absoluteFromVaultPath(this.app, file.path),
          vaultPath: file.path,
          fileName: file.name,
        },
        pageNumber,
        zoom,
      );
    } catch (error) {
      new Notice("读取 PDF 失败：" + this.errorMessage(error));
    }
  }

  /** 按绝对路径打开库内或库外 PDF（启动恢复与拖拽路径都走这里）。 */
  async openAbsolutePath(
    absolutePath: string,
    pageNumber = 1,
    zoom = 1,
    quiet = false,
  ): Promise<boolean> {
    const loaded = await loadPdfByAbsolutePath(this.app, absolutePath);
    if (!loaded) {
      if (!quiet) {
        new Notice("找不到这个 PDF 文件，可能已被移动或删除。");
      }
      return false;
    }
    await this.openDocument(loaded.data, loaded.source, pageNumber, zoom);
    return true;
  }

  /** 所有打开方式的统一入口：记录绝对路径、页码与缩放比例。 */
  async openDocument(
    data: ArrayBuffer,
    source: PdfSource,
    pageNumber = 1,
    zoom = 1,
  ): Promise<void> {
    this.currentPath = source.absolutePath;
    if (!source.absolutePath) {
      // 拿不到绝对路径（移动端、浏览器拖拽）时无法恢复，清掉旧记录避免下次打开错误的文件。
      console.warn(
        "[sidebar-pdf-reader] 无法获取该 PDF 的绝对路径，下次启动不会自动恢复：" +
          source.fileName,
      );
      this.persistence.forgetPdf();
    }
    await this.whenReady;
    await this.reader?.load(data, source.fileName, pageNumber, zoom);
    const state = this.reader?.getState();
    if (state?.status === "ready" && source.absolutePath) {
      this.persistence.rememberPdf(
        source.absolutePath,
        state.page,
        state.zoom,
      );
    }
  }

  choosePdfFromVault(): void {
    new PdfFileModal(this.app, (file) => {
      void this.openVaultFile(file);
    }).open();
  }

  private buildLayout(): void {
    this.toolbarEl = this.contentEl.createDiv({ cls: "pdf-toolbar" });
    this.toolbarEl.hidden = true;
    this.buildToolbar(this.toolbarEl);

    const body = this.contentEl.createDiv({ cls: "pdf-body" });

    this.emptyEl = body.createDiv({ cls: "pdf-empty" });
    this.buildEmptyState(this.emptyEl);

    this.scrollEl = body.createDiv({ cls: "pdf-scroll" });
    this.scrollEl.hidden = true;
    this.scrollEl.tabIndex = 0;

    this.loadingEl = body.createDiv({ cls: "pdf-status" });
    this.loadingEl.hidden = true;
    this.buildLoadingState(this.loadingEl);

    this.errorEl = body.createDiv({ cls: "pdf-status" });
    this.errorEl.hidden = true;
    this.buildErrorState(this.errorEl);

    this.fileInputEl = this.contentEl.createEl("input", {
      attr: {
        type: "file",
        accept: ".pdf,application/pdf",
      },
    });
    this.fileInputEl.addClass("pdf-hidden-input");
    this.fileInputEl.addEventListener("change", () => {
      const file = this.fileInputEl.files?.[0] ?? null;
      this.fileInputEl.value = "";
      if (file) {
        void this.openLocalFile(file);
      }
    });

    this.dropOverlayEl = this.contentEl.createDiv({ cls: "pdf-drop-overlay" });
    const dropIcon = this.dropOverlayEl.createDiv({ cls: "pdf-drop-icon" });
    setIcon(dropIcon, "file-down");
    this.dropOverlayEl.createDiv({ cls: "pdf-drop-text", text: "松开以打开 PDF" });

    this.registerDomEvent(this.contentEl, "dragover", (event) => {
      if (!this.hasPdfPayload(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
      this.contentEl.addClass("is-dragover");
    });
    this.registerDomEvent(this.contentEl, "dragleave", (event) => {
      const next = event.relatedTarget as Node | null;
      if (!next || !this.contentEl.contains(next)) {
        this.contentEl.removeClass("is-dragover");
      }
    });
    this.registerDomEvent(this.contentEl, "drop", (event) => {
      if (!this.hasPdfPayload(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.contentEl.removeClass("is-dragover");
      if (event.dataTransfer) {
        void this.handleDrop(event.dataTransfer);
      }
    });

    this.registerDomEvent(this.contentEl, "keydown", (event) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!this.reader || this.lastState?.status !== "ready") {
        return;
      }
      switch (event.key) {
        case "PageDown":
          event.preventDefault();
          this.reader.nextPage();
          break;
        case "PageUp":
          event.preventDefault();
          this.reader.prevPage();
          break;
        case "+":
        case "=":
          event.preventDefault();
          this.reader.zoomIn();
          break;
        case "-":
        case "_":
          event.preventDefault();
          this.reader.zoomOut();
          break;
        case "0":
          event.preventDefault();
          this.reader.fitWidth();
          break;
      }
    });
    this.registerDomEvent(this.scrollEl, "pointerdown", () => {
      this.scrollEl.focus({ preventScroll: true });
    });
  }

  private buildToolbar(toolbar: HTMLElement): void {
    const fileRow = toolbar.createDiv({ cls: "pdf-file-row" });
    const fileIcon = fileRow.createSpan({ cls: "pdf-file-icon" });
    setIcon(fileIcon, "file-text");
    this.fileNameEl = fileRow.createSpan({ cls: "pdf-file-name", text: "未打开 PDF" });
    const actions = fileRow.createDiv({ cls: "pdf-file-actions" });
    this.makeIconButton(actions, "folder-open", "打开本地 PDF 文件", () => this.pickLocalFile());
    this.makeIconButton(actions, "library", "从库中选择 PDF", () => this.choosePdfFromVault());
    this.makeIconButton(actions, "x", "关闭当前 PDF", () => {
      void this.clearDocument();
    });

    const controls = toolbar.createDiv({ cls: "pdf-controls" });

    const pageGroup = controls.createDiv({ cls: "pdf-group" });
    this.prevButtonEl = this.makeIconButton(pageGroup, "chevron-up", "上一页", () => {
      this.reader?.prevPage();
    });
    const pageBox = pageGroup.createDiv({ cls: "pdf-page-box" });
    this.pageInputEl = pageBox.createEl("input", {
      cls: "pdf-page-input",
      attr: {
        type: "text",
        inputmode: "numeric",
        "aria-label": "当前页码，输入页码后按回车跳转",
      },
    });
    this.pageInputEl.value = "1";
    pageBox.createSpan({ cls: "pdf-page-slash", text: "/" });
    this.pageTotalEl = pageBox.createSpan({ cls: "pdf-page-total", text: "0" });
    this.nextButtonEl = this.makeIconButton(pageGroup, "chevron-down", "下一页", () => {
      this.reader?.nextPage();
    });

    this.pageInputEl.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        this.jumpToTypedPage();
        this.pageInputEl.blur();
      } else if (event.key === "Escape") {
        this.pageInputEl.blur();
      }
    });
    this.pageInputEl.addEventListener("focus", () => this.pageInputEl.select());
    this.pageInputEl.addEventListener("blur", () => this.syncPageInput());

    const zoomGroup = controls.createDiv({ cls: "pdf-group" });
    this.zoomOutBtn = this.makeIconButton(zoomGroup, "zoom-out", "缩小", () => {
      this.reader?.zoomOut();
    });
    this.zoomLabelEl = zoomGroup.createEl("button", {
      cls: "pdf-zoom-label",
      text: "100%",
      attr: { type: "button", "aria-label": "当前缩放比例，点击恢复为适应宽度" },
    });
    this.zoomLabelEl.title = "点击恢复为适应宽度";
    this.zoomLabelEl.addEventListener("click", () => this.reader?.fitWidth());
    this.zoomInBtn = this.makeIconButton(zoomGroup, "zoom-in", "放大", () => {
      this.reader?.zoomIn();
    });
    this.fitBtn = this.makeIconButton(zoomGroup, "move-horizontal", "适应宽度", () => {
      this.reader?.fitWidth();
    });
  }

  private buildEmptyState(empty: HTMLElement): void {
    const card = empty.createDiv({ cls: "pdf-empty-card" });
    const icon = card.createDiv({ cls: "pdf-empty-icon" });
    setIcon(icon, "smile");
    card.createDiv({ cls: "pdf-empty-title", text: "在侧边栏阅读 PDF" });
    card.createDiv({
      cls: "pdf-empty-desc",
      text: "选择一个 PDF 文件，在右侧边栏里缩放、滚动翻阅。",
    });

    const primary = card.createEl("button", {
      cls: "pdf-primary-button",
      attr: { type: "button" },
    });
    const primaryIcon = primary.createSpan({ cls: "pdf-button-icon" });
    setIcon(primaryIcon, "file-up");
    primary.createSpan({ text: "选择 PDF 文件" });
    primary.addEventListener("click", () => this.pickLocalFile());

    const secondary = card.createEl("button", {
      cls: "pdf-secondary-button",
      attr: { type: "button" },
    });
    const secondaryIcon = secondary.createSpan({ cls: "pdf-button-icon" });
    setIcon(secondaryIcon, "library");
    secondary.createSpan({ text: "从库中选择" });
    secondary.addEventListener("click", () => this.choosePdfFromVault());

    card.createDiv({ cls: "pdf-empty-hint", text: "也可以把 PDF 拖到这里" });
  }

  private buildLoadingState(container: HTMLElement): void {
    const card = container.createDiv({ cls: "pdf-status-card" });
    card.createDiv({ cls: "pdf-spinner" });
    card.createDiv({ cls: "pdf-status-title", text: "正在打开 PDF…" });
    this.loadingTextEl = card.createDiv({ cls: "pdf-status-text", text: "" });
  }

  private buildErrorState(container: HTMLElement): void {
    const card = container.createDiv({ cls: "pdf-status-card" });
    const icon = card.createDiv({ cls: "pdf-status-icon" });
    setIcon(icon, "alert-circle");
    card.createDiv({ cls: "pdf-status-title", text: "无法打开 PDF" });
    this.errorTextEl = card.createDiv({ cls: "pdf-status-text", text: "" });
    const retry = card.createEl("button", {
      cls: "pdf-primary-button",
      attr: { type: "button" },
    });
    const retryIcon = retry.createSpan({ cls: "pdf-button-icon" });
    setIcon(retryIcon, "file-up");
    retry.createSpan({ text: "重新选择" });
    retry.addEventListener("click", () => this.pickLocalFile());
  }

  private makeIconButton(
    parent: HTMLElement,
    icon: string,
    label: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const button = parent.createEl("button", {
      cls: "pdf-icon-button",
      attr: {
        type: "button",
        "aria-label": label,
        title: label,
      },
    });
    setIcon(button, icon);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    return button;
  }

  private renderState(state: PdfReaderState): void {
    this.lastState = state;
    const hasDocument = state.status !== "idle";
    this.toolbarEl.hidden = !hasDocument;
    this.emptyEl.hidden = hasDocument;
    this.scrollEl.hidden = state.status !== "ready";
    this.loadingEl.hidden = state.status !== "loading";
    this.errorEl.hidden = state.status !== "error";

    this.fileNameEl.setText(state.fileName || "未打开 PDF");
    this.fileNameEl.title = this.currentPath || state.fileName || "";

    if (state.status === "loading") {
      const percent = state.progress !== null ? Math.round(state.progress * 100) + "%" : "";
      this.loadingTextEl.setText(
        percent ? state.fileName + " · " + percent : state.fileName || "正在解析文件…",
      );
    }

    if (state.status === "error") {
      this.errorTextEl.setText(state.error || "打开 PDF 时发生未知错误。");
    }

    const page = state.page || 1;
    const ready = state.status === "ready";
    if (ready && this.currentPath && page > 0) {
      this.persistence.rememberPdf(this.currentPath, page, state.zoom);
    }
    this.pageTotalEl.setText(ready ? String(state.pageCount) : "–");
    if (this.ownerDocument.activeElement !== this.pageInputEl) {
      this.pageInputEl.value = ready ? String(page) : "–";
    }
    this.zoomLabelEl.setText(Math.round(state.zoom * 100) + "%");
    this.zoomLabelEl.title =
      "当前缩放 " + Math.round(state.zoom * 100) + "%，点击恢复为适应宽度";

    this.prevButtonEl.disabled = !ready || page <= 1;
    this.nextButtonEl.disabled = !ready || page >= state.pageCount;
    this.pageInputEl.disabled = !ready;
    this.zoomOutBtn.disabled = !ready || state.zoom <= 0.5;
    this.zoomInBtn.disabled = !ready || state.zoom >= 4;
    this.zoomLabelEl.disabled = !ready;
    this.fitBtn.disabled = !ready;
  }

  private syncPageInput(): void {
    if (!this.lastState) {
      return;
    }
    if (this.ownerDocument.activeElement === this.pageInputEl) {
      return;
    }
    this.pageInputEl.value = String(this.lastState.page || 1);
  }

  private jumpToTypedPage(): void {
    if (!this.reader) {
      return;
    }
    const page = Number.parseInt(this.pageInputEl.value, 10);
    if (Number.isFinite(page)) {
      this.reader.goToPage(page);
    } else {
      this.syncPageInput();
    }
  }

  private get ownerDocument(): Document {
    return this.contentEl.ownerDocument;
  }

  private pickLocalFile(): void {
    this.fileInputEl.value = "";
    this.fileInputEl.click();
  }

  private async openLocalFile(file: File): Promise<void> {
    if (!this.isPdfFile(file)) {
      new Notice("仅支持 PDF 文件。");
      return;
    }
    const source = sourceForFile(this.app, file);
    if (source.vaultPath) {
      const target = this.app.vault.getAbstractFileByPath(source.vaultPath);
      if (
        target instanceof TFile &&
        target.extension.toLowerCase() === PDF_EXTENSION
      ) {
        await this.openVaultFile(target);
        return;
      }
    }
    try {
      const data = await file.arrayBuffer();
      await this.openDocument(data, source);
    } catch (error) {
      new Notice("读取 PDF 失败：" + this.errorMessage(error));
    }
  }

  private async clearDocument(): Promise<void> {
    this.currentPath = null;
    this.persistence.forgetPdf();
    await this.reader?.clear();
  }

  private isPdfFile(file: File): boolean {
    return (
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith("." + PDF_EXTENSION)
    );
  }

  private hasPdfPayload(data: DataTransfer | null): boolean {
    if (!data) {
      return false;
    }
    if (Array.from(data.types).includes("Files")) {
      return true;
    }
    for (const file of Array.from(data.files)) {
      if (this.isPdfFile(file)) {
        return true;
      }
    }
    try {
      const text = data.getData("text/plain") || data.getData("text/uri-list");
      return /\.pdf(?:$|[\r\n?#])/i.test(text);
    } catch {
      return false;
    }
  }

  private async handleDrop(data: DataTransfer): Promise<void> {
    let text = "";
    try {
      text = data.getData("text/plain") || data.getData("text/uri-list");
    } catch {
      text = "";
    }
    const droppedPath = this.parseDroppedPath(text);
    const looksAbsolute =
      /^file:\/\//i.test(droppedPath) || isAbsolutePath(droppedPath);
    if (looksAbsolute) {
      const absolute = normalizeAbsolutePath(droppedPath);
      if (absolute && (await this.openAbsolutePath(absolute, 1, 1, true))) {
        return;
      }
    }

    const file = Array.from(data.files).find((candidate) => this.isPdfFile(candidate));
    if (file) {
      await this.openLocalFile(file);
      return;
    }

    const vaultPath = droppedPath.replace(/^[\\/]+/, "");
    if (vaultPath) {
      const direct = this.app.vault.getAbstractFileByPath(vaultPath);
      if (direct instanceof TFile && direct.extension.toLowerCase() === PDF_EXTENSION) {
        await this.openVaultFile(direct);
        return;
      }
      const matches = this.app.vault
        .getFiles()
        .filter(
          (candidate) =>
            candidate.extension.toLowerCase() === PDF_EXTENSION &&
            (candidate.name === vaultPath ||
              candidate.path.endsWith("/" + vaultPath)),
        );
      if (matches.length === 1) {
        await this.openVaultFile(matches[0]);
        return;
      }
    }
    new Notice("没有识别到可打开的 PDF 文件。");
  }

  private parseDroppedPath(text: string): string {
    let value = text.split(/\r?\n/)[0].trim();
    if (!value) {
      return "";
    }
    const wiki = value.match(/^!?\[\[([^\]|#]+)/);
    if (wiki) {
      value = wiki[1];
    }
    if (value.startsWith("obsidian://")) {
      try {
        const url = new URL(value);
        value = url.searchParams.get("path") || url.searchParams.get("file") || "";
      } catch {
        value = "";
      }
    }
    return value.trim();
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }
    return String(error);
  }
}

class PdfFileModal extends FuzzySuggestModal<TFile> {
  private readonly onChoose: (file: TFile) => void;

  constructor(app: App, onChoose: (file: TFile) => void) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder("选择库中的 PDF 文件…");
    this.emptyStateText = "当前库里没有 PDF 文件。";
  }

  getItems(): TFile[] {
    return this.app.vault
      .getFiles()
      .filter((file) => file.extension.toLowerCase() === PDF_EXTENSION)
      .sort((left, right) => left.path.localeCompare(right.path));
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  onChooseItem(file: TFile): void {
    this.onChoose(file);
  }
}
