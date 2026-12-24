export interface StudentView {
  id: string;
  stt: number;
  sbd: string;
  name: string;
  birth?: string;
}

export interface ClassView {
  id: string;
  name: string;
  schoolYear?: string;
  students: StudentView[];
  demo?: boolean;
  trial?: boolean;
}

export interface RubricPoint {
  id: string;
  mota: string;
  diem: number;
}

export interface RubricQuestion {
  so: string;
  kt?: string;
  y: RubricPoint[];
}

export interface ExamCodeKey {
  code: string;
  tn: string;
  ds: string[];
  kt?: {
    tn?: Record<number, string>;
    ds?: Record<number, string[]>;
  };
}

export interface ExamRecord {
  id: string;
  name: string;
  subject: string;
  date: string;
  nTN: number;
  nDS: number;
  pTN: number;
  pDS: number;
  codes: ExamCodeKey[];
  rubrics: Record<string, RubricQuestion[]>;
  oneSide?: boolean;
  multi?: boolean;
  demo?: boolean;
  chk?: Record<string, number>;
}

export interface BubbleChoice {
  v: number;
  f: string;
  l?: number[];
}

export interface DigitsChoice {
  s: string;
  f: string;
}

export interface PaperExtraPage {
  k: 'l' | 'b' | 'x1' | 'x2';
  n: number;
  to?: number;
  f?: string;
  sbd?: string;
}

export interface EssayPointGrade {
  id: string;
  max: number;
  d: number;
  d2?: number | null;
  cc: string;
  ly: string;
}

export interface EssayErrorMark {
  n?: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  ly: string;
  anh?: number;
  dong?: number;
  box_2d?: number[];
}

export interface EssayQuestionGrade {
  so: string;
  lam: boolean;
  chep: string;
  khac: string;
  y: EssayPointGrade[];
  co: string[];
  vt?: { n: number; y: number } | { anh?: number; y?: number; dong?: number };
  loi: EssayErrorMark[];
}

export interface EssayResult {
  st: 'none' | 'wait' | 'hold' | 'pending' | 'running' | 'done' | 'error';
  cau?: EssayQuestionGrade[];
  co?: string[];
  nx?: string;
  lk?: string;
  err?: string;
  one?: boolean;
  sbdSau?: string;
}

export interface PaperRecord {
  id: string;
  examId: string;
  classId: string;
  student?: string;
  code?: string;
  loose?: boolean;
  gv?: number | null;
  at: number;
  sbd: DigitsChoice;
  made: DigitsChoice;
  tn: BubbleChoice[];
  ds: BubbleChoice[][];
  ov?: Record<string, number>;
  ok?: Record<string, boolean>;
  pages?: number;
  pg?: PaperExtraPage[];
  tl?: EssayResult;
  sharp?: number;
  small?: boolean;
  soft?: boolean;
  rev?: number;
}

export interface GradingIssue {
  k: string;
  part: 'id' | 'tn' | 'ds' | 'tl';
  label: string;
  hard: boolean;
}

export interface GradedTNItem {
  v: number;
  key: string;
  good: boolean;
  f: string;
  fixed: boolean;
}

export interface GradeResult {
  key: ExamCodeKey | null;
  student: StudentView | null;
  code: string;
  tn: GradedTNItem[];
  ds: GradedTNItem[][];
  tnOK: number;
  dsOK: number;
  tnP: number | null;
  dsP: number | null;
  tlP: number | null;
  tlMax?: number;
  hasTL?: boolean;
  cau?: Array<{ so: string; p: number; max: number }>;
  total: number | null;
  partial: number | null;
  noKey?: boolean;
  issues: GradingIssue[];
  status: 'kt' | 'cho' | 'xong';
}

export interface GradingConfig {
  school: string;
  teacher: string;
  full: number;
  faint: number;
  step: number;
  concurrency: number;
  doublePass: boolean;
}

export const DEFAULT_GRADING_CONFIG: GradingConfig = {
  school: '',
  teacher: '',
  full: 0.3,
  faint: 0.1,
  step: 0.25,
  concurrency: 2,
  doublePass: false,
};

export interface OmrScanResult {
  ok: boolean;
  why?: string;
  side?: 'front' | 'back' | 'x1' | 'x2';
  marks?: number;
  small?: boolean;
  sharp?: number;
  sbd?: DigitsChoice;
  made?: DigitsChoice;
  tn?: BubbleChoice[];
  ds?: BubbleChoice[][];
  to?: number;
  toF?: string;
  warped?: { width: number; height: number; data: Uint8ClampedArray };
}
