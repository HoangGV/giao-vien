import Dexie, { type Table } from 'dexie';

export interface StudentRecord {
  sbd: string;
  name: string;
}

export interface ClassRecord {
  id: string;
  name: string;
  schoolYear: string;
  students: StudentRecord[];
  updatedAt: number;
}

export interface JsonDocRecord {
  id: string;
  examId?: string;
  data: Record<string, unknown>;
  updatedAt: number;
}

export interface BlobRecord {
  id: string;
  blob: Blob;
  updatedAt: number;
}

export interface ScanDocRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  pageIds: string[];
  pdfSize?: 'a4' | 'letter' | 'fit';
  pdfQuality?: number;
}

export interface ScanPageRecord {
  id: string;
  docId: string;
  createdAt: number;
  updatedAt: number;
  width: number;
  height: number;
  origW: number;
  origH: number;
  corners: Array<[number, number]>;
  cornersConf: number;
  kind: string;
  filter: string;
  brightness: number;
  contrast: number;
  rotation: number;
  marks: unknown[];
  ocrText?: string;
  ocrWords?: unknown[];
  origDropped?: boolean;
  source?: string;
  blurry?: boolean;
}

export interface ScanSignatureRecord {
  id: string;
  name: string;
  createdAt: number;
  dataUrl: string;
  aspect: number;
}

export interface SettingKVRecord {
  id: string;
  value: unknown;
}

class GvStarDatabase extends Dexie {
  classes!: Table<ClassRecord, string>;
  exams!: Table<JsonDocRecord, string>;
  papers!: Table<JsonDocRecord, string>;
  gradePhotos!: Table<BlobRecord, string>;
  scanDocs!: Table<ScanDocRecord, string>;
  scanPages!: Table<ScanPageRecord, string>;
  scanBlobs!: Table<BlobRecord, string>;
  scanSignatures!: Table<ScanSignatureRecord, string>;
  settings!: Table<SettingKVRecord, string>;

  constructor() {
    super('gv-star-db');
    this.version(1).stores({
      classes: 'id, updatedAt',
      exams: 'id, updatedAt',
      papers: 'id, examId, updatedAt',
      gradePhotos: 'id',
      scanDocs: 'id, updatedAt',
      scanPages: 'id, docId',
      scanBlobs: 'id',
      scanSignatures: 'id, createdAt',
      settings: 'id',
    });
  }
}

export const db = new GvStarDatabase();

export function createId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ============================================================
// Shared Classes Helpers
// ============================================================

export async function listClasses(): Promise<ClassRecord[]> {
  const rows = await db.classes.orderBy('updatedAt').reverse().toArray();
  return rows;
}

export async function saveClass(cls: ClassRecord): Promise<ClassRecord> {
  const next: ClassRecord = { ...cls, updatedAt: Date.now() };
  await db.classes.put(next);
  return next;
}

export async function deleteClass(id: string): Promise<void> {
  await db.classes.delete(id);
}

// ============================================================
// Settings Helpers (Never stores AI API keys)
// ============================================================

export async function getSetting<T>(id: string, fallback: T): Promise<T> {
  try {
    const rec = await db.settings.get(id);
    if (!rec || rec.value === undefined) return fallback;
    if (typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback)) {
      return { ...fallback, ...(rec.value as Record<string, unknown>) } as T;
    }
    return rec.value as T;
  } catch {
    return fallback;
  }
}

export async function putSetting<T>(id: string, value: T): Promise<void> {
  await db.settings.put({ id, value });
}

// ============================================================
// Backup & Restore (JSON — explicitly excludes API keys!)
// ============================================================

export interface GvStarBackupPayload {
  app: 'GV Star';
  version: 1;
  exportedAt: string;
  classes: ClassRecord[];
  exams: JsonDocRecord[];
  papers: JsonDocRecord[];
  scanDocs: ScanDocRecord[];
  scanPages: ScanPageRecord[];
  scanSignatures: ScanSignatureRecord[];
  settings: SettingKVRecord[];
}

