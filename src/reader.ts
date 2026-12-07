import { loadPdfJs } from "obsidian";

export type PdfReaderStatus = "idle" | "loading" | "ready" | "error";

export interface PdfReaderState {
  status: PdfReaderStatus;
  fileName: string;
  page: number;
  pageCount: number;
  zoom: number;
  progress: number | null;
  error: string | null;
}

interface PdfViewport {
  width: number;
  height: number;
}

interface PdfRenderTask {
  promise: Promise<void>;
  cancel(): void;
}

interface PdfPageProxy {
  getViewport(params: { scale: number }): PdfViewport;
  render(params: Record<string, unknown>): PdfRenderTask;
}

interface PdfDocumentProxy {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageProxy>;
  destroy(): Promise<void>;
}

interface PdfLoadingTask {
  promise: Promise<PdfDocumentProxy>;
  onProgress?: (progress: { loaded: number; total: number }) => void;
  destroy(): Promise<void>;
}

interface PageEntry {
  number: number;
  el: HTMLElement;
  aspect: number | null;
  canvas: HTMLCanvasElement | null;
  rendered: boolean;
  rendering: boolean;
  renderId: number;
  renderTask: PdfRenderTask | null;
}

interface ScrollAnchor {
  page: number;
  ratio: number;
}

const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const BASE_PADDING = 24;
const PRELOAD_MARGIN = 800;

const INITIAL_STATE: PdfReaderState = {
  status: "idle",
  fileName: "",
  page: 0,
  pageCount: 0,
  zoom: 1,
  progress: null,
  error: null,
};

export class PdfReader {
  onStateChange: ((state: PdfReaderState) => void) | null = null;

  private readonly host: HTMLElement;
  private readonly ownerDocument: Document;
  private readonly pagesEl: HTMLDivElement;
  private readonly observer: IntersectionObserver;
  private readonly resizeObserver: ResizeObserver;

  private entries: PageEntry[] = [];
  private pageTops: number[] = [];
  private pdf: PdfDocumentProxy | null = null;
  private loadingTask: PdfLoadingTask | null = null;
  private state: PdfReaderState = { ...INITIAL_STATE };

  private epoch = 0;
  private zoom = 1;
  private baseWidth = 320;
  private firstAspect = 1.414;
  private lastWidth = 0;
  private lastWheelZoom = 0;
  private scrollRaf = 0;
  private resizeTimer = 0;
  private destroyed = false;

