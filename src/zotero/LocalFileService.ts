interface LocalScope {
  scopeId: string;
  label: string;
  kind: "files" | "folder";
  roots: string[];
}

export interface LocalFileEntry {
  fileId: string;
  name: string;
  relativePath: string;
  kind: "file" | "folder";
  size: number;
  modifiedAt?: string;
  revision: string;
  directory: boolean;
}

/**
 * User-granted local file access. Paths never cross the tool boundary: the
 * model receives opaque scope/file ids, and only explicit list/read/import
 * calls can touch the selected roots.
 */
export class LocalFileService {
  private readonly scopes = new Map<string, LocalScope>();
  private readonly filePaths = new Map<string, string>();
  private counter = 0;

  public async choose(kind: "files" | "folder"): Promise<
    | { success: false; cancelled: true }
    | {
        success: true;
        scope: { scopeId: string; label: string; kind: "files" | "folder" };
      }
  > {
    const picker = makePicker();
    picker.init(
      Zotero.getMainWindow(),
      kind === "folder" ? "Select a folder" : "Select files",
      kind === "folder" ? picker.modeGetFolder : picker.modeOpenMultiple,
    );
    const roots = await new Promise<string[]>((resolve) => {
      picker.open((result: number) => {
        if (result !== picker.returnOK) {
          resolve([]);
          return;
        }
        const paths: string[] = [];
        if (kind === "folder") {
          const file = picker.file;
          if (file?.path) paths.push(file.path);
        } else {
          for (const file of picker.files ?? []) {
            if (file?.path) paths.push(file.path);
          }
        }
        resolve(paths);
      });
    });
    if (!roots.length) return { success: false, cancelled: true };
    this.counter += 1;
    const scopeId = `lf-${Date.now().toString(36)}-${this.counter}`;
    const scope: LocalScope = {
      scopeId,
      kind,
      label: roots.map((root) => basename(root)).join(", "),
      roots,
    };
    this.scopes.set(scopeId, scope);
    return {
      success: true,
      scope: { scopeId, label: scope.label, kind },
    };
  }

  public async list(
    scopeId: string,
    options: {
      directoryId?: string;
      query?: string;
      recursive?: boolean;
      offset?: number;
      limit?: number;
    } = {},
  ): Promise<{
    success: boolean;
    scopeId: string;
    entries: LocalFileEntry[];
    offset: number;
    nextOffset?: number;
    partial: boolean;
    skipped: number;
  }> {
    const scope = this.scopes.get(scopeId);
    if (!scope) throw new Error("Unknown local-file scope.");
    const files = options.directoryId
      ? await this.walkSubdirectory(
          scope,
          options.directoryId,
          Boolean(options.recursive),
        )
      : await this.walk(scope, Boolean(options.recursive));
    const filtered = files.filter((file) => {
      const query = String(options.query ?? "").toLowerCase();
      return query ? file.name.toLowerCase().includes(query) : true;
    });
    const offset = Math.max(0, Number(options.offset ?? 0));
    const limit = Math.max(1, Math.min(200, Number(options.limit ?? 50)));
    const entries = filtered.slice(offset, offset + limit);
    const nextOffset =
      offset + limit < filtered.length ? offset + limit : undefined;
    return {
      success: true,
      scopeId,
      entries,
      offset,
      nextOffset,
      partial: Boolean(nextOffset),
      skipped: 0,
    };
  }

  private fileForScope(scopeId: string, fileId: string): string {
    const scope = this.scopes.get(scopeId);
    const path = this.filePaths.get(fileId);
    if (!scope || !path) throw new Error("Unknown local file.");
    if (!scope.roots.some((root) => isInside(path, root))) {
      throw new Error("File is outside the granted scope.");
    }
    return path;
  }

