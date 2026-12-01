import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  ImagePlus,
  Lightbulb,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  PenTool,
  Plus,
  Printer,
  Save,
  Sigma,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AgyModelOption,
  AgyUsageData,
  CourseTopic,
  ExerciseQuestion,
  ExerciseSection,
  ExerciseSubPart,
  ShowcasePaper,
  SubjectTab,
  TextbookItem,
  WorkbenchSettings,
} from '../types/workbench';
import {
  canSkipPrimaryImageForTextProblem,
  checkFastLocalEquivalence,
  generateSubPartSolutionWithAgy,
  gradeExerciseSubPart,
  gradeQuestionAllSubParts,
  gradeTextBatchAcrossQuestions,
} from '../services/mathGrader';
import { bridgeClient } from '../services/bridgeClient';
import { compileAcademicPaperSources } from '../services/paperCompiler';
import { MathDisplay, unwrapFinalAnswerLatex } from './MathDisplay';
import { LatexToolbar } from './LatexToolbar';
import { GraphSketchpad } from './GraphSketchpad';
import { AgyQuotaPill } from './AgyQuotaModal';
import {
  applyObsidianInputChange,
  handleObsidianBackspaceKey,
  handleObsidianTabKey,
} from '../services/obsidianLatexSuite';

interface ExerciseWorkbenchViewProps {
  section: ExerciseSection;
  book?: TextbookItem;
  subject?: SubjectTab;
  course?: CourseTopic;
  subjects?: SubjectTab[];
  courses?: CourseTopic[];
  settings?: WorkbenchSettings;
  existingPaper?: ShowcasePaper;
  agyModel: AgyModelOption;
  agyUsage?: AgyUsageData | null;
  agyUsageLoading?: boolean;
  onOpenQuotaModal?: () => void;
  onRefreshAgyUsage?: () => void;
  onBack: () => void;
  onUpdateSection: (updated: ExerciseSection) => void;
  onOpenPdfScanner: (
    preferredQuestionNumber?: string,
    mode?: 'add-question' | 'attach-reference' | 'recrop-question'
  ) => void;
  onOpenPaperModal?: () => void;
  onSavePaperRecord?: (
    paper: ShowcasePaper,
    updatedSubjectId: string,
    updatedCourseId: string
  ) => void;
  showToast: (msg: string) => void;
}

type WorkbenchTab = 'paper' | 'latex' | 'markdown';

/**
 * Renders Obsidian-style Markdown + LaTeX (supporting $$...$$ display blocks,
 * inline $...$, and bare \begin{aligned}...\end{aligned} blocks) directly onto
 * the MIT OCW academic paper.
 */
