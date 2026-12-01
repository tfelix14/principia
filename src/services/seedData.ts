import {
  CourseTopic,
  ExerciseSection,
  ShowcasePaper,
  SubjectTab,
  TextbookItem,
  WorkbenchSettings,
  WorkbenchState,
} from '../types/workbench';

export const DEFAULT_SETTINGS: WorkbenchSettings = {
  outputRootDir: '/home/felix/Math',
  bookSourceDirs: ['/home/felix/Book/Math', '/home/felix/Book/Programming', '/home/felix/Book/Physics'],
  agyModel: 'gemini-4-hydrogen-medium',
  authorName: 'Felix',
  institutionHeader: 'Universitas Terbuka — Mathematics & Binus CS Study Portfolio',
  autoCompilePaperOnFinish: true,
};

export const SEED_SUBJECTS: SubjectTab[] = [
  {
    id: 'subj-math',
    name: 'Mathematics',
    code: 'MATH',
    description: 'Calculus, Linear Algebra, Differential Equations & Analysis',
    folderName: 'Mathematics',
  },
  {
    id: 'subj-stats',
    name: 'Statistics & Probability',
    code: 'STAT',
    description: 'Probability theory, statistical inference, and time series',
    folderName: 'Statistics',
  },
  {
    id: 'subj-cs',
    name: 'Computer Science',
    code: 'CS',
    description: 'Programming, algorithms, and discrete structures',
    folderName: 'Computer Science',
  },
];

export const SEED_COURSES: CourseTopic[] = [
  {
    id: 'course-calculus',
    subjectId: 'subj-math',
    name: 'Calculus',
    courseCode: '18.01',
    description: 'Limits, Derivatives, Integrals, and Series',
    folderName: 'Calculus',
  },
  {
    id: 'course-linalg',
    subjectId: 'subj-math',
    name: 'Linear Algebra',
    courseCode: '18.06',
    description: 'Vectors, Matrices, Eigenvalues, and Linear Transformations',
    folderName: 'Linear Algebra',
  },
  {
    id: 'course-diffeq',
    subjectId: 'subj-math',
    name: 'Differential Equations',
    courseCode: '18.03',
    description: 'Ordinary & Partial Differential Equations',
    folderName: 'Differential Equations',
  },
  {
    id: 'course-analysis',
    subjectId: 'subj-math',
    name: 'Numerical & Optimization',
    courseCode: '18.330',
    description: 'Numerical Analysis and Convex Optimization',
    folderName: 'Numerical & Optimization',
  },
  {
    id: 'course-probstat',
    subjectId: 'subj-stats',
    name: 'Probability & Inference',
    courseCode: '18.600',
    description: 'Probability Distributions and Statistical Inference',
    folderName: 'Probability & Statistics',
  },
  {
    id: 'course-timeseries',
    subjectId: 'subj-stats',
    name: 'Time Series Analysis',
    courseCode: 'STAT',
    description: 'Stochastic Processes and Forecasting',
    folderName: 'Time Series',
  },
  {
    id: 'course-cs-prog',
    subjectId: 'subj-cs',
    name: 'Programming Foundations',
    courseCode: 'CS',
    description: 'Programming, Data Structures, and Algorithms',
    folderName: 'Programming',
  },
];

export const SEED_BOOKS: TextbookItem[] = [];
export const SEED_SECTIONS: ExerciseSection[] = [];
export const SEED_PAPERS: ShowcasePaper[] = [];

export function createInitialWorkbenchState(): WorkbenchState {
  return {
    subjects: SEED_SUBJECTS,
    courses: SEED_COURSES,
    books: [],
    sections: [],
    papers: [],
    settings: DEFAULT_SETTINGS,
  };
}
