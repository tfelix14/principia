import { AgyUsageData, WorkbenchState } from '../types/workbench';

export const bridgeClient = {
  isElectron(): boolean {
    return Boolean(window.principiaAPI?.isElectron);
  },

  minimize() {
    window.principiaAPI?.minimize();
  },

  toggleMaximize() {
    window.principiaAPI?.toggleMaximize();
  },

  close() {
    window.principiaAPI?.close();
  },

  async isMaximized(): Promise<boolean> {
    if (window.principiaAPI?.isMaximized) {
      return window.principiaAPI.isMaximized();
    }
    return false;
  },

  onMaximizedChange(cb: (isMax: boolean) => void): () => void {
    if (window.principiaAPI?.onMaximizedChange) {
      return window.principiaAPI.onMaximizedChange(cb);
    }
    return () => {};
  },

  async scanBooks(dirs?: string[]) {
    if (window.principiaAPI?.scanBooks) {
      return window.principiaAPI.scanBooks(dirs);
    }
    try {
      const res = await fetch('/api/books/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dirs }),
      });
      if (!res.ok) return [];
      return await res.json();
    } catch {
      return [];
    }
  },

  async readFileBuffer(filePath: string): Promise<ArrayBuffer | null> {
    if (window.principiaAPI?.readFile) {
      return window.principiaAPI.readFile(filePath);
    }
    try {
      const res = await fetch(`/api/file/read?path=${encodeURIComponent(filePath)}`);
      if (!res.ok) return null;
      return await res.arrayBuffer();
    } catch {
      return null;
    }
  },

  async readImageDataUrl(filePath: string): Promise<string | null> {
    if (window.principiaAPI?.readImageDataUrl) {
      return window.principiaAPI.readImageDataUrl(filePath);
    }
    try {
      const res = await fetch(`/api/file/image?path=${encodeURIComponent(filePath)}`);
      if (!res.ok) return null;
      const json = await res.json();
      return json.dataUrl || null;
    } catch {
      return null;
    }
  },

  async loadState(customRoot?: string): Promise<WorkbenchState | null> {
    if (window.principiaAPI?.loadState) {
      return window.principiaAPI.loadState(customRoot);
    }
    try {
      const q = customRoot ? `?root=${encodeURIComponent(customRoot)}` : '';
      const res = await fetch(`/api/state/load${q}`);
      if (!res.ok) return null;
      const json = await res.json();
      return json.state || null;
    } catch {
      return null;
    }
  },

  async saveState(state: WorkbenchState): Promise<{ ok: boolean; path?: string }> {
    if (window.principiaAPI?.saveState) {
      return window.principiaAPI.saveState(state);
    }
    try {
      localStorage.setItem('principia-workbench-backup', JSON.stringify(state));
    } catch {
      // Ignore storage quota warning
    }
    try {
      const res = await fetch('/api/state/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state }),
      });
      if (!res.ok) return { ok: false };
      return await res.json();
    } catch {
      return { ok: false };
    }
  },

  async runAgy(payload: {
    prompt: string;
    model?: string;
    imageDataUrls?: string[];
  }): Promise<{ ok: boolean; raw?: string; data?: any; error?: string }> {
    if (window.principiaAPI?.runAgy) {
      return window.principiaAPI.runAgy(payload);
    }
    try {
      const res = await fetch('/api/agy/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return await res.json();
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to invoke agy' };
    }
  },

  async getAgyUsage(): Promise<AgyUsageData> {
    if (window.principiaAPI?.getAgyUsage) {
      return window.principiaAPI.getAgyUsage();
    }
    try {
      const res = await fetch('/api/agy/usage');
      return await res.json();
    } catch (err: any) {
      return {
        ok: false,
        groups: [],
        error: err?.message || 'Failed to fetch agy usage',
      };
    }
  },

  async savePaper(payload: {
    outputRootDir: string;
    subjectName: string;
    courseName: string;
    paperTitle: string;
    latexSource: string;
    markdownSource: string;
    htmlSource: string;
  }): Promise<{
    ok: boolean;
    canceled?: boolean;
    directory: string;
    texPath?: string;
    mdPath?: string;
    htmlPath?: string;
    pdfPath?: string;
    error?: string;
  }> {
    if (window.principiaAPI?.savePaper) {
      return window.principiaAPI.savePaper(payload);
    }
    try {
      const res = await fetch('/api/paper/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, returnPdfBase64: true }),
      });
      const data = await res.json();
      if (!data?.ok || !data?.pdfBase64) {
        return { ok: false, directory: data?.directory || '', error: data?.error };
      }

      const binary = atob(data.pdfBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const pdfBlob = new Blob([bytes], { type: 'application/pdf' });
      const suggestedName = data.suggestedFileName || `${payload.paperTitle || 'Paper'}.pdf`;

      const picker = (window as any).showSaveFilePicker;
      if (typeof picker === 'function') {
        try {
          const handle = await picker({
            suggestedName,
            types: [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(pdfBlob);
          await writable.close();
          return {
            ok: true,
            directory: handle.name || suggestedName,
            pdfPath: handle.name || suggestedName,
          };
        } catch (err: any) {
          if (err?.name === 'AbortError') {
            return { ok: false, canceled: true, directory: '' };
          }
          throw err;
        }
      }

      // Fallback browser download dialog
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = suggestedName;
      a.click();
      URL.revokeObjectURL(url);
      return { ok: true, directory: suggestedName, pdfPath: suggestedName };
    } catch {
      return { ok: false, directory: '' };
    }
  },

  async pickFolder(defaultPath?: string): Promise<string | null> {
    if (window.principiaAPI?.pickFolder) {
      return window.principiaAPI.pickFolder(defaultPath);
    }
    return null;
  },

  async pickPdfFile(defaultPath?: string): Promise<string | null> {
    if (window.principiaAPI?.pickPdfFile) {
      return window.principiaAPI.pickPdfFile(defaultPath);
    }
    return null;
  },

  async openInOS(targetPath: string): Promise<boolean> {
    if (window.principiaAPI?.openInOS) {
      return window.principiaAPI.openInOS(targetPath);
    }
    return false;
  },
};