  constructor(host: HTMLElement) {
    this.host = host;
    this.ownerDocument = host.ownerDocument;
    this.pagesEl = this.ownerDocument.createElement("div");
    this.pagesEl.className = "pdf-pages";
    this.host.appendChild(this.pagesEl);

    this.observer = new IntersectionObserver(this.handleIntersect, {
      root: this.host,
      rootMargin: PRELOAD_MARGIN + "px 0px",
      threshold: 0,
    });
    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.host);
    this.host.addEventListener("scroll", this.handleScroll, { passive: true });
    this.host.addEventListener("wheel", this.handleWheel, { passive: false });
  }

  getState(): PdfReaderState {
    return this.state;
  }

  async load(data: ArrayBuffer, fileName: string): Promise<void> {
    if (this.destroyed) {
      return;
    }
    const epoch = ++this.epoch;
    this.setState({
      status: "loading",
      fileName,
      page: 0,
      pageCount: 0,
      progress: null,
      error: null,
    });
    await this.disposeDocument();
    if (epoch !== this.epoch || this.destroyed) {
      return;
    }
    this.resetPages();
    this.zoom = 1;

    try {
      const pdfjs = await loadPdfJs();
      if (epoch !== this.epoch || this.destroyed) {
        return;
      }
      const task = pdfjs.getDocument({
        data: new Uint8Array(data),
        isEvalSupported: false,
      }) as PdfLoadingTask;
      this.loadingTask = task;
      task.onProgress = (progress) => {
        if (epoch !== this.epoch) {
          return;
        }
        const total = progress.total > 0 ? progress.total : 0;
        this.setState({
          progress: total > 0 ? Math.min(1, progress.loaded / total) : null,
        });
      };

      const pdf = await task.promise;
      if (epoch !== this.epoch || this.destroyed) {
        void task.destroy().catch(() => undefined);
        return;
      }
      this.pdf = pdf;
      if (!pdf.numPages || pdf.numPages < 1) {
        throw new Error("PDF 中没有可显示的页面。");
      }

      const firstPage = await pdf.getPage(1);
      if (epoch !== this.epoch || this.destroyed) {
        return;
      }
      const firstViewport = firstPage.getViewport({ scale: 1 });
      this.firstAspect = firstViewport.width > 0 ? firstViewport.height / firstViewport.width : 1.414;
      this.updateBaseWidth();
      this.lastWidth = this.host.clientWidth;
      this.buildPages(pdf.numPages);
      this.applySizes(null, false);
      this.measure();
      this.setState({
        status: "ready",
        page: 1,
        pageCount: pdf.numPages,
        zoom: 1,
        progress: null,
        error: null,
      });
      this.renderVisibleNow();
      const fit = () => {
        if (epoch === this.epoch) {
          this.refitWidth(true);
        }
      };
      requestAnimationFrame(fit);
      window.setTimeout(fit, 250);
      window.setTimeout(fit, 700);
    } catch (error) {
      if (epoch !== this.epoch || this.destroyed) {
        return;
      }
      this.setState({
        status: "error",
        page: 0,
        pageCount: 0,
        progress: null,
        error: this.describeError(error),
      });
    }
  }

  async clear(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    const epoch = ++this.epoch;
    await this.disposeDocument();
    if (epoch !== this.epoch || this.destroyed) {
      return;
    }
    this.resetPages();
    this.setState({
      status: "idle",
      fileName: "",
      page: 0,
      pageCount: 0,
      progress: null,
      error: null,
    });
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.epoch++;
    if (this.scrollRaf) {
      cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = 0;
    }
    window.clearTimeout(this.resizeTimer);
    this.observer.disconnect();
    this.resizeObserver.disconnect();
    this.host.removeEventListener("scroll", this.handleScroll);
    this.host.removeEventListener("wheel", this.handleWheel);
    this.releaseAll();
    const task = this.loadingTask;
    const pdf = this.pdf;
    this.loadingTask = null;
    this.pdf = null;
    if (task) {
      void task.destroy().catch(() => undefined);
    } else if (pdf) {
      void pdf.destroy().catch(() => undefined);
    }
    this.pagesEl.remove();
  }

  zoomIn(): void {
    this.stepZoom(1);
  }

  zoomOut(): void {
    this.stepZoom(-1);
  }

  fitWidth(): void {
    this.setZoom(1);
  }

  setZoom(value: number): void {
    if (this.state.status !== "ready") {
      return;
    }
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
    if (Math.abs(zoom - this.zoom) < 0.005) {
      return;
    }
    const anchor = this.captureAnchor();
    this.zoom = zoom;
    this.applySizes(anchor, true);
    this.setState({ zoom });
    this.updateCurrentPage();
  }

  goToPage(pageNumber: number): void {
    if (this.state.status !== "ready" || !this.entries.length) {
      return;
    }
    const page = Math.min(this.entries.length, Math.max(1, Math.round(pageNumber)));
    const entry = this.entries[page - 1];
    const top = this.pageTops[page - 1] ?? entry.el.offsetTop;
    this.host.scrollTop = Math.max(0, top - 4);
    this.updateCurrentPage();
  }

  nextPage(): void {
    if (this.state.status !== "ready") {
      return;
    }
    this.goToPage((this.state.page || 1) + 1);
  }

  prevPage(): void {
    if (this.state.status !== "ready") {
      return;
    }
    this.goToPage((this.state.page || 1) - 1);
  }

  private updateBaseWidth(): void {
    this.baseWidth = Math.max(160, this.host.clientWidth - BASE_PADDING);
  }

  private refitWidth(force = false): void {
    if (this.destroyed || this.state.status !== "ready") {
      return;
    }
    const width = this.host.clientWidth;
    if (width <= 0) {
      return;
    }
    const expectedBase = Math.max(160, width - BASE_PADDING);
    if (Math.abs(expectedBase - this.baseWidth) < 2) {
      this.lastWidth = width;
      return;
    }
    if (!force && Math.abs(width - this.lastWidth) < 2) {
      return;
    }
    const anchor = this.captureAnchor();
    this.lastWidth = width;
    this.updateBaseWidth();
    this.applySizes(anchor, true);
    this.updateCurrentPage();
  }

  private pageWidth(): number {
    return Math.max(120, Math.round(this.baseWidth * this.zoom));
  }

  private buildPages(count: number): void {
    this.observer.disconnect();
    const fragment = this.ownerDocument.createDocumentFragment();
    for (let index = 1; index <= count; index++) {
      const el = this.ownerDocument.createElement("div");
      el.className = "pdf-page";
      el.dataset.page = String(index);
      const entry: PageEntry = {
        number: index,
        el,
        aspect: null,
        canvas: null,
        rendered: false,
        rendering: false,
        renderId: 0,
        renderTask: null,
      };
      this.entries.push(entry);
      fragment.appendChild(el);
      this.observer.observe(el);
    }
    this.pagesEl.appendChild(fragment);
  }

  private resetPages(): void {
    this.observer.disconnect();
    this.entries = [];
    this.pageTops = [];
    this.pagesEl.replaceChildren();
    this.host.scrollTop = 0;
  }

  private applySizes(anchor: ScrollAnchor | null, rerender: boolean): void {
    const width = this.pageWidth();
    for (const entry of this.entries) {
      const aspect = entry.aspect ?? this.firstAspect;
      entry.el.style.width = width + "px";
      entry.el.style.height = Math.max(1, Math.round(width * aspect)) + "px";
    }
    if (rerender) {
      this.releaseAll();
      this.measure();
      this.restoreAnchor(anchor);
      this.renderVisibleNow();
    } else {
      this.measure();
    }
  }

  private measure(): void {
    this.pageTops = this.entries.map((entry) => entry.el.offsetTop);
  }

  private captureAnchor(): ScrollAnchor | null {
    if (!this.entries.length) {
      return null;
    }
    const page = this.computeCurrentPage() || 1;
    const entry = this.entries[Math.min(page, this.entries.length) - 1];
    const height = entry.el.offsetHeight;
    const ratio = height > 0 ? (this.host.scrollTop - entry.el.offsetTop) / height : 0;
    return {
      page: entry.number,
      ratio: Math.min(1, Math.max(0, ratio)),
    };
  }

  private restoreAnchor(anchor: ScrollAnchor | null): void {
    if (!anchor) {
      return;
    }
    const entry = this.entries[Math.min(anchor.page, this.entries.length) - 1];
    if (!entry) {
      return;
    }
    this.host.scrollTop = Math.max(0, entry.el.offsetTop + anchor.ratio * entry.el.offsetHeight);
  }

  private computeCurrentPage(): number {
    const count = this.entries.length;
    if (!count) {
      return 0;
    }
    if (this.host.scrollHeight - this.host.scrollTop - this.host.clientHeight < 4) {
      return count;
    }
    const probe = this.host.scrollTop + this.host.clientHeight * 0.33;
    let page = 1;
    for (let index = 0; index < count; index++) {
      const top = this.pageTops[index] ?? 0;
      if (top <= probe) {
        page = index + 1;
      } else {
        break;
      }
    }
    return page;
  }

  private updateCurrentPage(): void {
    const page = this.computeCurrentPage();
    if (page > 0 && page !== this.state.page) {
      this.setState({ page });
    }
  }

  private stepZoom(direction: number): void {
    if (direction > 0) {
      let next = MAX_ZOOM;
      for (const step of ZOOM_STEPS) {
        if (step > this.zoom + 0.001) {
          next = step;
          break;
        }
      }
      this.setZoom(next);
    } else {
      let previous = MIN_ZOOM;
      for (let index = ZOOM_STEPS.length - 1; index >= 0; index--) {
        const step = ZOOM_STEPS[index];
        if (step < this.zoom - 0.001) {
          previous = step;
          break;
        }
      }
      this.setZoom(previous);
    }
  }

  private renderVisibleNow(): void {
    if (!this.pdf || this.state.status !== "ready") {
      return;
    }
    const from = this.host.scrollTop - PRELOAD_MARGIN;
    const to = this.host.scrollTop + this.host.clientHeight + PRELOAD_MARGIN;
    for (const entry of this.entries) {
      const top = entry.el.offsetTop;
      if (top < to && top + entry.el.offsetHeight > from) {
        void this.renderEntry(entry);
      }
    }
  }

  private async renderEntry(entry: PageEntry): Promise<void> {
    const pdf = this.pdf;
    if (!pdf || entry.rendered || entry.rendering || this.destroyed) {
      return;
    }
    const epoch = this.epoch;
    const renderId = ++entry.renderId;
    entry.rendering = true;
    entry.el.classList.add("is-rendering");
    entry.el.querySelectorAll("canvas").forEach((canvas) => canvas.classList.add("is-stale"));

    try {
      const page = await pdf.getPage(entry.number);
      if (epoch !== this.epoch || entry.renderId !== renderId || this.destroyed) {
        return;
      }
      const base = page.getViewport({ scale: 1 });
      if (base.width <= 0 || base.height <= 0) {
        throw new Error("页面尺寸无效。");
      }
      entry.aspect = base.height / base.width;
      const width = this.pageWidth();
      const height = Math.max(1, Math.round(width * entry.aspect));
      entry.el.style.height = height + "px";
      this.measure();

      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const outputWidth = Math.max(1, Math.floor(width * pixelRatio));
      const outputHeight = Math.max(1, Math.floor(height * pixelRatio));
      const canvas = this.ownerDocument.createElement("canvas");
      canvas.className = "pdf-canvas";
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      canvas.style.opacity = "0";
      entry.el.appendChild(canvas);

      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        throw new Error("无法创建 PDF 画布。");
      }
      const viewport = page.getViewport({ scale: outputWidth / base.width });
      const task = page.render({
        canvasContext: context,
        viewport,
        background: "#ffffff",
      });
      entry.renderTask = task;
      await task.promise;

      if (epoch !== this.epoch || entry.renderId !== renderId || this.destroyed) {
        canvas.remove();
        return;
      }
      entry.el.querySelectorAll("canvas").forEach((existing) => {
        if (existing !== canvas) {
          existing.remove();
        }
      });
      canvas.style.opacity = "1";
      entry.canvas = canvas;
      entry.rendered = true;
      entry.el.classList.add("is-rendered");
    } catch (error) {
      entry.el.querySelectorAll("canvas").forEach((canvas) => canvas.remove());
      if (!this.isCancellation(error) && epoch === this.epoch) {
        console.warn("[sidebar-pdf-reader] 渲染页面失败：第 " + entry.number + " 页", error);
      }
    } finally {
      if (entry.renderId === renderId) {
        entry.rendering = false;
        entry.renderTask = null;
        entry.el.classList.remove("is-rendering");
      }
    }
  }

  private releaseEntry(entry: PageEntry): void {
    entry.renderId++;
    entry.rendering = false;
    entry.rendered = false;
    entry.canvas = null;
    entry.el.classList.remove("is-rendered");
    entry.el.classList.remove("is-rendering");
    if (entry.renderTask) {
      try {
        entry.renderTask.cancel();
      } catch {
        // 页面已经结束渲染。
      }
    }
    entry.renderTask = null;
    entry.el.querySelectorAll("canvas").forEach((canvas) => canvas.remove());
  }

  private releaseAll(): void {
    for (const entry of this.entries) {
      this.releaseEntry(entry);
    }
  }

  private async disposeDocument(): Promise<void> {
    this.observer.disconnect();
    this.releaseAll();
    const task = this.loadingTask;
    const pdf = this.pdf;
    this.loadingTask = null;
    this.pdf = null;
    if (task) {
      try {
        await task.destroy();
      } catch {
        // 加载任务可能已被取消。
      }
    } else if (pdf) {
      try {
        await pdf.destroy();
      } catch {
        // 文档可能已被销毁。
      }
    }
  }

  private setState(patch: Partial<PdfReaderState>): void {
    if (this.destroyed) {
      return;
    }
    this.state = { ...this.state, ...patch };
    this.onStateChange?.(this.state);
  }

  private describeError(error: unknown): string {
    const typed = error as { name?: string; message?: string } | null;
    const name = typed?.name ?? "";
    if (name === "PasswordException") {
      return "这个 PDF 受密码保护，暂不支持输入密码。";
    }
    if (name === "InvalidPDFException") {
      return "文件不是有效的 PDF，可能已经损坏。";
    }
    if (name === "MissingPDFException") {
      return "找不到这个 PDF 文件。";
    }
    if (typed?.message) {
      return "打开失败：" + typed.message;
    }
    return "打开 PDF 时发生未知错误。";
  }

  private isCancellation(error: unknown): boolean {
    const name = (error as { name?: string } | null)?.name;
    return name === "RenderingCancelledException" || name === "AbortException";
  }

  private readonly handleScroll = (): void => {
    if (this.scrollRaf) {
      return;
    }
    this.scrollRaf = requestAnimationFrame(() => {
      this.scrollRaf = 0;
      if (!this.destroyed) {
        this.updateCurrentPage();
      }
    });
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || this.state.status !== "ready") {
      return;
    }
    event.preventDefault();
    const now = Date.now();
    if (now - this.lastWheelZoom < 90) {
      return;
    }
    this.lastWheelZoom = now;
    this.stepZoom(event.deltaY < 0 ? 1 : -1);
  };

  private readonly handleResize = (): void => {
    if (this.destroyed || this.state.status !== "ready") {
      return;
    }
    const width = this.host.clientWidth;
    if (Math.abs(width - this.lastWidth) < 2) {
      return;
    }
    window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      if (this.destroyed || this.state.status !== "ready") {
        return;
      }
      this.refitWidth();
    }, 120);
  };

  private readonly handleIntersect = (records: IntersectionObserverEntry[]): void => {
    for (const record of records) {
      const entry = this.entries.find((candidate) => candidate.el === record.target);
      if (!entry) {
        continue;
      }
      if (record.isIntersecting) {
        void this.renderEntry(entry);
      } else if (entry.rendered || entry.rendering) {
        this.releaseEntry(entry);
      }
    }
  };
}
