import { OpenAIClient } from "../llm/OpenAIClient";
import { CitationService } from "../citation/CitationService";
import type { ZoteroService } from "../zotero/ZoteroService";
import { logError } from "../utils/log";

export interface PageAnalysis {
  attachmentId: number;
  page: number;
  pageLabel?: string;
  analysis: string;
  imageAvailable: boolean;
  citationMarker: string;
}

/**
 * Vision layer for PDF pages. It captures the visible PDF.js canvas when a
 * Reader is open and sends that image to a multimodal model. When no canvas is
 * available it degrades explicitly to page text (never claims visual evidence).
 */
export class VisionService {
  private readonly client = new OpenAIClient();

  constructor(
    private readonly zotero: ZoteroService,
    private readonly citations: CitationService,
  ) {}

  public async analyzePage(
    attachmentId: number,
    page: number,
    question: string,
  ): Promise<PageAnalysis> {
    const image = this.capturePage(attachmentId, page);
    const pageText = await this.pageText(attachmentId, page);
    let analysis = "";
    if (image) {
      analysis = await this.client.completeWithImage(
        `请仅根据这张 PDF 第 ${page} 页截图回答问题：${question}`,
        image,
      );
    } else if (pageText) {
      analysis = await this.client.complete([
        {
          role: "user",
          content:
            `无法获取页面图像，下面是 PDF 第 ${page} 页的文本层。` +
            `请说明这是文本证据而非视觉证据，并回答问题：${question}\n\n${pageText}`,
        },
      ]);
    }
    if (!analysis.trim()) {
      analysis = pageText
        ? `页面文本证据（非视觉）：${pageText.slice(0, 1200)}`
        : "该页没有可用的文本或图像证据。";
    }
    const citation = this.citations.register({
      attachmentId,
      page,
      quote: analysis.slice(0, 800),
      title: this.zotero.itemTitle(attachmentId),
    });
    return {
      attachmentId,
      page,
      pageLabel: String(page),
      analysis,
      imageAvailable: Boolean(image),
      citationMarker: citation.marker,
    };
  }

  private capturePage(attachmentId: number, page: number): string | undefined {
    try {
      const reader = Zotero.Reader.getActiveReader();
      if (!reader || Number(reader.itemID) !== attachmentId) return undefined;
      const document = reader._iframeWindow?.document;
      if (!document) return undefined;
      const pageNodes = [
        ...document.querySelectorAll(
          `.page[data-page-number="${page}"] canvas`,
        ),
      ] as HTMLCanvasElement[];
      const canvas =
        pageNodes.find((node) => node.width > 0 && node.height > 0) ??
        ([...document.querySelectorAll("canvas")].find(
          (node) => node.width > 0 && node.height > 0,
        ) as HTMLCanvasElement | undefined);
      return canvas?.toDataURL("image/jpeg", 0.78);
    } catch (error) {
      logError("[ZoteroScribe] PDF page capture failed", error);
      return undefined;
    }
  }

  private async pageText(attachmentId: number, page: number): Promise<string> {
    try {
      const documents = await this.zotero.pdf2documents(attachmentId, {
        startPageIndex: page - 1,
        endPageIndex: page - 1,
      });
      return documents[0]?.pageContent ?? "";
    } catch {
      return "";
    }
  }
}