  public async read(
    scopeId: string,
    fileId: string,
    options: {
      offset?: number;
      maxChars?: number;
      startPage?: number;
      endPage?: number;
    } = {},
  ): Promise<Record<string, unknown>> {
    const path = this.fileForScope(scopeId, fileId);
    const name = basename(path);
    const stat = await IOUtils.stat(path);
    if (name.toLowerCase().endsWith(".pdf")) {
      if (Number(stat.size ?? 0) > 40 * 1024 * 1024) {
        throw new Error("Local PDF is larger than the 40 MiB limit.");
      }
      let pages: string[];
      try {
        pages = await readLocalPDF(path);
      } catch (error) {
        throw new Error(
          `Local PDF extraction failed: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      const start = Math.max(1, Number(options.startPage ?? 1));
      const end = Math.min(
        start + 4,
        Math.max(start, Number(options.endPage ?? start)),
      );
      const selected = pages.slice(start - 1, end);
      const content = selected.join("\n\n");
      return {
        success: true,
        scopeId,
        fileId,
        name,
        revision: String(stat.lastModified),
        format: "pdf",
        content,
        offset: 0,
        totalChars: content.length,
        truncated: false,
        partial: end > pages.length,
        startPage: start,
        endPage: Math.min(end, pages.length),
        pageCount: pages.length,
      };
    }
    if (Number(stat.size ?? 0) > 1024 * 1024) {
      throw new Error("Local text file is larger than the 1 MiB limit.");
    }
    const text = await IOUtils.readUTF8(path);
    const offset = Math.max(0, Number(options.offset ?? 0));
    const maxChars = Math.max(
      1,
      Math.min(16000, Number(options.maxChars ?? 12000)),
    );
    const content = text.slice(offset, offset + maxChars);
    return {
      success: true,
      scopeId,
      fileId,
      name,
      revision: String(stat.lastModified),
      format: "text",
      content,
      offset,
      totalChars: text.length,
      truncated: offset + maxChars < text.length,
      partial: offset + maxChars < text.length,
      nextOffset:
        offset + maxChars < text.length ? offset + maxChars : undefined,
    };
  }

  public async importAttachment(
    scopeId: string,
    fileId: string,
    parentItemId: number,
    title?: string,
  ): Promise<{
    success: boolean;
    created: 0 | 1;
    attachmentId?: number;
    duplicate: boolean;
    error?: string;
  }> {
    const path = this.fileForScope(scopeId, fileId);
    const parent = await Zotero.Items.getAsync(parentItemId);
    if (!parent) throw new Error("Parent item not found.");
    try {
      const attachment = await Zotero.Attachments.importFromFile({
        file: path,
        parentItemID: parentItemId,
        ...(title ? { title } : {}),
      } as never);
      return {
        success: Boolean(attachment),
        created: attachment ? 1 : 0,
        attachmentId: attachment?.id,
        duplicate: false,
      };
    } catch (error) {
      return {
        success: false,
        created: 0,
        duplicate: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async walkSubdirectory(
    scope: LocalScope,
    directoryId: string,
    recursive: boolean,
  ): Promise<LocalFileEntry[]> {
    const path = this.filePaths.get(directoryId);
    if (!path) throw new Error("Unknown local directory id.");
    const inside = scope.roots.some((root) => isInside(path, root));
    if (!inside) throw new Error("Directory is outside the granted scope.");
    const stat = await IOUtils.stat(path);
    if (stat.type !== "directory") {
      throw new Error("directoryId does not refer to a directory.");
    }
    const result: LocalFileEntry[] = [];
    await walkDirectory(path, recursive, result, this);
    return result;
  }

  private async walk(
    scope: LocalScope,
    recursive: boolean,
  ): Promise<LocalFileEntry[]> {
    const result: LocalFileEntry[] = [];
    for (const root of scope.roots) {
      const stat = await IOUtils.stat(root);
      if (stat.type === "directory") {
        await walkDirectory(root, recursive, result, this);
      } else {
        result.push(this.describeFile(root, stat.size, stat.lastModified));
      }
    }
    return result;
  }

  public describeFile(
    path: string,
    size?: number,
    modifiedAt?: number,
  ): LocalFileEntry {
    return {
      fileId: this.registerPath(path),
      name: basename(path),
      relativePath: basename(path),
      kind: "file",
      size: Number(size ?? 0),
      modifiedAt: modifiedAt ? new Date(modifiedAt).toISOString() : undefined,
      revision: String(modifiedAt ?? ""),
      directory: false,
    };
  }

  public registerPath(path: string): string {
    this.counter += 1;
    const fileId = `file-${Date.now().toString(36)}-${this.counter}`;
    this.filePaths.set(fileId, path);
    return fileId;
  }
}

async function walkDirectory(
  path: string,
  recursive: boolean,
  result: LocalFileEntry[],
  service: LocalFileService,
): Promise<void> {
  const children = await IOUtils.getChildren(path);
  for (const child of children) {
    if (/(^|\/)\.?[^/]+$/.test(child) && basename(child).startsWith(".")) {
      continue;
    }
    const stat = await IOUtils.stat(child);
    if (stat.type === "directory") {
      result.push({
        fileId: service.registerPath(child),
        name: basename(child),
        relativePath: basename(child),
        kind: "folder",
        size: 0,
        revision: String(stat.lastModified ?? ""),
        directory: true,
      });
      if (recursive) {
        await walkDirectory(child, true, result, service);
      }
      continue;
    }
    result.push(service.describeFile(child, stat.size, stat.lastModified));
  }
}

async function readLocalPDF(path: string): Promise<string[]> {
  const bytes = await IOUtils.read(path);
  const mainWindow = Zotero.getMainWindow();
  const pdfjs = (await mainWindow.eval(
    'import("resource://zotero/reader/pdf/build/pdf.mjs")',
  )) as {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (options: { data: Uint8Array }) => {
      promise: Promise<{
        numPages: number;
        getPage: (page: number) => Promise<{
          getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
        }>;
      }>;
    };
  };
  pdfjs.GlobalWorkerOptions.workerSrc =
    "resource://zotero/reader/pdf/build/pdf.worker.mjs";
  const document = await pdfjs.getDocument({ data: bytes }).promise;
  const pages: string[] = [];
  for (let page = 1; page <= document.numPages; page += 1) {
    const pageObject = await document.getPage(page);
    const content = await pageObject.getTextContent();
    pages.push(content.items.map((item) => item.str ?? "").join(" "));
  }
  return pages;
}

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function makePicker(): {
  init: (window: Window, title: string, mode: number) => void;
  open: (callback: (result: number) => void) => void;
  modeGetFolder: number;
  modeOpenMultiple: number;
  returnOK: number;
  file?: { path: string };
  files?: Array<{ path: string }>;
} {
  const global = globalThis as unknown as {
    Cc: Record<string, { createInstance: (iface: unknown) => unknown }>;
    Ci: {
      nsIFilePicker: {
        modeGetFolder: number;
        modeOpenMultiple: number;
        returnOK: number;
      };
    };
  };
  const picker = global.Cc["@mozilla.org/filepicker;1"].createInstance(
    global.Ci.nsIFilePicker,
  ) as ReturnType<typeof makePicker>;
  return Object.assign(picker, {
    modeGetFolder: global.Ci.nsIFilePicker.modeGetFolder,
    modeOpenMultiple: global.Ci.nsIFilePicker.modeOpenMultiple,
    returnOK: global.Ci.nsIFilePicker.returnOK,
  });
}

function isInside(path: string, root: string): boolean {
  const normalizedPath = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalizedRoot = root.replace(/\\/g, "/").replace(/\/+$/, "");
  return (
    normalizedPath === normalizedRoot ||
    normalizedPath.startsWith(`${normalizedRoot}/`)
  );
}
