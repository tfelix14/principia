import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Crop,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AgyModelOption, ExerciseQuestion, TextbookItem } from '../types/workbench';
import { bridgeClient } from '../services/bridgeClient';
import { initializeSingleQuestionWithAgy } from '../services/mathGrader';

export type PdfModalMode = 'add-question' | 'attach-reference' | 'recrop-question';

interface PdfExerciseModalProps {
  book?: TextbookItem;
  sectionTitle: string;
  initialStartPage: number;
  nextQuestionNumber: string;
  modalMode?: PdfModalMode;
  agyModel: AgyModelOption;
  onClose: () => void;
  onAddSingleQuestion: (question: ExerciseQuestion, pageUsed?: number) => void;
  onAttachImagesToQuestion?: (
    questionNumber: string,
    images: string[],
    mode: 'append-ref' | 'replace-main',
    pageNum: number
  ) => void;
  onAttachCropToCurrentQuestion?: (dataUrl: string, pageNum: number) => void;
  showToast: (msg: string) => void;
}

export const PdfExerciseModal: React.FC<PdfExerciseModalProps> = ({
  book,
  sectionTitle,
  initialStartPage,
  nextQuestionNumber,
  modalMode = 'add-question',
  agyModel,
  onClose,
  onAddSingleQuestion,
  onAttachImagesToQuestion,
  onAttachCropToCurrentQuestion,
  showToast,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const initialPage = Math.max(1, initialStartPage || 1);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [pageInputValue, setPageInputValue] = useState(String(initialPage));
  const [zoom, setZoom] = useState(1.45);
  const [loadingPdf, setLoadingPdf] = useState(Boolean(book));
  const [questionNumInput, setQuestionNumInput] = useState(nextQuestionNumber || '1');
  const [subBranchCount, setSubBranchCount] = useState<number>(1);

  const [isInitializingAgy, setIsInitializingAgy] = useState(false);
  const [agyProgress, setAgyProgress] = useState(0);
  const [agyTargetCeiling, setAgyTargetCeiling] = useState(92);
  const [estimatedTotalSeconds, setEstimatedTotalSeconds] = useState(8);
  const [agyLogs, setAgyLogs] = useState<string[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [isCropping, setIsCropping] = useState(true);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragEnd, setDragEnd] = useState<{ x: number; y: number } | null>(null);
  const [croppedImages, setCroppedImages] = useState<string[]>([]);
  const [appendCropMode, setAppendCropMode] = useState(
    modalMode === 'attach-reference'
  );

  const appendLog = (msg: string) => {
    const ts = new Date().toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setAgyLogs((prev) => [...prev, `[${ts}] ${msg}`]);
  };

  useEffect(() => {
    if (!isInitializingAgy) return;
    setElapsedSeconds(0);
    const timer = setInterval(() => {
      setElapsedSeconds((s) => {
        const nextS = s + 1;
        if (nextS > 0 && nextS % 5 === 0) {
          appendLog(`Detecting sub-branches for Q${questionNumInput} (${nextS}s)...`);
        }
        return nextS;
      });
      setAgyProgress((prev) => {
        if (prev >= agyTargetCeiling) return prev;
        const step = Math.max(1.8, (agyTargetCeiling - prev) * 0.18);
        return Math.min(agyTargetCeiling, Number((prev + step).toFixed(1)));
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isInitializingAgy, agyTargetCeiling, questionNumInput]);

  useEffect(() => {
    if (!book?.filePath) {
      setLoadingPdf(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoadingPdf(true);
      const buffer = await bridgeClient.readFileBuffer(book.filePath);
      if (!buffer || cancelled) {
        setLoadingPdf(false);
        return;
      }
      try {
        const task = pdfjsLib.getDocument({ data: buffer.slice(0) });
        const doc = await task.promise;
        if (!cancelled) {
          setPdfDoc(doc);
          setCurrentPage((prev) => {
            const clamped = Math.max(1, Math.min(doc.numPages, prev));
            setPageInputValue(String(clamped));
            return clamped;
          });
          setLoadingPdf(false);
        }
      } catch (err) {
        console.error('Error loading PDF in modal:', err);
        if (!cancelled) setLoadingPdf(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [book?.filePath]);

  const handleUploadCustomPdf = async (file: File) => {
    setLoadingPdf(true);
    try {
      const buffer = await file.arrayBuffer();
      const task = pdfjsLib.getDocument({ data: buffer.slice(0) });
      const doc = await task.promise;
      setPdfDoc(doc);
      setCurrentPage(1);
      setPageInputValue('1');
    } catch {
      showToast('Failed to open PDF.');
    } finally {
      setLoadingPdf(false);
    }
  };

  const handleUploadQuestionImages = (files: FileList | File[]) => {
    const fileArr = Array.from(files);
    if (fileArr.length === 0) return;
    Promise.all(
      fileArr.map(
        (file) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          })
      )
    ).then((urls) => {
      const valid = urls.filter(Boolean);
      if (valid.length === 0) return;
      setCroppedImages((prev) =>
        prev.length === 0 ? valid : [...prev, ...valid]
      );
      showToast(
        valid.length === 1
          ? 'Added image'
          : `Added ${valid.length} images`
      );
    });
  };

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    (async () => {
      try {
        const safePage = Math.max(1, Math.min(pdfDoc.numPages, currentPage));
        const page = await pdfDoc.getPage(safePage);
        if (cancelled || !canvasRef.current) return;
        const vp = page.getViewport({ scale: zoom });
        const canvas = canvasRef.current;
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          renderTask = page.render({ canvasContext: ctx, viewport: vp });
          await renderTask.promise;
        }
      } catch {
        // Ignore cancelled render
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, currentPage, zoom]);

  const knownMaxPages =
    pdfDoc?.numPages ||
    (book?.totalPages && book.totalPages > 0 ? book.totalPages : undefined);

  const clampPage = (page: number) => {
    const floored = Math.max(1, Math.floor(page));
    return knownMaxPages ? Math.min(knownMaxPages, floored) : floored;
  };

  const goToPage = (page: number) => {
    const next = clampPage(page);
    setCurrentPage(next);
    setPageInputValue(String(next));
  };

  const commitPageInput = (raw = pageInputValue) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setPageInputValue(String(currentPage));
      return;
    }
    const parsed = parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) {
      setPageInputValue(String(currentPage));
      return;
    }
    goToPage(parsed);
  };

  useEffect(() => {
    const trimmed = pageInputValue.trim();
    if (!trimmed) return;
    const parsed = parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) return;
    const clamped = clampPage(parsed);
    if (clamped === currentPage) return;
    const timer = window.setTimeout(() => {
      setCurrentPage(clamped);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [pageInputValue, knownMaxPages, currentPage]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isCropping || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragStart({ x, y });
    setDragEnd({ x, y });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isCropping || !dragStart || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragEnd({ x, y });
  };

  const handleMouseUp = () => {
    if (!isCropping || !dragStart || !dragEnd || !canvasRef.current) return;
    const x = Math.min(dragStart.x, dragEnd.x);
    const y = Math.min(dragStart.y, dragEnd.y);
    const w = Math.abs(dragEnd.x - dragStart.x);
    const h = Math.abs(dragEnd.y - dragStart.y);
    setDragStart(null);
    setDragEnd(null);

    if (w < 16 || h < 16) return;

    const srcCanvas = canvasRef.current;
    const displayRect = srcCanvas.getBoundingClientRect();
    const scaleX = srcCanvas.width / displayRect.width;
    const scaleY = srcCanvas.height / displayRect.height;

    const out = document.createElement('canvas');
    out.width = Math.round(w * scaleX);
    out.height = Math.round(h * scaleY);
    const ctx = out.getContext('2d');
    if (ctx) {
      ctx.drawImage(
        srcCanvas,
        x * scaleX,
        y * scaleY,
        w * scaleX,
        h * scaleY,
        0,
        0,
        out.width,
        out.height
      );
      const dataUrl = out.toDataURL('image/png');
      setCroppedImages((prev) => {
        if (appendCropMode || modalMode === 'attach-reference' || prev.length === 0) {
          return [...prev, dataUrl];
        }
        return [dataUrl, ...prev.slice(1)];
      });
    }
  };

  const handleInitializeSingleCropWithAgy = async () => {
    if (croppedImages.length === 0) return;
    const [primaryImg, ...extraRefImgs] = croppedImages;
    setEstimatedTotalSeconds(6);
    setIsInitializingAgy(true);
    setAgyProgress(20);
    setAgyTargetCeiling(94);
    setAgyLogs([]);
    appendLog(`Detecting sub-branches for Q${questionNumInput}...`);

    try {
      const res = await initializeSingleQuestionWithAgy({
        bookTitle: book?.title || 'Textbook',
        sectionTitle,
        questionNumberLabel: questionNumInput.trim() || '1',
        imageDataUrl: primaryImg,
        additionalImageDataUrls: extraRefImgs,
        model: agyModel,
        pageNumber: currentPage,
        onProgress: (pct, logMsg) => {
          setAgyProgress((prev) => Math.max(prev, pct));
          appendLog(logMsg);
        },
      });

      if (!res.ok || !res.question) {
        handleAddManualWithoutAi();
        return;
      }

      setAgyTargetCeiling(100);
      setAgyProgress(100);
      onAddSingleQuestion(res.question, currentPage);
      showToast(`Added Q${res.question.numberLabel} (${res.question.subParts.length} parts)`);
      onClose();
    } finally {
      setIsInitializingAgy(false);
    }
  };

  const handleAddManualWithoutAi = () => {
    if (croppedImages.length === 0) return;
    const [primaryImg, ...extraRefImgs] = croppedImages;
    const qId = `q-${Date.now()}`;
    const qNum = questionNumInput.trim() || '1';
    const count = Math.max(1, Math.min(26, Number(subBranchCount) || 1));

    const subParts = Array.from({ length: count }, (_, idx) => {
      const partLabel = count === 1 ? '' : String.fromCharCode(97 + idx);
      return {
        id: `${qId}-sp-${idx}`,
        partLabel,
        questionLatex: '',
        scratchpadLatex: '',
        finalAnswerLatex: '',
        referenceStepsLatex: '',
        referenceAnswerLatex: '',
        status: 'unstarted' as const,
      };
    });

    const manualQ: ExerciseQuestion = {
      id: qId,
      numberLabel: qNum,
      promptText: `Question ${qNum}`,
      snipImageDataUrl: primaryImg,
      ...(extraRefImgs.length > 0 ? { referenceImages: extraRefImgs } : {}),
      sourcePageNumber: currentPage,
      subParts,
    };
    onAddSingleQuestion(manualQ, currentPage);
    showToast(`Added Q${qNum}`);
    onClose();
  };

  const selectionBox =
    dragStart && dragEnd
      ? {
          left: Math.min(dragStart.x, dragEnd.x),
          top: Math.min(dragStart.y, dragEnd.y),
          width: Math.abs(dragEnd.x - dragStart.x),
          height: Math.abs(dragEnd.y - dragStart.y),
        }
      : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-6xl h-[92vh] bg-[#F5F5F7] rounded-3xl border border-black/[0.08] shadow-2xl flex flex-col overflow-hidden text-[#1D1D1F]">
        {/* Top Header */}
        <div className="px-5 py-3.5 bg-white/85 backdrop-blur-xl border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-semibold text-[#1D1D1F]">
              {modalMode === 'attach-reference'
                ? `Add Reference Image — Q${questionNumInput}`
                : modalMode === 'recrop-question'
                  ? `Re-crop Question — Q${questionNumInput}`
                  : `Add Question — ${book?.title || sectionTitle}`}
            </h3>
            <span className="text-xs text-[#86868B]">
              {appendCropMode
                ? 'Append Mode: drag across any figure/page to attach another reference image'
                : 'Drag across a question on the page'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium cursor-pointer transition">
              <Upload className="w-3.5 h-3.5" />
              <span>PDF</span>
              <input
                type="file"
                accept=".pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadCustomPdf(f);
                  e.target.value = '';
                }}
              />
            </label>

            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium cursor-pointer transition">
              <Camera className="w-3.5 h-3.5" />
              <span>{croppedImages.length > 0 ? '+ Image' : 'Image'}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    handleUploadQuestionImages(e.target.files);
                  }
                  e.target.value = '';
                }}
              />
            </label>

            <button
              type="button"
              onClick={() => setIsCropping((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition ${
                isCropping
                  ? 'bg-[#1D1D1F] text-white'
                  : 'bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F]'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              <span>{isCropping ? 'Crop Active' : 'Crop'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-black/[0.05] text-[#86868B] hover:text-[#1D1D1F] transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Page Navigation & Question Number Strip */}
        <div className="px-5 py-2.5 bg-white border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              className="p-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-[#1D1D1F]">
              Page{' '}
              <input
                type="text"
                inputMode="numeric"
                value={pageInputValue}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/[^\d]/g, '');
                  setPageInputValue(digitsOnly);
                }}
                onBlur={() => commitPageInput()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitPageInput();
                    e.currentTarget.blur();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    goToPage(currentPage + 1);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    goToPage(currentPage - 1);
                  }
                }}
                title="Type a page number (e.g. 23) and press Enter"
                className="w-14 px-2 py-0.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-center text-[#1D1D1F]"
              />{' '}
              / {pdfDoc?.numPages || book?.totalPages || 1}
            </span>
            <button
              type="button"
              onClick={() => goToPage(currentPage + 1)}
              disabled={Boolean(knownMaxPages && currentPage >= knownMaxPages)}
              className="p-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] disabled:opacity-40"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <div className="ml-4 flex items-center gap-1.5">
              <span className="text-[#86868B]">Question #</span>
              <input
                type="text"
                value={questionNumInput}
                onChange={(e) => setQuestionNumInput(e.target.value)}
                className="w-14 px-2 py-0.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] font-mono font-semibold text-[#1D1D1F] text-center"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.2).toFixed(2))))}
              className="p-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F]"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono w-12 text-center text-[#1D1D1F]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.2).toFixed(2))))}
              className="p-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F]"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* AI Progress */}
        {(isInitializingAgy || agyLogs.length > 0) && (
          <div className="px-5 py-3 bg-white border-b border-black/[0.06] space-y-2 shrink-0">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-medium text-[#1D1D1F]">
                {isInitializingAgy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D1D1F]" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <span>Initializing Q{questionNumInput}...</span>
              </div>
              <span className="font-mono text-xs text-[#86868B]">
                { elapsedSeconds }s / ~{estimatedTotalSeconds}s ({Math.round(agyProgress)}%)
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-black/[0.08] overflow-hidden">
              <div
                style={{ width: `${agyProgress}%` }}
                className="h-full bg-[#1D1D1F] transition-all duration-300"
              />
            </div>
          </div>
        )}

        {/* Cropped Question Action Bar */}
        {croppedImages.length > 0 && (
          <div className="px-5 py-3.5 bg-white border-b border-black/[0.08] flex flex-wrap items-center justify-between gap-4 shrink-0">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {croppedImages.map((imgUrl, idx) => (
                  <div key={idx} className="relative group">
                    <img
                      src={imgUrl}
                      alt={
                        idx === 0 && modalMode !== 'attach-reference'
                          ? 'Primary cropped question'
                          : `Reference ${idx + 1}`
                      }
                      className="h-14 w-auto max-w-[160px] rounded-lg border border-black/[0.1] object-contain bg-white p-1"
                    />
                    <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-medium pointer-events-none">
                      {modalMode === 'attach-reference'
                        ? `Ref ${idx + 1}`
                        : idx === 0
                          ? 'Main'
                          : `Ref ${idx}`}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCroppedImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      title="Remove image"
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#1D1D1F] text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition shadow"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsCropping(true);
                    setAppendCropMode((v) => !v);
                  }}
                  title="Keep existing crops and drag on any page to attach another reference image"
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium transition ${
                    appendCropMode
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F]'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  <span>{appendCropMode ? 'Adding Refs (On)' : 'Add Ref Crop'}</span>
                </button>

                <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-[11px] font-medium cursor-pointer transition">
                  <ImagePlus className="w-3 h-3" />
                  <span>+ File</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        handleUploadQuestionImages(e.target.files);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {modalMode === 'add-question' && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[#86868B] mr-1">Parts:</span>
                  {[
                    { n: 1, label: '1' },
                    { n: 2, label: '2 (a–b)' },
                    { n: 3, label: '3 (a–c)' },
                    { n: 4, label: '4 (a–d)' },
                    { n: 6, label: '6 (a–f)' },
                  ].map((opt) => (
                    <button
                      key={opt.n}
                      type="button"
                      onClick={() => setSubBranchCount(opt.n)}
                      className={`px-2.5 py-1 rounded-full font-mono text-xs font-medium transition ${
                        subBranchCount === opt.n
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-[#E8E8ED] text-[#1D1D1F] hover:bg-[#DDDDE4]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={26}
                    value={subBranchCount}
                    onChange={(e) =>
                      setSubBranchCount(Math.max(1, Math.min(26, Number(e.target.value) || 1)))
                    }
                    className="w-12 px-2 py-1 rounded-lg bg-[#F5F5F7] border border-black/[0.08] font-mono text-xs text-center text-[#1D1D1F]"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {modalMode === 'attach-reference' && onAttachImagesToQuestion && (
                <button
                  type="button"
                  onClick={() => {
                    onAttachImagesToQuestion(
                      questionNumInput.trim() || nextQuestionNumber || '1',
                      croppedImages,
                      'append-ref',
                      currentPage
                    );
                    onClose();
                  }}
                  className="px-4 py-2 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>
                    Attach {croppedImages.length} Ref{croppedImages.length > 1 ? 's' : ''} to Q
                    {questionNumInput}
                  </span>
                </button>
              )}

              {modalMode === 'recrop-question' && onAttachImagesToQuestion && (
                <button
                  type="button"
                  onClick={() => {
                    onAttachImagesToQuestion(
                      questionNumInput.trim() || nextQuestionNumber || '1',
                      croppedImages,
                      'replace-main',
                      currentPage
                    );
                    onClose();
                  }}
                  className="px-4 py-2 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Update Q{questionNumInput} Images</span>
                </button>
              )}

              {modalMode !== 'attach-reference' && (
                <>
                  <button
                    type="button"
                    disabled={isInitializingAgy}
                    onClick={handleAddManualWithoutAi}
                    className={`px-4 py-2 rounded-full text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50 ${
                      modalMode === 'recrop-question'
                        ? 'bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F]'
                        : 'bg-[#1D1D1F] hover:bg-[#333336] text-white'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Q{questionNumInput}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isInitializingAgy}
                    onClick={handleInitializeSingleCropWithAgy}
                    className="px-3.5 py-2 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isInitializingAgy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>AI Detect Parts</span>
                  </button>
                </>
              )}

              {onAttachCropToCurrentQuestion && (
                <button
                  type="button"
                  onClick={() => {
                    onAttachCropToCurrentQuestion(croppedImages[0], currentPage);
                    showToast('Updated question image');
                    onClose();
                  }}
                  className="px-3 py-2 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium transition"
                >
                  Replace Current
                </button>
              )}

              <button
                type="button"
                onClick={() => setCroppedImages([])}
                className="px-3 py-2 rounded-full border border-black/[0.08] text-xs text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.04]"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* PDF Canvas Container */}
        <div className="flex-1 overflow-auto p-6 flex justify-center bg-[#F5F5F7]">
          {loadingPdf ? (
            <div className="flex flex-col items-center justify-center gap-2 text-[#86868B] text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-[#1D1D1F]" />
              <span>Loading PDF...</span>
            </div>
          ) : !pdfDoc ? (
            <div className="my-auto bg-white rounded-3xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.02)] p-8 text-center space-y-3 max-w-sm">
              <Upload className="w-7 h-7 text-[#1D1D1F] mx-auto" />
              <h4 className="font-semibold text-sm text-[#1D1D1F]">No PDF Loaded</h4>
              <p className="text-xs text-[#86868B]">
                Load a PDF or upload a question screenshot from the top bar.
              </p>
            </div>
          ) : (
            <div
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              className={`relative inline-block shadow-[0_10px_35px_rgba(0,0,0,0.08)] border border-black/[0.08] bg-white h-fit ${
                isCropping ? 'cursor-crosshair select-none' : ''
              }`}
            >
              <canvas ref={canvasRef} className="block" />
              {selectionBox && (
                <div
                  style={{
                    left: selectionBox.left,
                    top: selectionBox.top,
                    width: selectionBox.width,
                    height: selectionBox.height,
                  }}
                  className="absolute border-2 border-[#1D1D1F] bg-[#1D1D1F]/10 pointer-events-none"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