const ObsidianPaperMath: React.FC<{ content: string }> = React.memo(({ content }) => {
  const trimmed = content.trim().replace(/(^|\n)\\+\$\$/g, '$1$$$$');
  if (!trimmed) return null;

  // Split by $$ ... $$, \[ ... \], or standalone \begin{...}...\end{...} display math blocks
  const segments = trimmed
    .split(
      /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\begin\{(?:aligned|align\*?|gathered|gather\*?|equation\*?|cases|array|matrix|pmatrix|bmatrix|vmatrix)\}[\s\S]*?\\end\{(?:aligned|align\*?|gathered|gather\*?|equation\*?|cases|array|matrix|pmatrix|bmatrix|vmatrix)\})/g
    )
    .filter((s) => s.trim().length > 0);

  return (
    <div className="space-y-2.5 text-[15px] leading-[1.65] text-[#111111]">
      {segments.map((seg, idx) => {
        const s = seg.trim();
        if (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) {
          const inner = s.slice(2, -2).trim();
          return (
            <div key={idx} className="my-1.5 max-w-full">
              <MathDisplay latex={inner} block={true} />
            </div>
          );
        }

        if (s.startsWith('\\[') && s.endsWith('\\]') && s.length > 4) {
          const inner = s.slice(2, -2).trim();
          return (
            <div key={idx} className="my-1.5 max-w-full">
              <MathDisplay latex={inner} block={true} />
            </div>
          );
        }

        const isEnvBlock = /^\\begin\{(?:aligned|align\*?|gathered|gather\*?|equation\*?|cases|array|matrix|pmatrix|bmatrix|vmatrix)\}/.test(
          s
        );
        const hasRawAlignedLines =
          !s.includes('$') &&
          (/(^|[^\\])&\s*=/.test(s) || (/\\\\/.test(s) && /\\[a-zA-Z]+/.test(s)));

        if (isEnvBlock || hasRawAlignedLines) {
          return (
            <div key={idx} className="my-1.5 max-w-full">
              <MathDisplay latex={s} block={true} />
            </div>
          );
        }

        // Mixed prose + inline $...$ paragraphs
        const paragraphs = s.split(/\n{2,}/).filter((p) => p.trim().length > 0);
        return (
          <div key={idx} className="space-y-1.5">
            {paragraphs.map((para, pIdx) => (
              <div key={pIdx} className="break-words leading-relaxed">
                <MathDisplay latex={para.trim()} mixedTextMode={true} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
});

const DeferredObsidianPreview: React.FC<{ content: string }> = React.memo(
  ({ content }) => {
    const deferred = React.useDeferredValue(content);
    return <ObsidianPaperMath content={deferred} />;
  }
);

export const ExerciseWorkbenchView: React.FC<ExerciseWorkbenchViewProps> = ({
  section,
  book,
  subject,
  course,
  subjects,
  courses,
  settings,
  existingPaper,
  agyModel,
  agyUsage = null,
  agyUsageLoading = false,
  onOpenQuotaModal,
  onRefreshAgyUsage,
  onBack,
  onUpdateSection,
  onOpenPdfScanner,
  onSavePaperRecord,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('paper');
  const [showLeftPane, setShowLeftPane] = useState(true);

  const [selectedQuestionId, setSelectedQuestionId] = useState<string>(
    section.questions[0]?.id || ''
  );

  // Obsidian Live Preview: tracks which sub-part is currently focused for source editing
  const [editingSubPartId, setEditingSubPartId] = useState<string | null>(null);
  const [editingPromptQId, setEditingPromptQId] = useState<string | null>(null);
  const [isEditingTargetCount, setIsEditingTargetCount] = useState(false);
  const [targetCountInput, setTargetCountInput] = useState(
    String(Math.max(section.targetExerciseCount || 10, section.questions.length))
  );

  const [showLatexBar, setShowLatexBar] = useState(false);
  const [obsidianMacrosEnabled, setObsidianMacrosEnabled] = useState(true);
  const [showGraphPadForId, setShowGraphPadForId] = useState<string | null>(null);
  const [showHintForId, setShowHintForId] = useState<string | null>(null);
  const [showRefForId, setShowRefForId] = useState<string | null>(null);

  const [checkingSubPartId, setCheckingSubPartId] = useState<string | null>(null);
  const [generatingSubPartId, setGeneratingSubPartId] = useState<string | null>(null);
  const [checkAllProgress, setCheckAllProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const [fileImages, setFileImages] = useState<Record<string, string>>({});
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [paperTitle, setPaperTitle] = useState(
    existingPaper?.title || `Solutions to ${section.sectionCode || 'Set'} — ${section.title}`
  );
  const [isSavingPaper, setIsSavingPaper] = useState(false);

  const sectionRef = useRef(section);
  sectionRef.current = section;
  const scratchpadRef = useRef<HTMLTextAreaElement>(null);
  const finalAnswerRef = useRef<HTMLTextAreaElement>(null);
  const macroStopsRef = useRef<{ scratchpad: number[]; final: number[] }>({
    scratchpad: [],
    final: [],
  });
  const macroUndoRef = useRef<{
    target: 'scratchpad' | 'final';
    subPartId: string;
    prevText: string;
    prevCursor: number;
  } | null>(null);
  const lastAutofracRef = useRef<{ scratchpad: boolean; final: boolean }>({
    scratchpad: false,
    final: false,
  });
  const pendingSelectionRef = useRef<{
    el: HTMLTextAreaElement;
    cursor: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (pendingSelectionRef.current) {
      const { el, cursor } = pendingSelectionRef.current;
      pendingSelectionRef.current = null;
      if (document.activeElement === el) {
        el.setSelectionRange(cursor, cursor);
      }
    }
  });

  // Sync paperTitle if section changes
  useEffect(() => {
    setPaperTitle(
      existingPaper?.title || `Solutions to ${section.sectionCode || 'Set'} — ${section.title}`
    );
  }, [section.id, existingPaper?.title, section.sectionCode, section.title]);

  // Keep selectedQuestionId valid when questions change
  useEffect(() => {
    if (section.questions.length === 0) {
      setSelectedQuestionId('');
      return;
    }
    const exists = section.questions.some((q) => q.id === selectedQuestionId);
    if (!exists) {
      setSelectedQuestionId(section.questions[section.questions.length - 1].id);
    }
  }, [section.questions, selectedQuestionId]);

  // Load persisted sourceImagePath data URLs lazily for cropped questions
  const activeQuestion = useMemo(
    () =>
      section.questions.find((q) => q.id === selectedQuestionId) ||
      section.questions[0] ||
      null,
    [section.questions, selectedQuestionId]
  );

  useEffect(() => {
    if (!activeQuestion) return;
    if (activeQuestion.snipImageDataUrl) return;
    const imgPath = activeQuestion.sourceImagePath;
    if (!imgPath || fileImages[imgPath]) return;

    bridgeClient.readImageDataUrl(imgPath).then((dataUrl) => {
      if (dataUrl) {
        setFileImages((prev) => ({ ...prev, [imgPath]: dataUrl }));
      }
    });
  }, [activeQuestion, fileImages]);

  // Obsidian LaTeX Suite macro handlers for both scratchpad and final answer box
  const applyFieldValue = (
    target: 'scratchpad' | 'final',
    qId: string,
    spId: string,
    nextVal: string
  ) => {
    updateSubPartByIds(qId, spId, (cur) => ({
      ...cur,
      ...(target === 'scratchpad'
        ? { scratchpadLatex: nextVal }
        : { finalAnswerLatex: nextVal }),
      status:
        cur.status === 'unstarted' && nextVal.trim() ? 'in_progress' : cur.status,
    }));
  };

  const handleMacroTextChange = (
    target: 'scratchpad' | 'final',
    q: ExerciseQuestion,
    sp: ExerciseSubPart,
    el: HTMLTextAreaElement
  ) => {
    const rawNextText = el.value;
    const nextCursor = el.selectionStart ?? rawNextText.length;
    const prevText =
      target === 'scratchpad' ? sp.scratchpadLatex : sp.finalAnswerLatex;

    if (!obsidianMacrosEnabled) {
      applyFieldValue(target, q.id, sp.id, rawNextText);
      return;
    }

    const prevCursorGuess = Math.max(
      0,
      nextCursor - Math.max(0, rawNextText.length - prevText.length)
    );
    const result = applyObsidianInputChange({
      prevText,
      nextText: rawNextText,
      prevCursor: prevCursorGuess,
      nextCursor,
      alwaysMath: target === 'final',
      currentStops: macroStopsRef.current[target],
      justAutofractioned: lastAutofracRef.current[target],
    });

    macroStopsRef.current[target] = result.stops;
    lastAutofracRef.current[target] = Boolean(result.didAutofraction);

    if (result.handled) {
      macroUndoRef.current = {
        target,
        subPartId: sp.id,
        prevText: rawNextText,
        prevCursor: nextCursor,
      };
      pendingSelectionRef.current = { el, cursor: result.cursor };
      applyFieldValue(target, q.id, sp.id, result.text);
    } else {
      macroUndoRef.current = null;
      applyFieldValue(target, q.id, sp.id, rawNextText);
    }
  };

  const handleMacroKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    target: 'scratchpad' | 'final',
    q: ExerciseQuestion,
    sp: ExerciseSubPart
  ) => {
    const el = e.currentTarget;
    const curText =
      target === 'scratchpad' ? sp.scratchpadLatex : sp.finalAnswerLatex;

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleCheckSubPart(q, sp);
      return;
    }

    if (target === 'final' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleCheckSubPart(q, sp);
      return;
    }

    if (!obsidianMacrosEnabled) return;

    // 1-step Undo right after an automatic macro expansion (`Ctrl+Z` / `Cmd+Z`)
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      e.key.toLowerCase() === 'z' &&
      macroUndoRef.current &&
      macroUndoRef.current.target === target &&
      macroUndoRef.current.subPartId === sp.id
    ) {
      e.preventDefault();
      const snap = macroUndoRef.current;
      macroUndoRef.current = null;
      macroStopsRef.current[target] = [];
      pendingSelectionRef.current = { el, cursor: snap.prevCursor };
      applyFieldValue(target, q.id, sp.id, snap.prevText);
      return;
    }

    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const res = handleObsidianTabKey({
        text: curText,
        cursor: el.selectionStart ?? curText.length,
        shiftKey: e.shiftKey,
        alwaysMath: target === 'final',
        currentStops: macroStopsRef.current[target],
      });
      if (res.handled) {
        e.preventDefault();
        macroStopsRef.current[target] = res.stops;
        pendingSelectionRef.current = { el, cursor: res.cursor };
        if (res.text !== curText) {
          applyFieldValue(target, q.id, sp.id, res.text);
        } else {
          el.setSelectionRange(res.cursor, res.cursor);
        }
      }
      return;
    }

    if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const res = handleObsidianBackspaceKey({
        text: curText,
        selectionStart: el.selectionStart ?? 0,
        selectionEnd: el.selectionEnd ?? 0,
        alwaysMath: target === 'final',
        currentStops: macroStopsRef.current[target],
      });
      if (res.handled) {
        e.preventDefault();
        macroStopsRef.current[target] = res.stops;
        lastAutofracRef.current[target] = false;
        pendingSelectionRef.current = { el, cursor: res.cursor };
        applyFieldValue(target, q.id, sp.id, res.text);
      }
    }
  };

  // Esc key finishes inline Obsidian block editing cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && editingSubPartId) {
        setEditingSubPartId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingSubPartId]);

  const activeQuestionImage =
    activeQuestion?.snipImageDataUrl ||
    (activeQuestion?.sourceImagePath ? fileImages[activeQuestion.sourceImagePath] : undefined);

  const allSubParts = section.questions.flatMap((q) => q.subParts);
  const totalSubParts = allSubParts.length;
  const solvedSubParts = allSubParts.filter((sp) => sp.status === 'correct').length;

  const isQuestionFullyCorrect = (q: ExerciseQuestion) =>
    q.subParts.length > 0 && q.subParts.every((sp) => sp.status === 'correct');
  const completedQuestions = section.questions.filter(isQuestionFullyCorrect).length;
  const targetQuestions = Math.max(
    section.targetExerciseCount || 10,
    section.questions.length
  );
  const maxNumLabel = section.questions.reduce((max, q) => {
    const n = parseInt(q.numberLabel, 10);
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 0);
  const nextQuestionNum = Math.max(section.questions.length, maxNumLabel) + 1;

  const resolvedSettings: WorkbenchSettings = settings || {
    outputRootDir: '/home/felix/Math',
    bookSourceDirs: [],
    agyModel,
    authorName: 'Felix',
    institutionHeader: 'MIT 18.01 Single Variable Calculus',
    autoCompilePaperOnFinish: false,
  };

  // Lightweight MIT Paper header metadata (avoids full KaTeX paper recompilation per keystroke)
  const activeSubjectObj = subject || subjects?.[0];
  const activeCourseObj = course || courses?.[0];
  const paperHeaderInfo = useMemo(
    () => ({
      courseHeader: `${activeCourseObj?.courseCode || '18.01'} ${activeCourseObj?.name || 'Calculus'}`,
      exerciseHeader: section.sectionCode || section.title,
      authorName: resolvedSettings.authorName || 'Felix',
      institutionHeader:
        resolvedSettings.institutionHeader ||
        `${new Date().getMonth() >= 7 ? 'Fall' : 'Spring'} ${new Date().getFullYear()}`,
      updatedAt: existingPaper?.updatedAt || Date.now(),
    }),
    [
      activeCourseObj?.courseCode,
      activeCourseObj?.name,
      section.sectionCode,
      section.title,
      resolvedSettings.authorName,
      resolvedSettings.institutionHeader,
      existingPaper?.updatedAt,
    ]
  );

  // Compile full .tex / .md / .html ONLY when viewing LaTeX/Markdown tabs or on demand
  const compileFullPaperNow = () =>
    compileAcademicPaperSources({
      section: sectionRef.current,
      book,
      subject: activeSubjectObj,
      course: activeCourseObj,
      settings: resolvedSettings,
      customPaperTitle: paperTitle,
      includeUnansweredWithRef: false,
    });

  const compiled = useMemo(
    () => (activeTab !== 'paper' ? compileFullPaperNow() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTab, section, book, activeSubjectObj, activeCourseObj, resolvedSettings, paperTitle]
  );

  // Safe async state mutator for a specific (questionId, subPartId)
  const updateSubPartByIds = (
    questionId: string,
    subPartId: string,
    updater: (sp: ExerciseSubPart) => ExerciseSubPart
  ) => {
    const latest = sectionRef.current;
    onUpdateSection({
      ...latest,
      questions: latest.questions.map((q) =>
        q.id !== questionId
          ? q
          : {
              ...q,
              subParts: q.subParts.map((sp) => (sp.id === subPartId ? updater(sp) : sp)),
            }
      ),
    });
  };

  const updateQuestionById = (
    questionId: string,
    updater: (q: ExerciseQuestion) => ExerciseQuestion
  ) => {
    const latest = sectionRef.current;
    onUpdateSection({
      ...latest,
      questions: latest.questions.map((q) => (q.id === questionId ? updater(q) : q)),
    });
  };

  const getQuestionImage = (q: ExerciseQuestion) =>
    q.snipImageDataUrl || (q.sourceImagePath ? fileImages[q.sourceImagePath] : undefined);

  const handleInsertSnippet = (questionId: string, subPartId: string, snippet: string) => {
    const q = sectionRef.current.questions.find((item) => item.id === questionId);
    const sp = q?.subParts.find((item) => item.id === subPartId);
    if (!sp) return;

    const textarea = scratchpadRef.current;
    if (!textarea) {
      updateSubPartByIds(questionId, subPartId, (cur) => ({
        ...cur,
        scratchpadLatex: cur.scratchpadLatex ? `${cur.scratchpadLatex} ${snippet}` : snippet,
        status: cur.status === 'unstarted' ? 'in_progress' : cur.status,
      }));
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = sp.scratchpadLatex;
    const nextVal = val.slice(0, start) + snippet + val.slice(end);
    updateSubPartByIds(questionId, subPartId, (cur) => ({
      ...cur,
      scratchpadLatex: nextVal,
      status: cur.status === 'unstarted' ? 'in_progress' : cur.status,
    }));

    setTimeout(() => {
      textarea.focus();
      const cursor = start + snippet.length;
      textarea.setSelectionRange(cursor, cursor);
    }, 0);
  };

  const handleCheckSubPart = async (
    q: ExerciseQuestion,
    sp: ExerciseSubPart,
    forceStepCheck = false
  ) => {
    if (
      !sp.finalAnswerLatex.trim() &&
      !sp.scratchpadLatex.trim() &&
      !sp.answerGraphDataUrl
    ) {
      showToast('Write your solution or final answer on the paper first.');
      return;
    }

    const usedFastLocal =
      !forceStepCheck &&
      !sp.answerGraphDataUrl &&
      Boolean(sp.referenceAnswerLatex.trim()) &&
      checkFastLocalEquivalence(sp.finalAnswerLatex, sp.referenceAnswerLatex);

    setCheckingSubPartId(sp.id);
    try {
      const qImg = usedFastLocal ? undefined : getQuestionImage(q);
      const res = await gradeExerciseSubPart({
        questionNumberLabel: q.numberLabel,
        questionPrompt: `${q.promptText}${sp.questionLatex ? ` — (${sp.partLabel}) ${sp.questionLatex}` : ''}`,
        questionImageDataUrl: qImg,
        additionalImageDataUrls: q.referenceImages,
        subPart: sp,
        model: agyModel,
        forceDeepStepCheck: forceStepCheck || Boolean(sp.answerGraphDataUrl),
      });

      updateSubPartByIds(q.id, sp.id, (cur) => ({
        ...cur,
        status: res.isCorrect ? 'correct' : 'needs_review',
        lastUpdatedAt: Date.now(),
        feedbackMessage: res.feedbackMessage,
        mistakeDiagnosis: res.mistakeDiagnosis,
        referenceAnswerLatex: cur.referenceAnswerLatex || res.computedReferenceAnswer || '',
        referenceStepsLatex: cur.referenceStepsLatex || res.computedReferenceSteps || '',
      }));

      if (!usedFastLocal) {
        onRefreshAgyUsage?.();
      }
    } finally {
      setCheckingSubPartId(null);
    }
  };

  const handleCheckAllPaper = async () => {
    const currentQuestions = sectionRef.current.questions;
    const allAttempted = currentQuestions.flatMap((q) =>
      q.subParts
        .filter(
          (sp) =>
            sp.finalAnswerLatex.trim() ||
            sp.scratchpadLatex.trim() ||
            sp.answerGraphDataUrl
        )
        .map((sp) => ({ question: q, subPart: sp }))
    );

    const totalParts = allAttempted.length;
    if (totalParts === 0) {
      showToast('Write your solution on at least one problem before running Check All.');
      return;
    }

    setCheckAllProgress({ done: 0, total: totalParts });
    let doneCount = 0;
    let verifiedCount = 0;
    let needsReviewCount = 0;
    let invokedAgy = false;

    const applyBatchResultsToSection = (
      resultsBySubPartId: Record<string, { isCorrect: boolean; feedbackMessage: string; mistakeDiagnosis?: string; computedReferenceAnswer?: string; computedReferenceSteps?: string }>
    ) => {
      const latest = sectionRef.current;
      onUpdateSection({
        ...latest,
        questions: latest.questions.map((item) => ({
          ...item,
          subParts: item.subParts.map((sp) => {
            const r = resultsBySubPartId[sp.id];
            if (!r) return sp;
            return {
              ...sp,
              status: r.isCorrect ? 'correct' : 'needs_review',
              lastUpdatedAt: Date.now(),
              feedbackMessage: r.feedbackMessage,
              mistakeDiagnosis: r.mistakeDiagnosis,
              referenceAnswerLatex:
                sp.referenceAnswerLatex || r.computedReferenceAnswer || '',
              referenceStepsLatex:
                sp.referenceStepsLatex || r.computedReferenceSteps || '',
            };
          }),
        })),
      });
    };

    try {
      // 1. Fast local check (~0 ms, 0 agy tokens) for any sub-part with a cached reference answer
      const localResults: Record<string, { isCorrect: boolean; feedbackMessage: string }> = {};
      const remainingItems: Array<{ question: ExerciseQuestion; subPart: ExerciseSubPart }> = [];

      for (const item of allAttempted) {
        const refFinal = item.subPart.referenceAnswerLatex.trim();
        const userFinal = item.subPart.finalAnswerLatex.trim();
        if (
          !item.subPart.answerGraphDataUrl &&
          refFinal &&
          userFinal &&
          checkFastLocalEquivalence(userFinal, refFinal)
        ) {
          localResults[item.subPart.id] = {
            isCorrect: true,
            feedbackMessage: `Correct! Matches reference result (${refFinal}).`,
          };
          verifiedCount += 1;
          doneCount += 1;
        } else {
          remainingItems.push(item);
        }
      }

      if (Object.keys(localResults).length > 0) {
        applyBatchResultsToSection(localResults);
        setCheckAllProgress({ done: doneCount, total: totalParts });
      }

      if (remainingItems.length === 0) {
        showToast(`Verified all ${totalParts} parts locally in <1s (0 agy usage).`);
        return;
      }

      // 2. Separate text-ready items (no image / no read_file turn needed) vs image-required questions
      const textReadyItems: Array<{ question: ExerciseQuestion; subPart: ExerciseSubPart }> = [];
      const imageQuestionsMap = new Map<
        string,
        { question: ExerciseQuestion; attempted: ExerciseSubPart[] }
      >();

      for (const item of remainingItems) {
        const isTextReady =
          !item.subPart.answerGraphDataUrl &&
          canSkipPrimaryImageForTextProblem({
            promptText: item.question.promptText,
            questionLatex: item.subPart.questionLatex,
            referenceAnswerLatex: item.subPart.referenceAnswerLatex,
            hasReferenceImages: Boolean(item.question.referenceImages?.length),
          });
        if (isTextReady) {
          textReadyItems.push(item);
        } else {
          const existing = imageQuestionsMap.get(item.question.id);
          if (existing) {
            existing.attempted.push(item.subPart);
          } else {
            imageQuestionsMap.set(item.question.id, {
              question: item.question,
              attempted: [item.subPart],
            });
          }
        }
      }

      invokedAgy = true;

      // Batch text-ready items (up to 6 sub-parts per single agy call)
      const textChunks: Array<Array<{ question: ExerciseQuestion; subPart: ExerciseSubPart }>> = [];
      for (let i = 0; i < textReadyItems.length; i += 6) {
        textChunks.push(textReadyItems.slice(i, i + 6));
      }

      const imageJobs = Array.from(imageQuestionsMap.values());
      const loadedImgCache: Record<string, string> = { ...fileImages };
      if (imageJobs.length > 0) {
        await Promise.all(
          imageJobs.map(async ({ question }) => {
            if (
              !question.snipImageDataUrl &&
              question.sourceImagePath &&
              !loadedImgCache[question.sourceImagePath]
            ) {
              const dataUrl = await bridgeClient.readImageDataUrl(question.sourceImagePath);
              if (dataUrl) {
                loadedImgCache[question.sourceImagePath] = dataUrl;
              }
            }
          })
        );
      }

      // Run text batches + image-required question jobs with bounded concurrency
      const tasks: Array<() => Promise<void>> = [
        ...textChunks.map((chunk) => async () => {
          const batchRes = await gradeTextBatchAcrossQuestions({
            items: chunk,
            model: agyModel,
          });
          for (const { subPart } of chunk) {
            if (batchRes[subPart.id]?.isCorrect) verifiedCount += 1;
            else needsReviewCount += 1;
          }
          doneCount += chunk.length;
          setCheckAllProgress({ done: doneCount, total: totalParts });
          applyBatchResultsToSection(batchRes);
        }),
        ...imageJobs.map(({ question, attempted }) => async () => {
          const qImg =
            question.snipImageDataUrl ||
            (question.sourceImagePath ? loadedImgCache[question.sourceImagePath] : undefined);
          const batchRes = await gradeQuestionAllSubParts({
            question,
            questionImageDataUrl: qImg,
            additionalImageDataUrls: question.referenceImages,
            model: agyModel,
            subPartsToGrade: attempted,
          });
          for (const sp of attempted) {
            if (batchRes[sp.id]?.isCorrect) verifiedCount += 1;
            else needsReviewCount += 1;
          }
          doneCount += attempted.length;
          setCheckAllProgress({ done: doneCount, total: totalParts });
          applyBatchResultsToSection(batchRes);
        }),
      ];

      let cursor = 0;
      const concurrency = Math.min(3, tasks.length);
      const worker = async () => {
        while (cursor < tasks.length) {
          const idx = cursor++;
          await tasks[idx]();
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      showToast(
        `Checked ${totalParts} parts: ${verifiedCount} verified, ${needsReviewCount} need review.`
      );
    } finally {
      setCheckAllProgress(null);
      if (invokedAgy) {
        onRefreshAgyUsage?.();
      }
    }
  };

  const handleGenerateReference = async (q: ExerciseQuestion, sp: ExerciseSubPart) => {
    setGeneratingSubPartId(sp.id);
    try {
      const qImg = getQuestionImage(q);
      const res = await generateSubPartSolutionWithAgy({
        questionNumberLabel: q.numberLabel,
        questionPrompt: q.promptText,
        questionImageDataUrl: qImg,
        additionalImageDataUrls: q.referenceImages,
        subPart: sp,
        model: agyModel,
      });

      if (res.ok) {
        updateSubPartByIds(q.id, sp.id, (cur) => ({
          ...cur,
          referenceStepsLatex: res.referenceStepsLatex || cur.referenceStepsLatex,
          referenceAnswerLatex: res.referenceAnswerLatex || cur.referenceAnswerLatex,
          hintLatex: res.hintLatex || cur.hintLatex,
        }));
        onRefreshAgyUsage?.();
      } else {
        showToast(res.error || 'Could not generate solution.');
      }
    } finally {
      setGeneratingSubPartId(null);
    }
  };

  const handleAddSubPartToQuestion = (q: ExerciseQuestion) => {
    const nextLetter = String.fromCharCode(97 + q.subParts.length);
    const newSp: ExerciseSubPart = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      partLabel: nextLetter,
      questionLatex: '',
      scratchpadLatex: '',
      finalAnswerLatex: '',
      referenceStepsLatex: '',
      referenceAnswerLatex: '',
      status: 'unstarted',
      lastUpdatedAt: Date.now(),
    };
    updateQuestionById(q.id, (cur) => ({
      ...cur,
      subParts: [...cur.subParts, newSp],
    }));
    setSelectedQuestionId(q.id);
    setEditingSubPartId(newSp.id);
  };

  const handleDeleteQuestion = (questionId: string) => {
    const next = section.questions.filter((q) => q.id !== questionId);
    onUpdateSection({
      ...section,
      questions: next,
    });
    if (selectedQuestionId === questionId) {
      setSelectedQuestionId(next[0]?.id || '');
    }
    showToast('Question removed');
  };

  const handleAddBlankQuestion = () => {
    const qNumStr = String(nextQuestionNum);
    const qId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const spId = `${qId}-sp-0`;
    const newQ: ExerciseQuestion = {
      id: qId,
      numberLabel: qNumStr,
      promptText: `Question ${qNumStr}`,
      subParts: [
        {
          id: spId,
          partLabel: '',
          questionLatex: '',
          scratchpadLatex: '',
          finalAnswerLatex: '',
          referenceStepsLatex: '',
          referenceAnswerLatex: '',
          status: 'unstarted',
        },
      ],
    };
    const latest = sectionRef.current;
    const nextQuestions = [...latest.questions, newQ];
    onUpdateSection({
      ...latest,
      targetExerciseCount: Math.max(latest.targetExerciseCount || 0, nextQuestions.length),
      questions: nextQuestions,
    });
    setSelectedQuestionId(qId);
    setActiveTab('paper');
    setEditingSubPartId(spId);
    setTimeout(() => scratchpadRef.current?.focus(), 30);
    showToast(`Added Q${qNumStr}`);
  };

  const handleCommitTargetCount = () => {
    const parsed = parseInt(targetCountInput.trim(), 10);
    const minValid = Math.max(1, section.questions.length);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(minValid, Math.min(500, parsed));
      const latest = sectionRef.current;
      onUpdateSection({
        ...latest,
        targetExerciseCount: clamped,
      });
      setTargetCountInput(String(clamped));
    } else {
      setTargetCountInput(String(targetQuestions));
    }
    setIsEditingTargetCount(false);
  };

  const attachImagesToActiveQuestion = (urls: string[]) => {
    if (!activeQuestion || urls.length === 0) return;
    const hasPrimary = Boolean(
      activeQuestion.snipImageDataUrl || activeQuestion.sourceImagePath
    );
    updateQuestionById(activeQuestion.id, (cur) => {
      const curHasPrimary = Boolean(cur.snipImageDataUrl || cur.sourceImagePath);
      if (!curHasPrimary) {
        const [first, ...rest] = urls;
        return {
          ...cur,
          snipImageDataUrl: first,
          referenceImages: [...(cur.referenceImages || []), ...rest],
        };
      }
      return {
        ...cur,
        referenceImages: [...(cur.referenceImages || []), ...urls],
      };
    });
    showToast(
      !hasPrimary
        ? `Added ${urls.length === 1 ? 'question image' : `${urls.length} images`} to Q${activeQuestion.numberLabel}`
        : `Attached ${urls.length} reference image${urls.length > 1 ? 's' : ''} to Q${activeQuestion.numberLabel}`
    );
  };

  const handleUploadReferenceFiles = (files: FileList | File[]) => {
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
      attachImagesToActiveQuestion(valid);
    });
  };

  const handleRemoveQuestionImage = (
    questionId: string,
    kind: 'main' | 'ref',
    refIdx?: number
  ) => {
    updateQuestionById(questionId, (cur) => {
      const curRefs = cur.referenceImages || [];
      if (kind === 'main') {
        const [promoted, ...remainingRefs] = curRefs;
        return {
          ...cur,
          snipImageDataUrl: promoted,
          sourceImagePath: undefined,
          referenceImages: remainingRefs.length > 0 ? remainingRefs : undefined,
        };
      }
      const nextRefs = curRefs.filter((_, idx) => idx !== refIdx);
      return {
        ...cur,
        referenceImages: nextRefs.length > 0 ? nextRefs : undefined,
      };
    });
  };

  const handlePasteCropImage = async (e: React.ClipboardEvent) => {
    if (!activeQuestion) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          if (dataUrl) attachImagesToActiveQuestion([dataUrl]);
        };
        reader.readAsDataURL(file);
        return;
      }
    }
  };

  const scrollToQuestionOnPaper = (q: ExerciseQuestion) => {
    setSelectedQuestionId(q.id);
    setActiveTab('paper');
    setTimeout(() => {
      document
        .getElementById(`paper-q-${q.numberLabel}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const handleSavePaper = async () => {
    const targetSubjId = section.subjectId || subject?.id || subjects?.[0]?.id || 'subj-math';
    const targetCourseId = section.courseId || course?.id || courses?.[0]?.id || 'course-calc';
    const targetSubj =
      subject || subjects?.find((s) => s.id === targetSubjId) || { id: targetSubjId, name: 'Mathematics' };
    const targetCourse =
      course || courses?.find((c) => c.id === targetCourseId) || { id: targetCourseId, name: 'Calculus' };

    setIsSavingPaper(true);
    try {
      const compiledNow = compileFullPaperNow();
      const result = await bridgeClient.savePaper({
        outputRootDir: resolvedSettings.outputRootDir,
        subjectName: targetSubj.name,
        courseName: targetCourse.name,
        paperTitle,
        latexSource: compiledNow.latexSource,
        markdownSource: compiledNow.markdownSource,
        htmlSource: compiledNow.htmlSource,
      });

      if (result.canceled) {
        return;
      }
      if (!result.ok) {
        showToast(result.error || 'Failed to save PDF');
        return;
      }

      const savedDir = result.directory || '';
      const paperRecord: ShowcasePaper = {
        ...compiledNow.paperMeta,
        id: existingPaper?.id || compiledNow.paperMeta.id,
        savedDirectory: savedDir || existingPaper?.savedDirectory,
        texPath: undefined,
        mdPath: undefined,
        htmlPath: undefined,
        pdfPath: result.pdfPath,
        updatedAt: Date.now(),
      };

      onSavePaperRecord?.(paperRecord, targetSubjId, targetCourseId);
      showToast(`Saved PDF to ${result.pdfPath || savedDir}`);
    } finally {
      setIsSavingPaper(false);
    }
  };

  const handlePrintOrExportPdf = () => {
    const compiledNow = compileFullPaperNow();
    const printWin = window.open('', '_blank', 'width=940,height=920');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(compiledNow.htmlSource);
      printWin.document.close();
      setTimeout(() => {
        printWin.focus();
        printWin.print();
      }, 650);
    } else {
      const blob = new Blob([compiledNow.htmlSource], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${paperTitle.replace(/[^a-z0-9]/gi, '_')}.html`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleCopySource = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showToast(`Copied ${label}`);
  };

  const handleDownloadSource = (text: string, ext: string) => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${paperTitle.replace(/[^a-z0-9]/gi, '_')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#F5F5F7]">
      {/* Unified Minimal Top Bar */}
      <header className="h-14 shrink-0 px-5 border-b border-black/[0.06] bg-white/85 backdrop-blur-xl flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-xs font-medium text-[#1D1D1F] transition shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLeftPane((v) => !v)}
            className="p-1.5 rounded-lg bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] transition shrink-0"
            title={showLeftPane ? 'Hide Questions Panel' : 'Show Questions Panel'}
          >
            {showLeftPane ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="min-w-0 flex-1 max-w-md">
            <input
              type="text"
              value={paperTitle}
              onChange={(e) => setPaperTitle(e.target.value)}
              className="w-full bg-transparent text-sm font-semibold text-[#1D1D1F] focus:outline-none focus:bg-black/[0.04] px-2 py-0.5 rounded-md truncate border border-transparent focus:border-black/10"
              title="Paper Title"
            />
            <div className="px-2 text-[11px] text-[#86868B] truncate">
              {book?.title || 'Problem Set'} · {solvedSubParts}/{totalSubParts} verified
            </div>
          </div>
        </div>

        {/* Center/Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Paper / LaTeX / Markdown Switcher */}
          <div className="flex items-center bg-[#E8E8ED] p-1 rounded-full">
            <button
              type="button"
              onClick={() => setActiveTab('paper')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition ${
                activeTab === 'paper'
                  ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Paper</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('latex')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition ${
                activeTab === 'latex'
                  ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F]'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>LaTeX</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('markdown')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition ${
                activeTab === 'markdown'
                  ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[#86868B] hover:text-[#1D1D1F]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Markdown</span>
            </button>
          </div>

          {onOpenQuotaModal && (
            <AgyQuotaPill
              usage={agyUsage}
              loading={agyUsageLoading}
              activeModel={agyModel}
              onClick={onOpenQuotaModal}
            />
          )}

          <button
            type="button"
            disabled={checkAllProgress !== null || checkingSubPartId !== null}
            onClick={handleCheckAllPaper}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition disabled:opacity-50"
            title="Check all answered problems on this paper"
          >
            {checkAllProgress ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {checkAllProgress
                ? `Checking ${checkAllProgress.done}/${checkAllProgress.total}`
                : 'Check All'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenPdfScanner(String(nextQuestionNum))}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-semibold transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Submit Question</span>
          </button>

          <button
            type="button"
            onClick={handlePrintOrExportPdf}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-xs font-medium text-[#1D1D1F] transition"
            title="Print / Export PDF"
          >
            <Printer className="w-3.5 h-3.5 text-[#1D1D1F]" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            disabled={isSavingPaper}
            onClick={handleSavePaper}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-xs font-medium text-[#1D1D1F] transition disabled:opacity-50"
          >
            {isSavingPaper ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5 text-[#1D1D1F]" />
            )}
            <span>Save</span>
          </button>

          {existingPaper?.savedDirectory && (
            <button
              type="button"
              onClick={() => bridgeClient.openInOS(existingPaper.savedDirectory!)}
              className="p-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] transition"
              title="Open Saved Paper Folder"
            >
              <FolderOpen className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Split: Left Question Submit & Crop Reference | Center Live Obsidian MIT Paper */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Pane: Submitted Questions + Cropped PDF Image Reference */}
        {showLeftPane && (
          <aside className="w-[330px] shrink-0 border-r border-black/[0.06] bg-white flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-black/[0.06] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#86868B]">
                <span>Questions ({completedQuestions}/</span>
                {isEditingTargetCount ? (
                  <input
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    value={targetCountInput}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) =>
                      setTargetCountInput(e.target.value.replace(/[^\d]/g, ''))
                    }
                    onBlur={handleCommitTargetCount}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCommitTargetCount();
                      if (e.key === 'Escape') {
                        setTargetCountInput(String(targetQuestions));
                        setIsEditingTargetCount(false);
                      }
                    }}
                    className="w-11 px-1 py-0.5 rounded bg-[#F5F5F7] border border-black/20 font-mono text-[11px] text-center text-[#1D1D1F]"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetCountInput(String(targetQuestions));
                      setIsEditingTargetCount(true);
                    }}
                    title="Click to adjust total question count for this exercise"
                    className="underline decoration-dotted underline-offset-2 hover:text-[#1D1D1F] font-mono"
                  >
                    {targetQuestions}
                  </button>
                )}
                <span>)</span>
              </div>
              <button
                type="button"
                onClick={() => onOpenPdfScanner(String(nextQuestionNum))}
                className="text-[11px] text-[#1D1D1F] hover:text-[#86868B] font-semibold flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                <span>Crop PDF</span>
              </button>
            </div>

            {/* Compact Scrollable List of Questions */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
              {section.questions.map((q) => {
                const isSelected = q.id === activeQuestion?.id;
                const allCorrect = isQuestionFullyCorrect(q);
                const anyStarted = q.subParts.some((sp) => sp.status !== 'unstarted');
                const indicatorClass = allCorrect
                  ? 'bg-emerald-500'
                  : anyStarted
                    ? 'bg-amber-500'
                    : 'bg-black/20';

                return (
                  <div
                    key={q.id}
                    onClick={() => scrollToQuestionOnPaper(q)}
                    className={`rounded-xl p-2.5 cursor-pointer border transition ${
                      isSelected
                        ? 'bg-[#F5F5F7] border-black/20 shadow-[0_1px_4px_rgba(0,0,0,0.04)]'
                        : 'bg-white border-black/[0.06] hover:bg-[#F5F5F7]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${indicatorClass}`} />
                        <span className="text-xs font-mono font-semibold text-[#1D1D1F]">
                          Q{q.numberLabel}
                        </span>
                        <span className="text-[11px] text-[#86868B] truncate">
                          {q.subParts.filter((sp) => sp.status === 'correct').length}/
                          {q.subParts.length}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddSubPartToQuestion(q);
                          }}
                          className="px-1.5 py-0.5 rounded bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[10px] text-[#1D1D1F]"
                          title="Add Sub-Part"
                        >
                          +Part
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteQuestion(q.id);
                          }}
                          className="p-1 text-[#86868B] hover:text-rose-600 transition"
                          title="Remove Question"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Part Dots */}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {q.subParts.map((sp) => {
                        const isEditing = editingSubPartId === sp.id;
                        const pillColor =
                          sp.status === 'correct'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : sp.status === 'needs_review' || sp.status === 'in_progress'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-[#F5F5F7] text-[#86868B] border-black/[0.08]';

                        return (
                          <button
                            key={sp.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              scrollToQuestionOnPaper(q);
                              setEditingSubPartId(sp.id);
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono border transition ${pillColor} ${
                              isEditing ? 'ring-1 ring-[#1D1D1F]' : ''
                            }`}
                          >
                            {sp.partLabel || q.numberLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {Array.from({
                length: Math.max(0, targetQuestions - section.questions.length),
              }).map((_, idx) => {
                const slotNum = nextQuestionNum + idx;
                return (
                  <button
                    key={`slot-${slotNum}`}
                    type="button"
                    onClick={() => onOpenPdfScanner(String(slotNum))}
                    className="w-full rounded-xl border border-dashed border-black/[0.12] hover:border-black/25 bg-[#F5F5F7]/60 hover:bg-[#F5F5F7] px-3 py-2 flex items-center justify-between text-xs text-[#86868B] hover:text-[#1D1D1F] transition"
                  >
                    <span>Submit Q{slotNum} (PDF Crop)</span>
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                );
              })}

              {/* Always allow adding extra questions even after reaching target count */}
              <div className="pt-1 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenPdfScanner(String(nextQuestionNum))}
                  className="flex-1 rounded-xl border border-dashed border-black/20 hover:border-black/40 bg-white hover:bg-[#F5F5F7] px-3 py-2 flex items-center justify-center gap-1.5 text-xs font-medium text-[#1D1D1F] transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Q{nextQuestionNum} (PDF)</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddBlankQuestion}
                  title={`Create blank Q${nextQuestionNum} directly without PDF crop`}
                  className="rounded-xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-[#E8E8ED] px-2.5 py-2 text-[11px] font-medium text-[#1D1D1F] transition"
                >
                  + Blank
                </button>
              </div>
            </div>

            {/* Active Question Cropped PDF Reference Viewer */}
            {activeQuestion && (
              <div
                onPaste={handlePasteCropImage}
                tabIndex={0}
                className="shrink-0 border-t border-black/[0.06] bg-[#F5F5F7] p-3 space-y-2 focus:outline-none"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#1D1D1F]">
                    Q{activeQuestion.numberLabel} Reference
                    {activeQuestion.referenceImages && activeQuestion.referenceImages.length > 0
                      ? ` (${1 + activeQuestion.referenceImages.length})`
                      : ''}
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {book && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPdfScanner(activeQuestion.numberLabel, 'attach-reference')
                        }
                        title="Crop additional reference figure/graph from PDF"
                        className="px-2 py-1 rounded-lg bg-[#1D1D1F] hover:bg-[#333336] text-white text-[10px] font-medium transition"
                      >
                        + Ref Crop
                      </button>
                    )}
                    <label
                      title="Upload one or more reference images from disk"
                      className="px-2 py-1 rounded-lg bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[10px] text-[#1D1D1F] font-medium cursor-pointer transition"
                    >
                      + Image
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            handleUploadReferenceFiles(e.target.files);
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {book && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPdfScanner(activeQuestion.numberLabel, 'recrop-question')
                        }
                        className="px-2 py-1 rounded-lg bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[10px] text-[#1D1D1F] font-medium transition"
                      >
                        Re-crop
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPromptQId((cur) =>
                          cur === activeQuestion.id ? null : activeQuestion.id
                        )
                      }
                      className="px-2 py-1 rounded-lg bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[10px] text-[#86868B] hover:text-[#1D1D1F] transition"
                    >
                      {editingPromptQId === activeQuestion.id ? 'Done' : 'Edit Text'}
                    </button>
                  </div>
                </div>

                {activeQuestionImage ||
                (activeQuestion.referenceImages && activeQuestion.referenceImages.length > 0) ? (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                    {activeQuestionImage && (
                      <div className="relative group rounded-xl bg-white border border-black/[0.06] p-2 flex items-center justify-center">
                        <img
                          src={activeQuestionImage}
                          alt={`Question ${activeQuestion.numberLabel}`}
                          onClick={() => setZoomedImageUrl(activeQuestionImage)}
                          title="Click to enlarge"
                          className="max-w-full max-h-48 h-auto object-contain rounded cursor-zoom-in"
                        />
                        {activeQuestion.referenceImages &&
                          activeQuestion.referenceImages.length > 0 && (
                            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-medium pointer-events-none">
                              Main
                            </span>
                          )}
                        <button
                          type="button"
                          onClick={() => handleRemoveQuestionImage(activeQuestion.id, 'main')}
                          title="Remove main image"
                          className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {(activeQuestion.referenceImages || []).map((refUrl, idx) => (
                      <div
                        key={idx}
                        className="relative group rounded-xl bg-white border border-black/[0.06] p-2 flex items-center justify-center"
                      >
                        <img
                          src={refUrl}
                          alt={`Question ${activeQuestion.numberLabel} reference ${idx + 1}`}
                          onClick={() => setZoomedImageUrl(refUrl)}
                          title="Click to enlarge"
                          className="max-w-full max-h-44 h-auto object-contain rounded cursor-zoom-in"
                        />
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-medium pointer-events-none">
                          Ref {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleRemoveQuestionImage(activeQuestion.id, 'ref', idx)
                          }
                          title="Remove reference image"
                          className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}

                    <div className="text-[10px] text-[#86868B] text-center">
                      Click image to zoom • Ctrl+V here to paste extra ref
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-black/[0.12] bg-white p-4 text-center space-y-1.5">
                    <ImagePlus className="w-4 h-4 text-[#86868B] mx-auto" />
                    <div className="text-[11px] text-[#86868B]">
                      Paste crop image (Ctrl+V), upload file, or use Crop PDF
                    </div>
                  </div>
                )}

                {editingPromptQId === activeQuestion.id && (
                  <textarea
                    rows={3}
                    value={activeQuestion.promptText}
                    onChange={(e) =>
                      updateQuestionById(activeQuestion.id, (cur) => ({
                        ...cur,
                        promptText: e.target.value,
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs text-[#1D1D1F] font-mono focus:outline-none focus:border-black/25"
                    placeholder="Question prompt text..."
                  />
                )}
              </div>
            )}
          </aside>
        )}

        {/* Center Main Workspace: Live Interactive MIT OCW Paper (or .tex / .md source) */}
        <main className="flex-1 min-w-0 overflow-y-auto bg-[#F5F5F7] p-6 sm:p-8 flex justify-center">
          {activeTab === 'paper' ? (
            <div className="w-full max-w-[850px] h-fit pb-16">
              {/* Crisp White MIT 18.01 OCW Academic Paper Sheet */}
              <article
                className="bg-white text-[#111111] shadow-[0_10px_40px_rgba(0,0,0,0.06)] border border-black/[0.08] rounded-sm px-9 py-10 sm:px-14 sm:py-12 min-h-[1040px]"
                style={{ fontFamily: "'KaTeX_Main', 'Latin Modern Roman', Georgia, serif" }}
              >
                {/* Black & White Academic 3-Line Running Header */}
                <header className="flex items-start justify-between border-b-[1.5px] border-[#111111] pb-2 mb-7 text-[#111111] text-[13.5px] leading-[1.35]">
                  <div>
                    <div className="font-semibold">
                      {paperHeaderInfo.courseHeader}
                    </div>
                    <div>Solutions to {paperHeaderInfo.exerciseHeader}</div>
                    <div>
                      {new Date(paperHeaderInfo.updatedAt).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                      })}
                    </div>
                  </div>
                  <div className="text-right">
                    <div>{paperHeaderInfo.authorName}</div>
                    <div>{paperHeaderInfo.institutionHeader}</div>
                  </div>
                </header>

                {/* Centered Black & White Title */}
                <div className="text-center border-b border-black/20 pb-4 mb-7">
                  <h1 className="text-[22px] font-bold text-[#111111] tracking-tight">
                    {paperTitle}
                  </h1>
                </div>

                {/* Empty Paper Prompt */}
                {section.questions.length === 0 && (
                  <div
                    className="my-16 py-12 px-6 border-2 border-dashed border-slate-200 rounded-xl text-center space-y-4"
                    style={{ fontFamily: "'Inter', sans-serif" }}
                  >
                    <p className="text-sm text-slate-600">
                      Submit your first cropped PDF question to start writing solutions on the Paper.
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenPdfScanner('1')}
                      className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#333336] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Submit Question 1 (Crop PDF)</span>
                    </button>
                  </div>
                )}

                {/* Problems & Obsidian Live Preview Solution Blocks */}
                <div className="space-y-9">
                  {section.questions.map((q) => (
                    <section
                      key={q.id}
                      id={`paper-q-${q.numberLabel}`}
                      onClick={() => setSelectedQuestionId(q.id)}
                      className="pt-4 border-t border-slate-200 scroll-mt-6"
                    >
                      {/* Problem Header on the Paper */}
                      <div className="flex items-start justify-between gap-3 mb-4">
                        <div className="flex gap-2.5 items-baseline text-[15.5px] leading-[1.55] flex-1 min-w-0">
                          <span className="font-bold text-[#111111] shrink-0">
                            {q.numberLabel}.
                          </span>
                          <div className="flex-1 min-w-0 break-words">
                            <MathDisplay latex={q.promptText} mixedTextMode={true} />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddSubPartToQuestion(q);
                          }}
                          style={{ fontFamily: "'Inter', sans-serif" }}
                          className="shrink-0 px-2 py-0.5 rounded border border-slate-200 hover:border-slate-400 text-[11px] text-slate-500 hover:text-slate-800 transition"
                        >
                          + Part
                        </button>
                      </div>

                      {/* Sub-Parts */}
                      <div className="space-y-6">
                        {q.subParts.map((sp) => {
                          const isEditing = editingSubPartId === sp.id;
                          const labelText = sp.partLabel ? `(${sp.partLabel})` : '';
                          const isCheckingThis = checkingSubPartId === sp.id;
                          const isGeneratingThis = generatingSubPartId === sp.id;

                          const cleanFinalBox = unwrapFinalAnswerLatex(sp.finalAnswerLatex);

                          return (
                            <div
                              key={sp.id}
                              className={`transition rounded-lg ${
                                isEditing
                                  ? 'ring-2 ring-[#413C9E]/35 bg-[#F8F7F4] p-4 -mx-2'
                                  : 'hover:bg-[#FAF8F5] px-2 py-1.5 -mx-2 cursor-text'
                              }`}
                              onClick={(e) => {
                                if (!isEditing) {
                                  e.stopPropagation();
                                  setSelectedQuestionId(q.id);
                                  setEditingSubPartId(sp.id);
                                  setTimeout(() => scratchpadRef.current?.focus(), 20);
                                }
                              }}
                            >
                              {/* Optional Sub-Part Prompt */}
                              {(q.subParts.length > 1 || sp.questionLatex) && (
                                <div className="flex items-baseline gap-2 mb-1.5 text-[15px]">
                                  {labelText && (
                                    <span className="font-bold text-[#111111] shrink-0">
                                      {labelText}
                                    </span>
                                  )}
                                  {sp.questionLatex && (
                                    <div className="flex-1 min-w-0">
                                      <MathDisplay
                                        latex={sp.questionLatex}
                                        mixedTextMode={true}
                                      />
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Solution Heading + Status Badge */}
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <div className="text-[15px]">
                                  <span className="font-bold text-[#111111]">
                                    Solution to{' '}
                                    {sp.partLabel ? `(${sp.partLabel})` : `Problem ${q.numberLabel}`}
                                  </span>
                                </div>

                                <div
                                  className="flex items-center gap-1.5"
                                  style={{ fontFamily: "'Inter', sans-serif" }}
                                >
                                  {sp.status === 'correct' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-700 text-[10px] font-medium">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Verified
                                    </span>
                                  )}
                                  {sp.status === 'needs_review' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-300 text-amber-700 text-[10px] font-medium">
                                      <AlertTriangle className="w-3 h-3" />
                                      Needs Review
                                    </span>
                                  )}
                                  {!isEditing && (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                                      <Pencil className="w-2.5 h-2.5" />
                                      Edit
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* === MODE A: OBSIDIAN LIVE PREVIEW (ACTIVE EDITOR) === */}
                              {isEditing ? (
                                <div
                                  className="space-y-3"
                                  style={{ fontFamily: "'Inter', sans-serif" }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {/* Obsidian-style inline toolbar */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setShowLatexBar((v) => !v)}
                                        className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 border transition ${
                                          showLatexBar
                                            ? 'bg-[#413C9E] text-white border-[#413C9E]'
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                        }`}
                                      >
                                        <Sigma className="w-3 h-3" />
                                        <span>Symbols</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setShowGraphPadForId((cur) =>
                                            cur === sp.id ? null : sp.id
                                          )
                                        }
                                        className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 border transition ${
                                          showGraphPadForId === sp.id
                                            ? 'bg-[#413C9E] text-white border-[#413C9E]'
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                        }`}
                                      >
                                        <PenTool className="w-3 h-3" />
                                        <span>Sketch</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setObsidianMacrosEnabled((v) => !v)}
                                        title="Obsidian LaTeX Suite macros: /al or al (aligned), mk ($...$), // or / (fraction), sr (^{2}), cb (^{3}), sq (√), @a..@O (Greek), lim, ->, >=, Tab (next slot/tabout)"
                                        className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 border transition ${
                                          obsidianMacrosEnabled
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                            : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                                        }`}
                                      >
                                        <span className="font-mono font-semibold">//</span>
                                        <span>{obsidianMacrosEnabled ? 'Macros On' : 'Macros Off'}</span>
                                      </button>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isCheckingThis}
                                        onClick={() => handleCheckSubPart(q, sp, false)}
                                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-50"
                                      >
                                        {isCheckingThis ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <CheckCircle2 className="w-3 h-3" />
                                        )}
                                        <span>{isCheckingThis ? 'Checking...' : 'Check Answer'}</span>
                                      </button>

                                      {sp.scratchpadLatex.trim() && sp.referenceAnswerLatex.trim() && (
                                        <button
                                          type="button"
                                          disabled={isCheckingThis}
                                          onClick={() => handleCheckSubPart(q, sp, true)}
                                          title="Ask AI to review your intermediate scratchpad derivation steps"
                                          className="px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] flex items-center gap-1 disabled:opacity-50"
                                        >
                                          <Sparkles className="w-3 h-3 text-[#413C9E]" />
                                          <span>Check Steps</span>
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = showHintForId === sp.id ? null : sp.id;
                                          setShowHintForId(next);
                                          if (next && !sp.hintLatex && !isGeneratingThis) {
                                            handleGenerateReference(q, sp);
                                          }
                                        }}
                                        className="px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] flex items-center gap-1"
                                      >
                                        <Lightbulb className="w-3 h-3 text-amber-500" />
                                        <span>Hint</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = showRefForId === sp.id ? null : sp.id;
                                          setShowRefForId(next);
                                          if (
                                            next &&
                                            (!sp.referenceStepsLatex || !sp.referenceAnswerLatex) &&
                                            !isGeneratingThis
                                          ) {
                                            handleGenerateReference(q, sp);
                                          }
                                        }}
                                        className="px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-[11px] flex items-center gap-1"
                                      >
                                        <Eye className="w-3 h-3 text-[#413C9E]" />
                                        <span>Solution</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => setEditingSubPartId(null)}
                                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-medium"
                                      >
                                        Done
                                      </button>
                                    </div>
                                  </div>

                                  {showLatexBar && (
                                    <div className="rounded-xl">
                                      <LatexToolbar
                                        onInsertSnippet={(snippet) =>
                                          handleInsertSnippet(q.id, sp.id, snippet)
                                        }
                                      />
                                    </div>
                                  )}

                                  {/* Obsidian Markdown + LaTeX Source Textarea */}
                                  <textarea
                                    ref={scratchpadRef}
                                    rows={6}
                                    value={sp.scratchpadLatex}
                                    onChange={(e) =>
                                      handleMacroTextChange('scratchpad', q, sp, e.currentTarget)
                                    }
                                    onKeyDown={(e) =>
                                      handleMacroKeyDown(e, 'scratchpad', q, sp)
                                    }
                                    placeholder={
                                      'Write like Obsidian Markdown + LaTeX (macros active: al or /al, mk, //, 1/, sr, sq, @a, ->, Tab):\nLet $u = 2x$, or type al for an aligned block'
                                    }
                                    className="w-full p-3 rounded-lg bg-white border border-slate-300 focus:border-[#413C9E] focus:outline-none font-mono text-[13px] text-slate-800 leading-relaxed resize-y"
                                  />

                                  {/* Live KaTeX Preview inside Obsidian editor */}
                                  {sp.scratchpadLatex.trim() && (
                                    <div
                                      className="px-3.5 py-2.5 rounded-lg bg-white/80 border border-slate-200 max-w-full break-words"
                                      style={{
                                        fontFamily:
                                          "'KaTeX_Main', 'Latin Modern Roman', Georgia, serif",
                                      }}
                                    >
                                      <DeferredObsidianPreview content={sp.scratchpadLatex} />
                                    </div>
                                  )}

                                  {/* Final Answer Box Input + Live Expandable Answer Box Preview */}
                                  <div className="space-y-2.5 pt-1">
                                    <textarea
                                      ref={finalAnswerRef}
                                      rows={Math.max(2, Math.min(6, (sp.finalAnswerLatex.match(/\n|\\\\/g)?.length || 0) + 1))}
                                      value={sp.finalAnswerLatex}
                                      onChange={(e) =>
                                        handleMacroTextChange('final', q, sp, e.currentTarget)
                                      }
                                      onKeyDown={(e) => handleMacroKeyDown(e, 'final', q, sp)}
                                      placeholder="Final answer (Enter to check, Shift+Enter for new line; macros like //, sr, sq work here too)..."
                                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 focus:border-[#111111] focus:outline-none font-mono text-xs text-slate-900 leading-relaxed resize-y"
                                    />

                                    <div className="flex justify-center">
                                      <div
                                        className="px-5 py-2.5 rounded-[2px] border-[1.5px] border-[#111111] bg-white text-[#111111] w-fit max-w-full min-w-[120px] text-center break-words leading-relaxed"
                                        style={{
                                          fontFamily:
                                            "'KaTeX_Main', 'Latin Modern Roman', Georgia, serif",
                                        }}
                                      >
                                        {cleanFinalBox ? (
                                          <MathDisplay latex={cleanFinalBox} mixedTextMode={true} />
                                        ) : (
                                          <span className="text-xs italic text-neutral-400">
                                            Final Box
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Optional Sketchpad */}
                                  {showGraphPadForId === sp.id && (
                                    <div className="rounded-xl bg-[#F5F5F7] border border-black/[0.06] p-2">
                                      <GraphSketchpad
                                        key={sp.id}
                                        value={sp.answerGraphDataUrl}
                                        range={sp.graphRange}
                                        onChange={(dataUrl) =>
                                          updateSubPartByIds(q.id, sp.id, (cur) => ({
                                            ...cur,
                                            answerGraphDataUrl: dataUrl,
                                            status:
                                              dataUrl && cur.status === 'unstarted'
                                                ? 'in_progress'
                                                : cur.status,
                                          }))
                                        }
                                        onRangeChange={(nextRange) =>
                                          updateSubPartByIds(q.id, sp.id, (cur) => ({
                                            ...cur,
                                            graphRange: nextRange,
                                          }))
                                        }
                                      />
                                    </div>
                                  )}

                                  {/* Inline Grading Feedback */}
                                  {sp.feedbackMessage && (
                                    <div
                                      className={`rounded-lg p-3 border text-xs flex items-start gap-2 ${
                                        sp.status === 'correct'
                                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                          : 'bg-amber-50 border-amber-300 text-amber-900'
                                      }`}
                                    >
                                      {sp.status === 'correct' ? (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                      ) : (
                                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                      )}
                                      <div className="space-y-1 flex-1 min-w-0 break-words">
                                        <div className="font-medium">
                                          <MathDisplay
                                            latex={sp.feedbackMessage}
                                            mixedTextMode={true}
                                          />
                                        </div>
                                        {sp.mistakeDiagnosis && (
                                          <div className="text-[11px] opacity-90">
                                            <MathDisplay
                                              latex={sp.mistakeDiagnosis}
                                              mixedTextMode={true}
                                            />
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  {/* Inline Hint */}
                                  {showHintForId === sp.id && (
                                    <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 text-xs text-slate-800 flex items-start gap-2">
                                      <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                                      <div className="flex-1 min-w-0 break-words">
                                        {isGeneratingThis && !sp.hintLatex ? (
                                          <span className="inline-flex items-center gap-1.5 text-slate-500">
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            <span>Generating hint...</span>
                                          </span>
                                        ) : (
                                          <MathDisplay
                                            latex={
                                              sp.hintLatex ||
                                              'Write your derivation step-by-step directly on the paper.'
                                            }
                                            mixedTextMode={true}
                                          />
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  {/* Inline Reference Solution */}
                                  {showRefForId === sp.id && (
                                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs text-slate-800">
                                      <div className="flex items-center justify-between">
                                        <span className="font-semibold text-[#413C9E] uppercase tracking-wider text-[10px]">
                                          Reference Solution
                                        </span>
                                        <button
                                          type="button"
                                          disabled={isGeneratingThis}
                                          onClick={() => handleGenerateReference(q, sp)}
                                          className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-[10px] flex items-center gap-1"
                                        >
                                          {isGeneratingThis ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <Sparkles className="w-3 h-3 text-[#413C9E]" />
                                          )}
                                          <span>Refresh</span>
                                        </button>
                                      </div>
                                      {sp.referenceStepsLatex && (
                                        <div className="p-2.5 rounded bg-white border border-slate-200 max-w-full break-words">
                                          <MathDisplay latex={sp.referenceStepsLatex} block={true} />
                                        </div>
                                      )}
                                      {sp.referenceAnswerLatex && (
                                        <div className="flex items-center gap-2">
                                          <span className="text-slate-500">Answer:</span>
                                          <MathDisplay latex={sp.referenceAnswerLatex} />
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                /* === MODE B: RENDERED MIT OCW PAPER BLOCK === */
                                <div className="space-y-3">
                                  {sp.scratchpadLatex.trim() ? (
                                    <ObsidianPaperMath content={sp.scratchpadLatex} />
                                  ) : (
                                    <div className="text-[13.5px] italic text-slate-400 py-1">
                                      Click here to write your solution (Obsidian Markdown + LaTeX)...
                                    </div>
                                  )}

                                  {sp.answerGraphDataUrl && (
                                    <div className="my-2">
                                      <img
                                        src={sp.answerGraphDataUrl}
                                        alt={`Sketch for (${sp.partLabel || q.numberLabel})`}
                                        className="max-h-48 border border-slate-200 rounded bg-white"
                                      />
                                    </div>
                                  )}

                                  {cleanFinalBox ? (
                                    <div className="flex justify-center pt-1.5">
                                      <div className="px-5 py-2.5 rounded-[2px] border-[1.5px] border-[#111111] bg-white text-[#111111] inline-block w-fit max-w-full text-center text-[15px] leading-relaxed break-words">
                                        <MathDisplay latex={cleanFinalBox} mixedTextMode={true} />
                                      </div>
                                    </div>
                                  ) : null}

                                  {sp.feedbackMessage && (
                                    <div
                                      style={{ fontFamily: "'Inter', sans-serif" }}
                                      className={`text-[11px] px-2.5 py-1 rounded border inline-flex items-center gap-1.5 ${
                                        sp.status === 'correct'
                                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                          : 'bg-amber-50 border-amber-200 text-amber-800'
                                      }`}
                                    >
                                      {sp.status === 'correct' ? (
                                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                                      ) : (
                                        <AlertTriangle className="w-3 h-3 shrink-0" />
                                      )}
                                      <MathDisplay latex={sp.feedbackMessage} mixedTextMode={true} />
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </article>
            </div>
          ) : activeTab === 'latex' && compiled ? (
            <div className="w-full max-w-4xl h-fit space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#86868B]">Compiled MIT LaTeX Source (.tex)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopySource(compiled.latexSource, 'LaTeX source')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadSource(compiled.latexSource, 'tex')}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .tex</span>
                  </button>
                </div>
              </div>
              <pre className="p-5 rounded-xl bg-white border border-black/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.02)] text-xs font-mono text-[#1D1D1F] overflow-x-auto leading-relaxed">
                {compiled.latexSource}
              </pre>
            </div>
          ) : compiled ? (
            <div className="w-full max-w-4xl h-fit space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#86868B]">Compiled Obsidian Markdown (.md)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopySource(compiled.markdownSource, 'Markdown source')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#E8E8ED] hover:bg-[#DDDDE4] text-[#1D1D1F] text-xs font-medium"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadSource(compiled.markdownSource, 'md')}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#333336] text-white text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .md</span>
                  </button>
                </div>
              </div>
              <pre className="p-5 rounded-xl bg-white border border-black/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.02)] text-xs font-mono text-[#1D1D1F] overflow-x-auto leading-relaxed whitespace-pre-wrap">
                {compiled.markdownSource}
              </pre>
            </div>
          ) : null}
        </main>
      </div>

      {zoomedImageUrl && (
        <div
          onClick={() => setZoomedImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-6 cursor-zoom-out"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl max-h-[88vh] bg-white rounded-2xl p-3 shadow-2xl border border-black/[0.1]"
          >
            <button
              type="button"
              onClick={() => setZoomedImageUrl(null)}
              className="absolute -top-3 -right-3 w-7 h-7 rounded-full bg-[#1D1D1F] text-white flex items-center justify-center shadow-lg hover:bg-[#333336]"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={zoomedImageUrl}
              alt="Enlarged question reference"
              className="max-w-full max-h-[82vh] object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
};
