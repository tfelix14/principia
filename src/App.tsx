import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Copy,
  FileText,
  FolderOpen,
  Library,
  Minus,
  Plus,
  Settings,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AgyUsageData,
  ExerciseQuestion,
  ExerciseSection,
  PdfOutlineSection,
  ShowcasePaper,
  TextbookItem,
  WorkbenchState,
} from './types/workbench';
import { createInitialWorkbenchState } from './services/seedData';
import { bridgeClient } from './services/bridgeClient';
import { inspectPdfBook } from './services/pdfInspector';
import { ExerciseWorkbenchView } from './components/ExerciseWorkbenchView';
import { PdfExerciseModal, PdfModalMode } from './components/PdfExerciseModal';
import { PaperPreviewModal } from './components/PaperPreviewModal';
import { OrganizationModal } from './components/OrganizationModal';
import { AgyQuotaModal } from './components/AgyQuotaModal';
import { PrincipiaLogo } from './components/PrincipiaLogo';

const CLEAN_SCHEMA_KEY = 'principia-ui-v2-clean';

export function App() {
  const initialSeed = useMemo(() => createInitialWorkbenchState(), []);
  const [state, setState] = useState<WorkbenchState>(initialSeed);
  const [hydrated, setHydrated] = useState(false);

  // Navigation: 'folio' (Home) | 'papers' (MIT Papers)
  const [activeNav, setActiveNav] = useState<'folio' | 'papers'>('folio');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('all');
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);

  // Papers view filter
  const [paperSubjectId, setPaperSubjectId] = useState<string>(
    initialSeed.subjects[0]?.id || 'subj-math'
  );
  const [paperCourseId, setPaperCourseId] = useState<string>('all');

  // Modals
  const [paperModalSectionId, setPaperModalSectionId] = useState<string | null>(null);
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [showPdfScannerModal, setShowPdfScannerModal] = useState(false);
  const [preferredQuestionNumber, setPreferredQuestionNumber] = useState<string>('1');
  const [pdfScannerMode, setPdfScannerMode] = useState<PdfModalMode>('add-question');

  // Antigravity Quota & Usage Modal
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [agyUsage, setAgyUsage] = useState<AgyUsageData | null>(null);
  const [loadingAgyUsage, setLoadingAgyUsage] = useState(false);

  // Import Book Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [discoveredPdfs, setDiscoveredPdfs] = useState<
    Array<{
      filePath: string;
      fileName: string;
      title: string;
      folderCategory: string;
      fileSize: number;
      modifiedAt: number;
    }>
  >([]);
  const [importFilePath, setImportFilePath] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importSubjectId, setImportSubjectId] = useState(
    initialSeed.subjects[0]?.id || 'subj-math'
  );
  const [importCourseId, setImportCourseId] = useState(
    initialSeed.courses[0]?.id || 'course-calculus'
  );
  const [importTotalChapters, setImportTotalChapters] = useState('12');
  const [isImportingBook, setIsImportingBook] = useState(false);

  // Prompt Total Chapters before opening book if missing
  const [pendingBookForChapters, setPendingBookForChapters] = useState<TextbookItem | null>(
    null
  );
  const [pendingTotalChaptersInput, setPendingTotalChaptersInput] = useState('12');

  // Add Chapter Modal
  const [showAddChapterModal, setShowAddChapterModal] = useState(false);
  const [newChapterTitle, setNewChapterTitle] = useState('');

  // Add Exercise Modal (inside a chapter)
  const [addExerciseChapter, setAddExerciseChapter] = useState<PdfOutlineSection | null>(
    null
  );
  const [newExerciseTitle, setNewExerciseTitle] = useState('');
  const [newExerciseQuestionCount, setNewExerciseQuestionCount] = useState('10');

  // Toast & Window Frame State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const isElectronApp = bridgeClient.isElectron();

  useEffect(() => {
    if (!isElectronApp) return;
    bridgeClient.isMaximized().then(setIsMaximized);
    return bridgeClient.onMaximizedChange(setIsMaximized);
  }, [isElectronApp]);

  const refreshAgyUsage = React.useCallback(async () => {
    setLoadingAgyUsage(true);
    try {
      const data = await bridgeClient.getAgyUsage();
      setAgyUsage(data);
    } finally {
      setLoadingAgyUsage(false);
    }
  }, []);

  useEffect(() => {
    refreshAgyUsage();
  }, [refreshAgyUsage]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // Hydrate persisted state from disk first (never overwrite existing disk DB from localStorage flags)
  useEffect(() => {
    let mounted = true;
    (async () => {
      const freshState = createInitialWorkbenchState();
      localStorage.setItem(CLEAN_SCHEMA_KEY, '1');

      const loaded = await bridgeClient.loadState();
      const loadedHasData =
        loaded &&
        Array.isArray(loaded.subjects) &&
        ((loaded.books && loaded.books.length > 0) ||
          (loaded.sections && loaded.sections.length > 0) ||
          (loaded.papers && loaded.papers.length > 0));

      let candidate = loaded && Array.isArray(loaded.subjects) ? loaded : null;

      // Fallback to localStorage backup only if disk state had no books/sections/papers
      if (!loadedHasData) {
        try {
          const rawBackup = localStorage.getItem('principia-workbench-backup');
          if (rawBackup) {
            const parsedBackup = JSON.parse(rawBackup);
            if (
              parsedBackup &&
              Array.isArray(parsedBackup.subjects) &&
              ((parsedBackup.books && parsedBackup.books.length > 0) ||
                (parsedBackup.sections && parsedBackup.sections.length > 0))
            ) {
              candidate = parsedBackup;
            }
          }
        } catch {
          // ignore malformed localStorage backup
        }
      }

      if (mounted && candidate) {
        const mergedSettings = {
          ...freshState.settings,
          ...candidate.settings,
          agyModel: candidate.settings?.agyModel || freshState.settings.agyModel,
        };
        setState({
          ...freshState,
          ...candidate,
          settings: mergedSettings,
        });
      } else if (mounted) {
        setState(freshState);
      }

      if (mounted) setHydrated(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Persist state changes (debounced so typing never blocks the UI thread)
  const latestStateRef = React.useRef(state);
  latestStateRef.current = state;

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      bridgeClient.saveState(latestStateRef.current);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [state, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const handleBeforeUnload = () => {
      bridgeClient.saveState(latestStateRef.current);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hydrated]);

  // Scan disk folders for available PDFs to show inside Import modal
  const refreshDiscoveredPdfs = async (dirs = state.settings.bookSourceDirs) => {
    const found = await bridgeClient.scanBooks(dirs);
    setDiscoveredPdfs(found);
  };

  useEffect(() => {
    if (!hydrated) return;
    refreshDiscoveredPdfs(state.settings.bookSourceDirs);
  }, [hydrated]);

  // Helper: evaluate exercise status ('passed' | 'in_progress')
  const getExerciseStats = (section: ExerciseSection) => {
    const target = Math.max(1, section.targetExerciseCount || section.questions.length || 1);
    const solved = section.questions.filter(
      (q) => q.subParts.length > 0 && q.subParts.every((sp) => sp.status === 'correct')
    ).length;
    const isPassed = section.questions.length >= target && solved >= target;
    return { target, solved, isPassed };
  };

  // Helper: evaluate chapter status ('passed' | 'in_progress' | 'empty')
  const getChapterStats = (bookId: string, chapter: PdfOutlineSection) => {
    const exercises = state.sections.filter(
      (s) =>
        s.bookId === bookId &&
        (s.chapterId === chapter.id || s.chapterTitle === chapter.title)
    );
    if (exercises.length === 0) {
      return { exercises, status: 'empty' as const, passedCount: 0 };
    }
    const passedCount = exercises.filter((s) => getExerciseStats(s).isPassed).length;
    const allPassed = passedCount === exercises.length;
    return {
      exercises,
      status: allPassed ? ('passed' as const) : ('in_progress' as const),
      passedCount,
    };
  };

  // Helper: evaluate book chapter completion
  const getBookChapterProgress = (book: TextbookItem) => {
    const totalChapters = Math.max(
      1,
      book.totalChapters || book.outline.length || 1
    );
    const completedChapters = book.outline.filter(
      (ch) => getChapterStats(book.id, ch).status === 'passed'
    ).length;
    const inProgressChapters = book.outline.filter(
      (ch) => getChapterStats(book.id, ch).status === 'in_progress'
    ).length;
    const pct = Math.min(100, Math.round((completedChapters / totalChapters) * 100));
    return { totalChapters, completedChapters, inProgressChapters, pct };
  };

  // Global chapter progress across all books in Folio
  const globalChapterProgress = useMemo(() => {
    if (state.books.length === 0) {
      return { completed: 0, total: 0, pct: 0 };
    }
    let completed = 0;
    let total = 0;
    for (const b of state.books) {
      const stats = getBookChapterProgress(b);
      completed += stats.completedChapters;
      total += stats.totalChapters;
    }
    const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
    return { completed, total, pct };
  }, [state.books, state.sections]);

  const filteredBooks = useMemo(() => {
    if (selectedSubjectFilter === 'all') return state.books;
    return state.books.filter((b) => b.subjectId === selectedSubjectFilter);
  }, [state.books, selectedSubjectFilter]);

  const selectedBook = useMemo(
    () => state.books.find((b) => b.id === selectedBookId) || null,
    [state.books, selectedBookId]
  );

  const activeSection = useMemo(
    () => state.sections.find((s) => s.id === activeSectionId) || null,
    [state.sections, activeSectionId]
  );

  const paperModalSection = useMemo(
    () => state.sections.find((s) => s.id === paperModalSectionId) || null,
    [state.sections, paperModalSectionId]
  );

  // Handlers
  const handleSelectBookFromFolio = (book: TextbookItem) => {
    if (!book.totalChapters || book.totalChapters < 1) {
      setPendingBookForChapters(book);
      setPendingTotalChaptersInput(String(Math.max(1, book.outline.length || 12)));
      return;
    }
    setSelectedBookId(book.id);
  };

  const handleConfirmPendingBookChapters = () => {
    if (!pendingBookForChapters) return;
    const total = Math.max(1, Number(pendingTotalChaptersInput) || 1);
    setState((prev) => ({
      ...prev,
      books: prev.books.map((b) =>
        b.id === pendingBookForChapters.id ? { ...b, totalChapters: total } : b
      ),
    }));
    const targetId = pendingBookForChapters.id;
    setPendingBookForChapters(null);
    setSelectedBookId(targetId);
  };

  const handleBrowsePdfForImport = async () => {
    const picked = await bridgeClient.pickPdfFile(state.settings.bookSourceDirs[0]);
    if (picked) {
      setImportFilePath(picked);
      const baseName = picked.split(/[\\/]/).pop()?.replace(/\.pdf$/i, '') || 'Textbook';
      if (!importTitle.trim()) {
        setImportTitle(baseName);
      }
    }
  };

  const handleImportBookSubmit = async () => {
    const title =
      importTitle.trim() ||
      importFilePath.split(/[\\/]/).pop()?.replace(/\.pdf$/i, '') ||
      'Untitled Book';
    const totalChapters = Math.max(1, Number(importTotalChapters) || 1);

    setIsImportingBook(true);
    try {
      let totalPages = 1;
      let coverDataUrl: string | undefined;
      if (importFilePath.trim()) {
        const info = await inspectPdfBook(importFilePath.trim());
        if (info) {
          totalPages = info.totalPages || 1;
          coverDataUrl = info.coverDataUrl;
        }
      }

      const newBook: TextbookItem = {
        id: `book-${Date.now()}`,
        title,
        author: 'Textbook',
        filePath: importFilePath.trim(),
        subjectId: importSubjectId,
        courseId: importCourseId,
        totalPages,
        totalChapters,
        coverDataUrl,
        outline: [],
        addedAt: Date.now(),
      };

      setState((prev) => ({
        ...prev,
        books: [...prev.books, newBook],
      }));
      setShowImportModal(false);
      setImportFilePath('');
      setImportTitle('');
      setImportTotalChapters('12');
      setSelectedBookId(newBook.id);
      showToast(`Imported "${title}" (${totalChapters} chapters)`);
    } finally {
      setIsImportingBook(false);
    }
  };

  const handleDeleteBook = (bookId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setState((prev) => ({
      ...prev,
      books: prev.books.filter((b) => b.id !== bookId),
      sections: prev.sections.filter((s) => s.bookId !== bookId),
    }));
    if (selectedBookId === bookId) setSelectedBookId(null);
    showToast('Removed book');
  };

  const handleOpenAddChapterModal = () => {
    if (!selectedBook) return;
    const nextNum = selectedBook.outline.length + 1;
    setNewChapterTitle(`Chapter ${nextNum}`);
    setShowAddChapterModal(true);
  };

  const handleCreateChapter = () => {
    if (!selectedBook) return;
    const nextNum = selectedBook.outline.length + 1;
    const title = newChapterTitle.trim() || `Chapter ${nextNum}`;
    const newChapter: PdfOutlineSection = {
      id: `ch-${Date.now()}`,
      title,
      pageNumber: 1,
      endPageNumber: selectedBook.totalPages || 1,
      subSections: [],
    };

    setState((prev) => ({
      ...prev,
      books: prev.books.map((b) =>
        b.id === selectedBook.id
          ? {
              ...b,
              outline: [...b.outline, newChapter],
              totalChapters: Math.max(
                b.totalChapters || 1,
                b.outline.length + 1
              ),
            }
          : b
      ),
    }));
    setShowAddChapterModal(false);
    setNewChapterTitle('');
    showToast(`Added ${title}`);
  };

  const handleDeleteChapter = (chapter: PdfOutlineSection) => {
    if (!selectedBook) return;
    setState((prev) => ({
      ...prev,
      books: prev.books.map((b) =>
        b.id === selectedBook.id
          ? { ...b, outline: b.outline.filter((ch) => ch.id !== chapter.id) }
          : b
      ),
      sections: prev.sections.filter(
        (s) =>
          !(
            s.bookId === selectedBook.id &&
            (s.chapterId === chapter.id || s.chapterTitle === chapter.title)
          )
      ),
    }));
    showToast('Removed chapter');
  };

  const handleOpenAddExerciseModal = (chapter: PdfOutlineSection) => {
    if (!selectedBook) return;
    const existingCount = state.sections.filter(
      (s) =>
        s.bookId === selectedBook.id &&
        (s.chapterId === chapter.id || s.chapterTitle === chapter.title)
    ).length;
    const chapMatch = chapter.title.match(/\d+/);
    const chapPrefix = chapMatch
      ? chapMatch[0]
      : String(selectedBook.outline.indexOf(chapter) + 1);
    setAddExerciseChapter(chapter);
    setNewExerciseTitle(`Exercise ${chapPrefix}.${existingCount + 1}`);
    setNewExerciseQuestionCount('10');
  };

  const handleCreateExercise = () => {
    if (!selectedBook || !addExerciseChapter) return;
    const title = newExerciseTitle.trim() || 'Exercise 1';
    const targetCount = Math.max(1, Math.min(200, Number(newExerciseQuestionCount) || 10));

    const newSection: ExerciseSection = {
      id: `sec-${Date.now()}`,
      bookId: selectedBook.id,
      chapterId: addExerciseChapter.id,
      chapterTitle: addExerciseChapter.title,
      subjectId: selectedBook.subjectId,
      courseId: selectedBook.courseId,
      sectionCode: title.split(':')[0]?.trim() || title,
      title,
      startPage: addExerciseChapter.pageNumber || 1,
      endPage: addExerciseChapter.endPageNumber || selectedBook.totalPages || 1,
      targetExerciseCount: targetCount,
      isInitialized: true,
      initializedAt: Date.now(),
      questions: [],
    };

    setState((prev) => ({
      ...prev,
      sections: [...prev.sections, newSection],
    }));
    setAddExerciseChapter(null);
    setNewExerciseTitle('');
    showToast(`Added ${title}`);
  };

  const handleDeleteExercise = (sectionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setState((prev) => ({
      ...prev,
      sections: prev.sections.filter((s) => s.id !== sectionId),
    }));
    showToast('Removed exercise');
  };

  const handleUpdateSection = (updated: ExerciseSection) => {
    setState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === updated.id ? updated : s)),
    }));
  };

  const handleAddSingleQuestionFromModal = (
    question: ExerciseQuestion,
    pageUsed?: number
  ) => {
    if (!activeSection) return;
    const existingIdx = activeSection.questions.findIndex(
      (q) => q.numberLabel.trim() === question.numberLabel.trim()
    );
    const nextQuestions =
      existingIdx >= 0
        ? activeSection.questions.map((q, i) => (i === existingIdx ? question : q))
        : [...activeSection.questions, question];

    const nextPage =
      pageUsed || activeSection.exerciseStartPage || activeSection.startPage;

    setState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id === activeSection.id
          ? {
              ...s,
              exerciseStartPage: nextPage,
              targetExerciseCount: Math.max(
                s.targetExerciseCount || 0,
                nextQuestions.length
              ),
              questions: nextQuestions,
            }
          : s
      ),
      books: pageUsed
        ? prev.books.map((b) =>
            b.id === activeSection.bookId ? { ...b, lastCropPage: pageUsed } : b
          )
        : prev.books,
    }));
  };

  const handleAttachImagesToQuestion = (
    questionNumber: string,
    images: string[],
    mode: 'append-ref' | 'replace-main',
    pageNum: number
  ) => {
    if (!activeSection || images.length === 0) return;
    const trimmedTarget = questionNumber.trim();
    const targetExists = activeSection.questions.some(
      (q) => q.numberLabel.trim() === trimmedTarget
    );

    if (!targetExists) {
      showToast(`Q${trimmedTarget} was not found in this exercise.`);
      return;
    }

    setState((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id !== activeSection.id
          ? s
          : {
              ...s,
              exerciseStartPage: pageNum || s.exerciseStartPage || s.startPage,
              questions: s.questions.map((q) => {
                if (q.numberLabel.trim() !== trimmedTarget) return q;
                if (mode === 'append-ref') {
                  const hasPrimary = Boolean(q.snipImageDataUrl || q.sourceImagePath);
                  if (!hasPrimary) {
                    const [first, ...rest] = images;
                    return {
                      ...q,
                      snipImageDataUrl: first,
                      referenceImages: [...(q.referenceImages || []), ...rest],
                    };
                  }
                  return {
                    ...q,
                    referenceImages: [...(q.referenceImages || []), ...images],
                  };
                }
                const [nextPrimary, ...extraRefs] = images;
                const combinedRefs =
                  extraRefs.length > 0
                    ? [...(q.referenceImages || []), ...extraRefs]
                    : q.referenceImages;
                return {
                  ...q,
                  snipImageDataUrl: nextPrimary,
                  sourceImagePath: undefined,
                  sourcePageNumber: pageNum || q.sourcePageNumber,
                  ...(combinedRefs && combinedRefs.length > 0
                    ? { referenceImages: combinedRefs }
                    : {}),
                };
              }),
            }
      ),
      books: pageNum
        ? prev.books.map((b) =>
            b.id === activeSection.bookId ? { ...b, lastCropPage: pageNum } : b
          )
        : prev.books,
    }));

    showToast(
      mode === 'append-ref'
        ? `Attached ${images.length} reference image${images.length > 1 ? 's' : ''} to Q${trimmedTarget}`
        : `Updated Q${trimmedTarget} image${images.length > 1 ? 's' : ''}`
    );
  };

  /**
   * Resolve the best starting page when opening the PDF crop modal:
   * 1. Section's own remembered crop page (or last question's sourcePageNumber).
   * 2. Last cropped page from an earlier exercise in the same chapter.
   * 3. Book's remembered lastCropPage (or latest cropped exercise in the book),
   *    unless this section has a TOC chapter startPage ahead of it.
   */
  const getInitialCropPage = (
    section: ExerciseSection,
    book: TextbookItem | undefined
  ): number => {
    if (section.exerciseStartPage && section.exerciseStartPage > 0) {
      return section.exerciseStartPage;
    }
    for (let i = section.questions.length - 1; i >= 0; i--) {
      const sp = section.questions[i].sourcePageNumber;
      if (sp && sp > 0) return sp;
    }

    const sameBookSections = state.sections.filter((s) => s.bookId === section.bookId);
    const sameChapterPages = sameBookSections
      .filter(
        (s) =>
          s.id !== section.id &&
          (s.chapterId
            ? s.chapterId === section.chapterId
            : s.chapterTitle === section.chapterTitle)
      )
      .map(
        (s) =>
          s.exerciseStartPage ||
          s.questions[s.questions.length - 1]?.sourcePageNumber
      )
      .filter((p): p is number => typeof p === 'number' && p > 0);
    if (sameChapterPages.length > 0) {
      return sameChapterPages[sameChapterPages.length - 1];
    }

    let latestBookPage = book?.lastCropPage && book.lastCropPage > 0 ? book.lastCropPage : undefined;
    if (!latestBookPage) {
      const bookPages = sameBookSections
        .filter((s) => s.id !== section.id)
        .map(
          (s) =>
            s.exerciseStartPage ||
            s.questions[s.questions.length - 1]?.sourcePageNumber
        )
        .filter((p): p is number => typeof p === 'number' && p > 0);
      if (bookPages.length > 0) {
        latestBookPage = bookPages[bookPages.length - 1];
      }
    }

    if (section.startPage > 1 && (!latestBookPage || section.startPage > latestBookPage)) {
      return section.startPage;
    }
    return latestBookPage || section.startPage || 1;
  };

  const handleSavePaperRecord = (
    paper: ShowcasePaper,
    updatedSubjectId: string,
    updatedCourseId: string
  ) => {
    setState((prev) => {
      const exists = prev.papers.some((p) => p.id === paper.id);
      const nextPapers = exists
        ? prev.papers.map((p) => (p.id === paper.id ? paper : p))
        : [paper, ...prev.papers];
      const nextSections = prev.sections.map((s) =>
        s.id === paper.sectionId
          ? {
              ...s,
              subjectId: updatedSubjectId,
              courseId: updatedCourseId,
              paperId: paper.id,
            }
          : s
      );
      return {
        ...prev,
        papers: nextPapers,
        sections: nextSections,
      };
    });
  };

  const isBookFinished = (book: TextbookItem) => {
    if (book.isFinished) return true;
    const prog = getBookChapterProgress(book);
    return prog.totalChapters > 0 && prog.completedChapters >= prog.totalChapters && book.outline.length > 0;
  };

  const handleToggleBookFinished = (bookId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = state.books.find((b) => b.id === bookId);
    if (!target) return;
    const nextFinished = !isBookFinished(target);
    setState((prev) => ({
      ...prev,
      books: prev.books.map((b) =>
        b.id === bookId ? { ...b, isFinished: nextFinished } : b
      ),
    }));
    showToast(nextFinished ? 'Marked book as Finished' : 'Marked book as In Progress');
  };

  const finishedBooks = state.books.filter(isBookFinished);
  const finishedBooksCount = finishedBooks.length;
  const finishedExercisesCount = state.sections.filter(
    (s) => getExerciseStats(s).isPassed
  ).length;
  const solvedQuestionsCount = state.sections.reduce(
    (sum, s) => sum + getExerciseStats(s).solved,
    0
  );

  // Minimalist Apple hairline progress bar for inside a book
  const renderSegmentedBar = (pct: number) => (
    <div className="w-full h-[3px] rounded-full bg-black/[0.06] overflow-hidden">
      <div
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        className="h-full bg-[#1D1D1F] transition-all duration-300"
      />
    </div>
  );

  const windowBreadcrumb = activeSection
    ? `${selectedBook?.title || 'Book'} / ${activeSection.title}`
    : activeNav === 'papers'
    ? 'Papers'
    : selectedBook
    ? selectedBook.title
    : 'Principia';

  const renderWindowFrame = (children: React.ReactNode) => (
    <div className="h-screen w-screen overflow-hidden bg-[#F5F5F7] text-[#1D1D1F] select-none">
      <div className="h-full w-full flex flex-col overflow-hidden app-glass-frame text-[#1D1D1F]">
        {/* Folio-style Minimalist Top Window Bar */}
        <header
          onDoubleClick={() => {
            if (isElectronApp) bridgeClient.toggleMaximize();
          }}
          className="h-10 px-5 bg-white/85 backdrop-blur-xl border-b border-black/[0.06] flex items-center justify-between shrink-0 titlebar-drag"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-5 h-5 rounded-md bg-[#1D1D1F] flex items-center justify-center text-white shrink-0">
              <PrincipiaLogo className="w-3 h-3" strokeWidth={2.4} />
            </div>
            <span className="text-xs font-semibold tracking-tight text-[#1D1D1F]">
              Principia
            </span>
            <span className="text-[#86868B] text-xs">/</span>
            <span className="text-xs text-[#86868B] truncate max-w-md">
              {windowBreadcrumb}
            </span>
          </div>

          <div className="flex items-center gap-1 titlebar-nodrag">
            <button
              type="button"
              onClick={() => bridgeClient.minimize()}
              className="w-7 h-6 rounded-md flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition"
              title="Minimize"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => bridgeClient.toggleMaximize()}
              className="w-7 h-6 rounded-md flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition"
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              {isMaximized ? (
                <Copy className="w-3 h-3" />
              ) : (
                <Square className="w-3 h-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => bridgeClient.close()}
              className="w-7 h-6 rounded-md flex items-center justify-center text-[#86868B] hover:text-rose-600 hover:bg-rose-500/10 transition"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex overflow-hidden relative">{children}</div>
      </div>
    </div>
  );

  // If an exercise is open, render ExerciseWorkbenchView inside the frame
  if (activeSection) {
    const activeBook = state.books.find((b) => b.id === activeSection.bookId);
    const activeSubject = state.subjects.find((s) => s.id === activeSection.subjectId);
    const activeCourse = state.courses.find((c) => c.id === activeSection.courseId);

    return renderWindowFrame(
      <>
        <ExerciseWorkbenchView
          section={activeSection}
          book={activeBook}
          subject={activeSubject}
          course={activeCourse}
          subjects={state.subjects}
          courses={state.courses}
          settings={state.settings}
          existingPaper={state.papers.find((p) => p.sectionId === activeSection.id)}
          agyModel={state.settings.agyModel}
          agyUsage={agyUsage}
          agyUsageLoading={loadingAgyUsage}
          onOpenQuotaModal={() => {
            setShowQuotaModal(true);
            refreshAgyUsage();
          }}
          onRefreshAgyUsage={refreshAgyUsage}
          onBack={() => setActiveSectionId(null)}
          onUpdateSection={handleUpdateSection}
          onOpenPdfScanner={(prefNum, mode) => {
            const maxNum = activeSection.questions.reduce((acc, q) => {
              const n = parseInt(q.numberLabel, 10);
              return Number.isFinite(n) ? Math.max(acc, n) : acc;
            }, 0);
            const fallbackNext = String(Math.max(activeSection.questions.length, maxNum) + 1);
            setPreferredQuestionNumber(prefNum || fallbackNext);
            setPdfScannerMode(mode || 'add-question');
            setShowPdfScannerModal(true);
          }}
          onOpenPaperModal={() => setPaperModalSectionId(activeSection.id)}
          onSavePaperRecord={handleSavePaperRecord}
          showToast={showToast}
        />

        {showPdfScannerModal && (
          <PdfExerciseModal
            book={activeBook}
            sectionTitle={activeSection.title}
            initialStartPage={getInitialCropPage(activeSection, activeBook)}
            nextQuestionNumber={preferredQuestionNumber}
            modalMode={pdfScannerMode}
            agyModel={state.settings.agyModel}
            onClose={() => setShowPdfScannerModal(false)}
            onAddSingleQuestion={handleAddSingleQuestionFromModal}
            onAttachImagesToQuestion={handleAttachImagesToQuestion}
            showToast={showToast}
          />
        )}

        {paperModalSection && (
          <PaperPreviewModal
            section={paperModalSection}
            book={state.books.find((b) => b.id === paperModalSection.bookId)}
            subjects={state.subjects}
            courses={state.courses}
            settings={state.settings}
            existingPaper={state.papers.find((p) => p.sectionId === paperModalSection.id)}
            onClose={() => setPaperModalSectionId(null)}
            onSavePaperRecord={handleSavePaperRecord}
            showToast={showToast}
          />
        )}

        {showQuotaModal && (
          <AgyQuotaModal
            usage={agyUsage}
            loading={loadingAgyUsage}
            activeModel={state.settings.agyModel}
            onRefresh={refreshAgyUsage}
            onSelectModel={(model) =>
              setState((prev) => ({
                ...prev,
                settings: { ...prev.settings, agyModel: model },
              }))
            }
            onClose={() => setShowQuotaModal(false)}
          />
        )}

        {toastMessage && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-white/95 backdrop-blur-xl text-[#1D1D1F] text-xs font-medium shadow-[0_8px_30px_rgba(0,0,0,0.12)] border border-black/[0.08]">
            {toastMessage}
          </div>
        )}
      </>
    );
  }

  return renderWindowFrame(
    <div className="flex-1 min-h-0 flex overflow-hidden bg-[#F5F5F7]">
      {/* Slim Left Icon Navigation Rail (Apple Minimalist Style) */}
      <aside className="w-16 h-full bg-white/85 border-r border-black/[0.06] flex flex-col items-center py-5 justify-between shrink-0">
        <div className="flex flex-col items-center gap-6">
          {/* Brand Mark */}
          <button
            type="button"
            onClick={() => {
              setActiveNav('folio');
              setSelectedBookId(null);
            }}
            className="w-10 h-10 rounded-2xl bg-[#1D1D1F] hover:bg-[#333336] flex items-center justify-center text-white shadow-[0_2px_8px_rgba(0,0,0,0.12)] transition"
            title="Principia"
          >
            <PrincipiaLogo className="w-5 h-5" />
          </button>

          {/* Nav Icons */}
          <nav className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setActiveNav('folio');
                setSelectedBookId(null);
              }}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition ${
                activeNav === 'folio'
                  ? 'bg-[#1D1D1F] text-white shadow-[0_2px_6px_rgba(0,0,0,0.12)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.04]'
              }`}
              title="Principia Library"
            >
              <Library className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveNav('papers')}
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition ${
                activeNav === 'papers'
                  ? 'bg-[#1D1D1F] text-white shadow-[0_2px_6px_rgba(0,0,0,0.12)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.04]'
              }`}
              title="Papers"
            >
              <FileText className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowQuotaModal(true);
                refreshAgyUsage();
              }}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.04] transition"
              title="Antigravity Quotas & Usage"
            >
              <Activity className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowOrgModal(true)}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.04] transition"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </nav>
        </div>

        <div className="w-8 h-8 rounded-full bg-[#F5F5F7] border border-black/[0.08] flex items-center justify-center text-[10px] font-mono text-[#86868B]">
          {state.settings.authorName.slice(0, 2).toUpperCase()}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 h-full overflow-y-auto px-8 py-7">
        {activeNav === 'papers' ? (
          /* MIT PAPERS VIEW */
          <div className="max-w-6xl mx-auto space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <FileText className="w-5 h-5 text-[#1D1D1F]" />
                <h1 className="font-serif text-xl font-medium text-[#1D1D1F] tracking-tight">
                  Papers
                </h1>
              </div>

              <div className="inline-flex flex-wrap items-center p-1 rounded-full bg-[#E8E8ED] border border-black/[0.04]">
                {state.subjects.map((subj) => (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => {
                      setPaperSubjectId(subj.id);
                      setPaperCourseId('all');
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                      paperSubjectId === subj.id
                        ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                        : 'text-[#86868B] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {subj.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Course Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPaperCourseId('all')}
                className={`px-3 py-1 rounded-full text-xs transition ${
                  paperCourseId === 'all'
                    ? 'bg-[#1D1D1F] text-white font-medium'
                    : 'bg-white border border-black/[0.06] text-[#86868B] hover:text-[#1D1D1F]'
                }`}
              >
                All Courses
              </button>
              {state.courses
                .filter((c) => c.subjectId === paperSubjectId)
                .map((course) => (
                  <button
                    key={course.id}
                    type="button"
                    onClick={() => setPaperCourseId(course.id)}
                    className={`px-3 py-1 rounded-full text-xs transition ${
                      paperCourseId === course.id
                        ? 'bg-[#1D1D1F] text-white font-medium'
                        : 'bg-white border border-black/[0.06] text-[#86868B] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {course.name}
                  </button>
                ))}
            </div>

            {/* Papers Grid */}
            {(() => {
              const list = state.papers.filter(
                (p) =>
                  p.subjectId === paperSubjectId &&
                  (paperCourseId === 'all' || p.courseId === paperCourseId)
              );
              if (list.length === 0) {
                return (
                  <div className="glass-card rounded-3xl p-14 text-center space-y-2">
                    <FileText className="w-7 h-7 text-[#86868B] mx-auto" />
                    <div className="font-serif text-base font-medium text-[#1D1D1F]">
                      No Papers Yet
                    </div>
                    <p className="text-xs text-[#86868B]">
                      Open any exercise inside a chapter and click Save to compile your paper.
                    </p>
                  </div>
                );
              }
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {list.map((paper) => {
                    const course = state.courses.find((c) => c.id === paper.courseId);
                    return (
                      <div
                        key={paper.id}
                        onClick={() => setActiveSectionId(paper.sectionId)}
                        className="glass-card rounded-2xl p-5 cursor-pointer flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs text-[#86868B]">
                            <span className="uppercase tracking-wider text-[10px] font-medium">
                              {course?.name || 'Course'}
                            </span>
                            <span className="font-mono text-[#1D1D1F] font-medium">
                              {paper.correctSubParts}/{paper.totalSubParts}
                            </span>
                          </div>
                          <h3 className="font-serif text-base font-medium text-[#1D1D1F] line-clamp-2">
                            {paper.title}
                          </h3>
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t border-black/[0.06] text-xs text-[#86868B]">
                          <span className="font-mono">
                            {new Date(paper.updatedAt).toLocaleDateString()}
                          </span>
                          {paper.savedDirectory && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                bridgeClient.openInOS(paper.savedDirectory!);
                              }}
                              className="flex items-center gap-1 text-[#1D1D1F] hover:opacity-70 font-medium"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              <span>Folder</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        ) : !selectedBook ? (
          /* PRINCIPIA HOME VIEW (Folio Apple Minimalist Style) */
          <div className="max-w-6xl mx-auto space-y-7">
            {/* Top Bar: Title + Subject Filter + Import Book */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <PrincipiaLogo className="w-5 h-5 text-[#1D1D1F]" />
                <h1 className="font-serif text-xl font-medium text-[#1D1D1F] tracking-tight">
                  Principia
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex flex-wrap items-center p-1 rounded-full bg-[#E8E8ED] border border-black/[0.04]">
                  <button
                    type="button"
                    onClick={() => setSelectedSubjectFilter('all')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                      selectedSubjectFilter === 'all'
                        ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                        : 'text-[#86868B] hover:text-[#1D1D1F]'
                    }`}
                  >
                    All
                  </button>
                  {state.subjects.map((subj) => (
                    <button
                      key={subj.id}
                      type="button"
                      onClick={() => setSelectedSubjectFilter(subj.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                        selectedSubjectFilter === subj.id
                          ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                          : 'text-[#86868B] hover:text-[#1D1D1F]'
                      }`}
                    >
                      {subj.name}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    refreshDiscoveredPdfs();
                    setShowImportModal(true);
                  }}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-medium shadow-[0_1px_3px_rgba(0,0,0,0.12)] transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Import Book</span>
                </button>
              </div>
            </div>

            {/* Overall Progress Record (Books Finished & Total Exercises Done Across All Books) */}
            <div className="glass-panel rounded-2xl px-6 py-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-6 sm:gap-8">
                <div className="space-y-1">
                  <div className="text-[10px] font-medium text-[#86868B] uppercase tracking-wider">
                    Overall Book Progress
                  </div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-serif text-3xl font-medium text-[#1D1D1F] tracking-tight">
                      {finishedBooksCount}
                    </span>
                    <span className="text-sm text-[#86868B]">
                      {finishedBooksCount === 1 ? 'Book Finished' : 'Books Finished'}
                    </span>
                  </div>
                </div>

                <div className="h-10 w-px bg-black/[0.08] hidden sm:block" />

                <div className="space-y-1">
                  <div className="text-[10px] font-medium text-[#86868B] uppercase tracking-wider">
                    All Books Combined
                  </div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-serif text-3xl font-medium text-[#1D1D1F] tracking-tight">
                      {finishedExercisesCount}
                    </span>
                    <span className="text-sm text-[#86868B]">
                      {finishedExercisesCount === 1 ? 'Exercise Done' : 'Exercises Done'}
                    </span>
                  </div>
                </div>

                <div className="h-10 w-px bg-black/[0.08] hidden sm:block" />

                <div className="space-y-1">
                  <div className="text-[10px] font-medium text-[#86868B] uppercase tracking-wider">
                    Total Solved
                  </div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-serif text-3xl font-medium text-[#1D1D1F] tracking-tight">
                      {solvedQuestionsCount}
                    </span>
                    <span className="text-sm text-[#86868B]">
                      {solvedQuestionsCount === 1 ? 'Question Done' : 'Questions Done'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {finishedBooks.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {finishedBooks.map((b) => (
                      <span
                        key={b.id}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F5F5F7] border border-black/[0.06] text-xs text-[#1D1D1F]"
                      >
                        <CheckCircle2 className="w-3 h-3 text-[#16A34A]" />
                        <span className="truncate max-w-[180px]">{b.title}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] border border-black/[0.05] text-xs font-mono text-[#86868B]">
                  {finishedBooksCount} / {state.books.length} in Library
                </div>
                <div className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] border border-black/[0.05] text-xs font-mono text-[#86868B]">
                  {finishedExercisesCount} / {state.sections.length} Exercises
                </div>
              </div>
            </div>

            {/* Principia Book Grid (Folio Card Aesthetics) */}
            {filteredBooks.length === 0 ? (
              <div className="glass-card rounded-3xl p-16 text-center space-y-4">
                <div className="space-y-1">
                  <h2 className="font-serif text-lg font-medium text-[#1D1D1F]">
                    No Books Imported
                  </h2>
                  <p className="text-xs text-[#86868B]">
                    Import a textbook PDF and set its total chapters to begin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    refreshDiscoveredPdfs();
                    setShowImportModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-medium transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Import Book</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredBooks.map((book) => {
                  const prog = getBookChapterProgress(book);
                  const finished = isBookFinished(book);
                  const course = state.courses.find((c) => c.id === book.courseId);
                  return (
                    <div
                      key={book.id}
                      onClick={() => handleSelectBookFromFolio(book)}
                      className="glass-card rounded-2xl p-5 cursor-pointer flex flex-col justify-between gap-5 group"
                    >
                      <div className="flex items-start gap-4">
                        {/* Cover Thumbnail Pedestal */}
                        <div className="w-16 h-22 rounded-xl bg-[#F5F5F7] border border-black/[0.06] overflow-hidden shrink-0 flex items-center justify-center p-1">
                          {book.coverDataUrl ? (
                            <img
                              src={book.coverDataUrl}
                              alt={book.title}
                              className="w-full h-full object-cover rounded-[3px] shadow-sm"
                            />
                          ) : (
                            <BookOpen className="w-5 h-5 text-[#86868B]" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-medium uppercase tracking-wider text-[#86868B] truncate">
                              {course?.name || 'Course'}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => handleToggleBookFinished(book.id, e)}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition ${
                                  finished
                                    ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                                    : 'bg-[#F5F5F7] text-[#86868B] border-black/[0.06] opacity-0 group-hover:opacity-100 hover:text-[#1D1D1F]'
                                }`}
                                title={finished ? 'Finished (click to unmark)' : 'Mark book as finished'}
                              >
                                {finished ? 'Finished' : 'Mark Done'}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteBook(book.id, e)}
                                className="opacity-0 group-hover:opacity-100 p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition"
                                title="Remove book"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <h3 className="font-serif text-[16px] font-medium text-[#1D1D1F] mt-1 line-clamp-2 leading-snug">
                            {book.title}
                          </h3>
                          <div className="text-xs text-[#86868B] mt-1.5 font-mono">
                            {book.outline.length} added &bull; {prog.totalChapters} total ch
                          </div>
                        </div>
                      </div>

                      {/* Bottom Metric Bar */}
                      <div className="space-y-2.5 pt-2 border-t border-black/[0.06]">
                        <div className="flex items-baseline justify-between">
                          <span className="text-xs text-[#86868B]">Chapters</span>
                          <div className="text-sm font-medium text-[#1D1D1F] font-mono">
                            {prog.completedChapters}
                            <span className="text-xs text-[#86868B]">
                              /{prog.totalChapters}
                            </span>
                          </div>
                        </div>
                        <div className="w-full h-[2px] rounded-full bg-black/[0.06] overflow-hidden">
                          <div
                            style={{ width: `${finished ? 100 : prog.pct}%` }}
                            className="h-full bg-[#1D1D1F] transition-all duration-300"
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#86868B]">
                          <span>of total chapters</span>
                          <span className="font-mono text-[#1D1D1F]">
                            {finished ? '100%' : `${prog.pct}%`}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* OPENED BOOK VIEW: Chapter List -> Exercises (Yellow / Green) + MIT Paper */
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Book Header */}
            <div className="glass-panel rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedBookId(null)}
                    className="p-2 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] border border-black/[0.06] text-[#1D1D1F] transition"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider font-medium text-[#86868B]">
                      {state.courses.find((c) => c.id === selectedBook.courseId)?.name ||
                        'Textbook'}
                    </div>
                    <h1 className="font-serif text-xl font-medium text-[#1D1D1F] tracking-tight">
                      {selectedBook.title}
                    </h1>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingBookForChapters(selectedBook);
                      setPendingTotalChaptersInput(
                        String(selectedBook.totalChapters || selectedBook.outline.length || 12)
                      );
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] border border-black/[0.06] text-xs text-[#1D1D1F] font-mono transition"
                  >
                    Total Chapters: {selectedBook.totalChapters || selectedBook.outline.length || 1}
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenAddChapterModal}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-medium transition shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Chapter</span>
                  </button>
                </div>
              </div>

              {/* Book Chapter Progress Bar */}
              {(() => {
                const prog = getBookChapterProgress(selectedBook);
                return (
                  <div className="space-y-2 pt-2 border-t border-black/[0.06]">
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-[#86868B]">
                        Chapters Passed:{' '}
                        <strong className="text-[#1D1D1F]">{prog.completedChapters}</strong> /{' '}
                        {prog.totalChapters}
                      </span>
                      <span className="font-mono text-xs text-[#1D1D1F] font-medium">
                        {prog.pct}%
                      </span>
                    </div>
                    {renderSegmentedBar(prog.pct)}
                  </div>
                );
              })()}
            </div>

            {/* Chapters List */}
            {selectedBook.outline.length === 0 ? (
              <div className="glass-card rounded-3xl p-12 text-center space-y-3">
                <div className="font-serif text-base font-medium text-[#1D1D1F]">
                  No Chapters Added Yet
                </div>
                <p className="text-xs text-[#86868B]">
                  Add a chapter manually to create exercises and papers.
                </p>
                <button
                  type="button"
                  onClick={handleOpenAddChapterModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Chapter 1</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {selectedBook.outline.map((chapter, idx) => {
                  const chapStats = getChapterStats(selectedBook.id, chapter);
                  const dotClass =
                    chapStats.status === 'passed'
                      ? 'status-dot-passed'
                      : chapStats.status === 'in_progress'
                      ? 'status-dot-progress'
                      : 'status-dot-idle';

                  return (
                    <div key={chapter.id} className="glass-card rounded-2xl p-5 space-y-4">
                      {/* Chapter Header */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className={`w-2.5 h-2.5 rounded-full ${dotClass}`} />
                          <span className="text-xs font-mono text-[#86868B]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <h2 className="font-serif text-base font-medium text-[#1D1D1F]">
                            {chapter.title}
                          </h2>
                          {chapStats.status === 'passed' && (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-medium">
                              Passed
                            </span>
                          )}
                          {chapStats.status === 'in_progress' && (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-medium">
                              In Progress
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenAddExerciseModal(chapter)}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] border border-black/[0.06] text-xs font-medium text-[#1D1D1F] transition"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Exercise</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteChapter(chapter)}
                            className="p-1.5 rounded-full text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition"
                            title="Delete chapter"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Exercises inside this Chapter */}
                      {chapStats.exercises.length === 0 ? (
                        <div className="text-xs text-[#86868B] pl-6">
                          No exercises yet. Click + Add Exercise.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                          {chapStats.exercises.map((exercise) => {
                            const exStats = getExerciseStats(exercise);
                            const hasPaper = state.papers.some(
                              (p) => p.sectionId === exercise.id
                            );

                            return (
                              <div
                                key={exercise.id}
                                onClick={() => setActiveSectionId(exercise.id)}
                                className="rounded-xl bg-[#F5F5F7]/80 hover:bg-[#F5F5F7] border border-black/[0.06] hover:border-black/[0.14] p-4 cursor-pointer transition flex items-center justify-between gap-3 group"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                      exStats.isPassed
                                        ? 'status-dot-passed'
                                        : 'status-dot-progress'
                                    }`}
                                  />
                                  <div className="min-w-0">
                                    <div className="text-sm font-medium text-[#1D1D1F] truncate">
                                      {exercise.title}
                                    </div>
                                    <div className="flex items-center gap-2 text-xs text-[#86868B] mt-0.5">
                                      <span
                                        className={
                                          exStats.isPassed
                                            ? 'text-emerald-700 font-medium'
                                            : 'text-amber-700 font-medium'
                                        }
                                      >
                                        {exStats.isPassed ? 'Passed' : 'In Progress'}
                                      </span>
                                      <span>&bull;</span>
                                      <span className="font-mono">
                                        {exStats.solved}/{exStats.target} Q
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPaperModalSectionId(exercise.id);
                                    }}
                                    className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                                      hasPaper
                                        ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                                        : 'bg-white hover:bg-black/[0.03] text-[#1D1D1F] border-black/[0.08]'
                                    }`}
                                    title="Open Paper Studio"
                                  >
                                    {hasPaper ? (
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                    ) : (
                                      <FileText className="w-3.5 h-3.5" />
                                    )}
                                    <span>Paper</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(e) => handleDeleteExercise(exercise.id, e)}
                                    className="opacity-0 group-hover:opacity-100 p-1.5 rounded-full text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.05] transition"
                                    title="Delete exercise"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* MODAL 1: Import Book (asks Total Chapters in Book before opening) */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-black/[0.08] shadow-[0_24px_60px_rgba(0,0,0,0.14)] overflow-hidden text-[#1D1D1F]">
            <div className="px-6 py-4 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1D1D1F]">Import Book</h3>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              {discoveredPdfs.length > 0 && (
                <div>
                  <label className="block text-[#86868B] mb-1.5">
                    Select from Library Folder
                  </label>
                  <select
                    value={importFilePath}
                    onChange={(e) => {
                      const val = e.target.value;
                      setImportFilePath(val);
                      const found = discoveredPdfs.find((d) => d.filePath === val);
                      if (found) {
                        setImportTitle(found.title || found.fileName.replace(/\.pdf$/i, ''));
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                  >
                    <option value="">-- Choose a PDF or browse below --</option>
                    {discoveredPdfs.map((pdf) => (
                      <option key={pdf.filePath} value={pdf.filePath}>
                        {pdf.fileName} ({pdf.folderCategory})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[#86868B] mb-1.5">PDF File Path</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={importFilePath}
                    onChange={(e) => setImportFilePath(e.target.value)}
                    placeholder="/path/to/textbook.pdf"
                    className="flex-1 px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F] font-mono"
                  />
                  {bridgeClient.isElectron() && (
                    <button
                      type="button"
                      onClick={handleBrowsePdfForImport}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] border border-black/[0.08] text-[#1D1D1F] font-medium"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Browse</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[#86868B] mb-1.5">Book Title</label>
                  <input
                    type="text"
                    value={importTitle}
                    onChange={(e) => setImportTitle(e.target.value)}
                    placeholder="e.g. Calculus Early Transcendentals"
                    className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                  />
                </div>

                <div>
                  <label className="block text-[#1D1D1F] font-medium mb-1.5">
                    Total Chapters
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={importTotalChapters}
                    onChange={(e) => setImportTotalChapters(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.15] text-[#1D1D1F] font-mono font-semibold text-center"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#86868B] mb-1.5">Subject</label>
                  <select
                    value={importSubjectId}
                    onChange={(e) => {
                      const nextSubj = e.target.value;
                      setImportSubjectId(nextSubj);
                      const firstC = state.courses.find((c) => c.subjectId === nextSubj);
                      if (firstC) setImportCourseId(firstC.id);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                  >
                    {state.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[#86868B] mb-1.5">Course</label>
                  <select
                    value={importCourseId}
                    onChange={(e) => setImportCourseId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                  >
                    {state.courses
                      .filter((c) => c.subjectId === importSubjectId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="px-4 py-2 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#1D1D1F]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isImportingBook}
                  onClick={handleImportBookSubmit}
                  className="px-5 py-2 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white font-medium"
                >
                  {isImportingBook ? 'Importing...' : 'Open Book'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Ask Total Chapters before opening a book if not set */}
      {pendingBookForChapters && (
        <div className="fixed inset-0 z-50 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-black/[0.08] shadow-[0_24px_60px_rgba(0,0,0,0.14)] overflow-hidden text-[#1D1D1F]">
            <div className="px-5 py-4 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1D1D1F]">Total Chapters</h3>
              <button
                type="button"
                onClick={() => setPendingBookForChapters(null)}
                className="p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="text-[#1D1D1F] font-medium">{pendingBookForChapters.title}</div>
              <div>
                <label className="block text-[#86868B] mb-1.5">
                  How many chapters total in this book?
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={pendingTotalChaptersInput}
                  onChange={(e) => setPendingTotalChaptersInput(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleConfirmPendingBookChapters();
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.15] text-[#1D1D1F] font-mono text-sm font-semibold text-center"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingBookForChapters(null)}
                  className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#1D1D1F]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPendingBookChapters}
                  className="px-4 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white font-medium"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Add Chapter Manually */}
      {showAddChapterModal && (
        <div className="fixed inset-0 z-50 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-black/[0.08] shadow-[0_24px_60px_rgba(0,0,0,0.14)] overflow-hidden text-[#1D1D1F]">
            <div className="px-5 py-4 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1D1D1F]">Add Chapter</h3>
              <button
                type="button"
                onClick={() => setShowAddChapterModal(false)}
                className="p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[#86868B] mb-1.5">Chapter Name</label>
                <input
                  type="text"
                  value={newChapterTitle}
                  onChange={(e) => setNewChapterTitle(e.target.value)}
                  placeholder="e.g. Chapter 1: Functions and Models"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateChapter();
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddChapterModal(false)}
                  className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#1D1D1F]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCreateChapter}
                  className="px-4 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white font-medium"
                >
                  Add Chapter
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Add Exercise Inside Chapter */}
      {addExerciseChapter && (
        <div className="fixed inset-0 z-50 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-black/[0.08] shadow-[0_24px_60px_rgba(0,0,0,0.14)] overflow-hidden text-[#1D1D1F]">
            <div className="px-5 py-4 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                Add Exercise — {addExerciseChapter.title}
              </h3>
              <button
                type="button"
                onClick={() => setAddExerciseChapter(null)}
                className="p-1 rounded-full text-[#86868B] hover:text-[#1D1D1F]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[#86868B] mb-1.5">Exercise Name</label>
                <input
                  type="text"
                  value={newExerciseTitle}
                  onChange={(e) => setNewExerciseTitle(e.target.value)}
                  placeholder="e.g. 1.1 Four Ways to Represent a Function"
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-[#1D1D1F]"
                />
              </div>
              <div>
                <label className="block text-[#86868B] mb-1.5">Number of Questions</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={newExerciseQuestionCount}
                  onChange={(e) => setNewExerciseQuestionCount(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateExercise();
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.15] text-[#1D1D1F] font-mono font-semibold text-center"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddExerciseChapter(null)}
                  className="px-3.5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#1D1D1F]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCreateExercise}
                  className="px-4 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white font-medium"
                >
                  Create Exercise
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MIT Paper Preview Modal */}
      {paperModalSection && (
        <PaperPreviewModal
          section={paperModalSection}
          book={state.books.find((b) => b.id === paperModalSection.bookId)}
          subjects={state.subjects}
          courses={state.courses}
          settings={state.settings}
          existingPaper={state.papers.find((p) => p.sectionId === paperModalSection.id)}
          onClose={() => setPaperModalSectionId(null)}
          onSavePaperRecord={handleSavePaperRecord}
          showToast={showToast}
        />
      )}

      {/* Settings Modal */}
      {showOrgModal && (
        <OrganizationModal
          subjects={state.subjects}
          courses={state.courses}
          settings={state.settings}
          agyUsage={agyUsage}
          agyUsageLoading={loadingAgyUsage}
          onRefreshAgyUsage={refreshAgyUsage}
          onUpdateSubjects={(subjects) => setState((prev) => ({ ...prev, subjects }))}
          onUpdateCourses={(courses) => setState((prev) => ({ ...prev, courses }))}
          onUpdateSettings={(settings) => setState((prev) => ({ ...prev, settings }))}
          onRescanBooks={() => refreshDiscoveredPdfs(state.settings.bookSourceDirs)}
          onClose={() => setShowOrgModal(false)}
          showToast={showToast}
        />
      )}

      {/* Antigravity Quota Modal */}
      {showQuotaModal && (
        <AgyQuotaModal
          usage={agyUsage}
          loading={loadingAgyUsage}
          activeModel={state.settings.agyModel}
          onRefresh={refreshAgyUsage}
          onSelectModel={(model) =>
            setState((prev) => ({
              ...prev,
              settings: { ...prev.settings, agyModel: model },
            }))
          }
          onClose={() => setShowQuotaModal(false)}
        />
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-white/95 backdrop-blur-xl text-[#1D1D1F] text-xs font-medium shadow-[0_8px_30px_rgba(0,0,0,0.12)] border border-black/[0.08]">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
export default App;
