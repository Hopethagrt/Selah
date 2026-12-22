import { useEffect, useRef, useState } from 'react';
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getMediaRecord } from '../utils/mediaStore';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasRendererProps {
  mediaId?: string;
  streamUrl?: string;
  blob?: Blob | null;
  pageNumber: number;
  onPageCount?: (count: number) => void;
  className?: string;
  fallbackLabel?: string;
}

export function PdfCanvasRenderer({
  mediaId,
  streamUrl,
  blob,
  pageNumber,
  onPageCount,
  className = '',
  fallbackLabel = 'PDF Preview',
}: PdfCanvasRendererProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const onPageCountRef = useRef(onPageCount);
  onPageCountRef.current = onPageCount;

  const [docReadyVersion, setDocReadyVersion] = useState(0);
  const [sizeVersion, setSizeVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load PDF document once per blob/mediaId/streamUrl
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        let buffer: ArrayBuffer | null = null;
        if (blob) {
          buffer = await blob.arrayBuffer();
        } else if (streamUrl) {
          const res = await fetch(streamUrl);
          if (res.ok) {
            buffer = await res.arrayBuffer();
          }
        } else if (mediaId) {
          const rec = await getMediaRecord(mediaId);
          if (rec?.blob) {
            buffer = await rec.blob.arrayBuffer();
          }
        }
        if (cancelled) return;
        if (!buffer) {
          setError('PDF file not found in local offline storage.');
          setLoading(false);
          return;
        }

        const prevTask = loadingTaskRef.current;
        docRef.current = null;
        loadingTaskRef.current = null;
        if (prevTask) {
          void prevTask.destroy();
        }

        const task = getDocument({ data: buffer });
        loadingTaskRef.current = task;
        const pdf = await task.promise;
        if (cancelled) {
          void task.destroy();
          return;
        }
        docRef.current = pdf;
        onPageCountRef.current?.(pdf.numPages);
        setDocReadyVersion((v) => v + 1);
      } catch {
        if (!cancelled) {
          setError('Could not render this PDF file.');
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      const existingTask = loadingTaskRef.current;
      loadingTaskRef.current = null;
      docRef.current = null;
      if (existingTask) {
        void existingTask.destroy();
      }
    };
  }, [mediaId, streamUrl, blob]);

  // Track container size for sharp rendering across splitters and fullscreen projection
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => setSizeVersion((v) => v + 1));
    });
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Render requested page into canvas
  useEffect(() => {
    const pdf = docRef.current;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!pdf || !canvas || !container) return;

    let cancelled = false;
    renderTaskRef.current?.cancel();
    renderTaskRef.current = null;

    const renderPage = async () => {
      try {
        const clampedPage = Math.max(1, Math.min(pageNumber, pdf.numPages));
        const page = await pdf.getPage(clampedPage);
        if (cancelled) {
          page.cleanup();
          return;
        }

        const unscaled = page.getViewport({ scale: 1 });
        const rect = container.getBoundingClientRect();
        const boxW = Math.max(120, Math.floor(rect.width || container.clientWidth));
        const boxH = Math.max(120, Math.floor(rect.height || container.clientHeight));
        const cssScale = Math.min(boxW / unscaled.width, boxH / unscaled.height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(unscaled.width * cssScale)}px`;
        canvas.style.height = `${Math.floor(unscaled.height * cssScale)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          page.cleanup();
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({ canvas, canvasContext: ctx, viewport: renderViewport });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) {
          setLoading(false);
          setError(null);
        }
        page.cleanup();
      } catch (err) {
        const isCancel =
          err instanceof Error &&
          (err.name === 'RenderingCancelledException' ||
            err.message.toLowerCase().includes('cancel'));
        if (!cancelled && !isCancel) {
          setError('Unable to draw this PDF page.');
          setLoading(false);
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [docReadyVersion, pageNumber, sizeVersion]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full flex items-center justify-center overflow-hidden ${className}`}
      aria-label={fallbackLabel}
    >
      <canvas
        ref={canvasRef}
        className={`rounded-xs bg-white transition-opacity duration-150 ${
          error ? 'opacity-0' : loading ? 'opacity-60' : 'opacity-100'
        }`}
      />
      {loading && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="text-[11px] font-medium text-[#8B8B94]">Rendering PDF…</span>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-4 text-center">
          <p className="text-xs text-[#A1A1AA]">{error}</p>
        </div>
      )}
    </div>
  );
}