export async function exportBackupJson(): Promise<GvStarBackupPayload> {
  const [classes, exams, papers, scanDocs, scanPages, scanSignatures, settings] =
    await Promise.all([
      db.classes.toArray(),
      db.exams.toArray(),
      db.papers.toArray(),
      db.scanDocs.toArray(),
      db.scanPages.toArray(),
      db.scanSignatures.toArray(),
      db.settings.toArray(),
    ]);

  // Safety filter: never export any key-like setting
  const safeSettings = settings.filter(
    (s) => !/api|key|token|secret/i.test(s.id)
  );

  return {
    app: 'GV Star',
    version: 1,
    exportedAt: new Date().toISOString(),
    classes,
    exams,
    papers,
    scanDocs,
    scanPages,
    scanSignatures,
    settings: safeSettings,
  };
}

export async function importBackupJson(rawText: string): Promise<{
  classes: number;
  exams: number;
  papers: number;
  scanDocs: number;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Tệp JSON không hợp lệ hoặc bị hỏng.');
  }

  const data = parsed as Partial<GvStarBackupPayload>;
  if (data.app !== 'GV Star' || data.version !== 1) {
    throw new Error('Tệp sao lưu không đúng định dạng của GV Star.');
  }

  const classes = Array.isArray(data.classes) ? data.classes : [];
  const exams = Array.isArray(data.exams) ? data.exams : [];
  const papers = Array.isArray(data.papers) ? data.papers : [];
  const scanDocs = Array.isArray(data.scanDocs) ? data.scanDocs : [];
  const scanPages = Array.isArray(data.scanPages) ? data.scanPages : [];
  const scanSignatures = Array.isArray(data.scanSignatures) ? data.scanSignatures : [];
  const settings = (Array.isArray(data.settings) ? data.settings : []).filter(
    (s) => s && typeof s.id === 'string' && !/api|key|token|secret/i.test(s.id)
  );

  await db.transaction(
    'rw',
    [db.classes, db.exams, db.papers, db.scanDocs, db.scanPages, db.scanSignatures, db.settings],
    async () => {
      if (classes.length) await db.classes.bulkPut(classes);
      if (exams.length) await db.exams.bulkPut(exams);
      if (papers.length) await db.papers.bulkPut(papers);
      if (scanDocs.length) await db.scanDocs.bulkPut(scanDocs);
      if (scanPages.length) await db.scanPages.bulkPut(scanPages);
      if (scanSignatures.length) await db.scanSignatures.bulkPut(scanSignatures);
      if (settings.length) await db.settings.bulkPut(settings);
    }
  );

  return {
    classes: classes.length,
    exams: exams.length,
    papers: papers.length,
    scanDocs: scanDocs.length,
  };
}

export async function wipeAllData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.classes,
      db.exams,
      db.papers,
      db.gradePhotos,
      db.scanDocs,
      db.scanPages,
      db.scanBlobs,
      db.scanSignatures,
      db.settings,
    ],
    async () => {
      await Promise.all([
        db.classes.clear(),
        db.exams.clear(),
        db.papers.clear(),
        db.gradePhotos.clear(),
        db.scanDocs.clear(),
        db.scanPages.clear(),
        db.scanBlobs.clear(),
        db.scanSignatures.clear(),
        db.settings.clear(),
      ]);
    }
  );
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('gv-star:') && k !== 'gv-star:theme') {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export async function getStorageSummary(): Promise<{
  classes: number;
  exams: number;
  papers: number;
  scanDocs: number;
  scanPages: number;
  usageBytes: number | null;
}> {
  const [classes, exams, papers, scanDocs, scanPages] = await Promise.all([
    db.classes.count(),
    db.exams.count(),
    db.papers.count(),
    db.scanDocs.count(),
    db.scanPages.count(),
  ]);
  let usageBytes: number | null = null;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') usageBytes = est.usage;
    }
  } catch {
    // ignore
  }
  return { classes, exams, papers, scanDocs, scanPages, usageBytes };
}
