export type QuestionStatus = 'unstarted' | 'in_progress' | 'correct' | 'needs_review';

export interface SubjectTab {
  id: string;
  name: string; // e.g., "Mathematics", "Statistics & Probability", "Computer Science"
  code?: string; // e.g., "MATH", "STAT", "CS"
  description?: string;
  folderName: string; // Folder segment under outputRootDir
}

export interface CourseTopic {
  id: string;
  subjectId: string; // Parent SubjectTab id (e.g. "subj-math")
  name: string; // e.g., "Calculus", "Linear Algebra", "Differential Equations"
  courseCode?: string; // e.g., "MATA4110 / 18.01"
  description?: string;
  folderName: string; // Subfolder segment under <outputRootDir>/<subject.folderName>/<course.folderName>
}

export interface PdfOutlineSection {
  id: string;
  title: string;
  pageNumber: number;
  endPageNumber?: number;
  isDiagnostic?: boolean;
  subSections?: PdfOutlineSection[];
}

export interface GraphIntervalRange {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface ExerciseSubPart {
  id: string;
  partLabel: string; // e.g. "a", "b", "c", or "" for standalone
  questionLatex: string; // e.g. "(-3)^4" or "\\sqrt{200} - \\sqrt{32}"
  scratchpadLatex: string; // Box 1: User's derivation / method steps (LaTeX + plain text)
  finalAnswerLatex: string; // Box 2: User's final answer (LaTeX or True/False)
  answerGraphDataUrl?: string; // Optional coordinate graph sketch / pasted paper sketch
  graphRange?: GraphIntervalRange; // Optional custom [xMin, xMax] x [yMin, yMax] grid bounds
  referenceStepsLatex: string; // Memorized step-by-step derivation
  referenceAnswerLatex: string; // Memorized canonical answer
  hintLatex?: string;
  status: QuestionStatus;
  feedbackMessage?: string;
  mistakeDiagnosis?: string;
  lastUpdatedAt?: number;
}

export interface ExerciseQuestion {
  id: string;
  numberLabel: string; // e.g. "1", "2", "3"
  promptText: string; // e.g. "Evaluate each expression without using a calculator."
  snipImageDataUrl?: string; // Cropped image from textbook or pasted screenshot
  sourceImagePath?: string; // Optional path on disk (e.g. /home/felix/Math/Calculus/Pasted image...)
  sourcePageNumber?: number;
  referenceImages?: string[]; // Additional cropped/uploaded reference images (graphs, figures, tables)
  subParts: ExerciseSubPart[];
}

export interface ExerciseSection {
  id: string;
  bookId: string;
  chapterId?: string;
  subjectId: string;
  courseId: string;
  chapterTitle: string; // e.g. "Diagnostic Tests" or "Chapter 1: Functions and Models"
  sectionCode: string; // e.g. "Diagnostic Test A" or "Exercise 1.1"
  title: string; // e.g. "Diagnostic Test: Algebra" or "1.1 Four Ways to Represent a Function"
  startPage: number;
  endPage: number;
  exerciseStartPage?: number;
  exerciseEndPage?: number;
  targetExerciseCount?: number; // User-defined number of exercises in this section
  isInitialized: boolean;
  initializedAt?: number;
  questions: ExerciseQuestion[];
  paperId?: string; // Linked ShowcasePaper id once generated
}

export interface TextbookItem {
  id: string;
  title: string;
  author: string;
  subjectId: string; // e.g. "subj-math"
  courseId: string; // e.g. "course-calculus"
  filePath: string;
  fileSize?: number;
  totalPages: number;
  totalChapters?: number; // Total number of chapters in the textbook (for chapter progress bar)
  isFinished?: boolean; // Whether the textbook has been completed
  coverDataUrl?: string;
  hasDiagnosticTests?: boolean;
  diagnosticNote?: string;
  outline: PdfOutlineSection[];
  addedAt: number;
  lastPracticedAt?: number;
  lastCropPage?: number;
}

export interface ShowcasePaper {
  id: string;
  title: string; // e.g. "Calculus - Diagnostic Test A - Algebra"
  courseHeader: string; // e.g. "CALCULUS: EARLY TRANSCENDENTALS"
  exerciseHeader: string; // e.g. "Diagnostic Test A — Algebra"
  subjectId: string; // e.g. "subj-math"
  courseId: string; // e.g. "course-calculus"
  bookId?: string;
  sectionId: string;
  authorName: string;
  institutionHeader: string;
  createdAt: number;
  updatedAt: number;
  solvedSubParts: number;
  totalSubParts: number;
  correctSubParts: number;
  savedDirectory?: string;
  texPath?: string;
  mdPath?: string;
  htmlPath?: string;
  pdfPath?: string;
}

export type AgyModelOption =
  | 'gemini-3.8-flash-low'
  | 'gemini-3.8-flash-medium'
  | 'gemini-3.8-flash-high'
  | 'gemini-4-hydrogen-low'
  | 'gemini-4-hydrogen-medium'
  | 'gemini-4-hydrogen-high'
  | 'gemini-4-argon-medium';

export interface AgyQuotaBucket {
  id: string;
  name: string;
  description?: string;
  window: '5h' | 'weekly' | string;
  remaining_fraction: number;
  reset_time: string;
}

export interface AgyQuotaGroup {
  name: string;
  description?: string;
  buckets: AgyQuotaBucket[];
}

export interface AgyUsageData {
  ok: boolean;
  fetchedAt?: number;
  description?: string;
  groups: AgyQuotaGroup[];
  error?: string;
}

export interface WorkbenchSettings {
  outputRootDir: string;
  bookSourceDirs: string[];
  agyModel: AgyModelOption;
  authorName: string;
  institutionHeader: string;
  autoCompilePaperOnFinish: boolean;
}

export interface WorkbenchState {
  subjects: SubjectTab[];
  courses: CourseTopic[];
  books: TextbookItem[];
  sections: ExerciseSection[];
  papers: ShowcasePaper[];
  settings: WorkbenchSettings;
}

declare global {
  interface Window {
    principiaAPI?: {
      isElectron: boolean;
      minimize: () => void;
      toggleMaximize: () => void;
      close: () => void;
      isMaximized?: () => Promise<boolean>;
      onMaximizedChange?: (cb: (isMax: boolean) => void) => () => void;
      readFile: (filePath: string) => Promise<ArrayBuffer | null>;
      readImageDataUrl: (filePath: string) => Promise<string | null>;
      scanBooks: (dirs?: string[]) => Promise<
        Array<{
          filePath: string;
          fileName: string;
          title: string;
          folderCategory: string;
          fileSize: number;
          modifiedAt: number;
        }>
      >;
      loadState: (customRoot?: string) => Promise<WorkbenchState | null>;
      saveState: (state: WorkbenchState) => Promise<{ ok: boolean; path?: string }>;
      runAgy: (payload: {
        prompt: string;
        model?: string;
        imageDataUrls?: string[];
      }) => Promise<{ ok: boolean; raw?: string; data?: any; error?: string }>;
      getAgyUsage?: () => Promise<AgyUsageData>;
      savePaper: (payload: {
        outputRootDir: string;
        subjectName: string;
        courseName: string;
        paperTitle: string;
        latexSource: string;
        markdownSource: string;
        htmlSource: string;
      }) => Promise<{
        ok: boolean;
        canceled?: boolean;
        directory: string;
        texPath?: string;
        mdPath?: string;
        htmlPath?: string;
        pdfPath?: string;
        error?: string;
      }>;
      pickFolder: (defaultPath?: string) => Promise<string | null>;
      pickPdfFile?: (defaultPath?: string) => Promise<string | null>;
      openInOS: (targetPath: string) => Promise<boolean>;
    };
  }
}
