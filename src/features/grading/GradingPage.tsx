import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { Link } from 'react-router';
import {
  Users,
  FileCheck2,
  Camera,
  Upload,
  Table2,
  Plus,
  Pencil,
  Trash2,
  Sparkles,
  FileSpreadsheet,
  FileText,
  SlidersHorizontal,
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  BookOpen,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { DriveDestinationPicker } from '../../components/ui/DriveDestinationPicker';
import { useToast } from '../../hooks/useToast';
import { GoogleDriveLogo, useGoogleAuth } from '../../hooks/useGoogleAuth';
import {
  downloadDriveFileAsFile,
  pickDriveFiles,
  resolveUploadFolder,
  uploadBlobToDrive,
} from '../../lib/google/driveApi';
import { hasAiKey, type AiError } from '../../lib/ai';
import { ClassManager } from '../classes/ClassManager';
import * as C from './core/core';
import {
  DEFAULT_GRADING_CONFIG,
  type ClassView,
  type ExamRecord,
  type GradingConfig,
  type PaperRecord,
} from './core/types';
import {
  createDemoSession,
  deleteExam,
  deletePaper,
  getGradePhoto,
  gradeEssayForPaper,
  groupBatchItems,
  ingestScannedBatch,
  listExams,
  listPapersByExam,
  loadClassViews,
  loadGradingConfig,
  saveExam,
  saveGradingConfig,
  savePaper,
  scanPhotoFile,
  type BatchScanItem,
} from './services/gradingStore';
import {
  exportClassPDF,
  exportClassXLSX,
  exportDetailPDF,
  saveBlob,
} from './services/export';
import { ExamEditorModal } from './components/ExamEditorModal';
import { PaperDetailModal } from './components/PaperDetailModal';
import { LooseTrialModal } from './components/LooseTrialModal';

type StepId = 1 | 2 | 3 | 4;

const STEPS: Array<{ id: StepId; label: string; short: string }> = [
  { id: 1, label: '1. Chọn lớp', short: 'Lớp' },
  { id: 2, label: '2. Đề & Đáp án', short: 'Đáp án' },
  { id: 3, label: '3. Quét phiếu', short: 'Quét' },
  { id: 4, label: '4. Kết quả & Xuất', short: 'Kết quả' },
];

export default function GradingPage() {
  const { showToast } = useToast();
  const {
    accessToken,
    lastDriveFolder,
    setLastDriveFolder,
    openConnectModal,
    handleDriveError,
  } = useGoogleAuth();
  const [step, setStep] = useState<StepId>(1);
  const [loading, setLoading] = useState(true);

  const [classes, setClasses] = useState<ClassView[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>(''); // '' = Chấm nhanh (không theo lớp)

  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [papers, setPapers] = useState<PaperRecord[]>([]);
  const [cfg, setCfg] = useState<GradingConfig>(DEFAULT_GRADING_CONFIG);

  // Modals
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamRecord | null>(null);
  const [deleteExamTarget, setDeleteExamTarget] = useState<ExamRecord | null>(null);
  const [detailPaperId, setDetailPaperId] = useState<string | null>(null);
  const [looseModalOpen, setLooseModalOpen] = useState(false);
  const [cfgModalOpen, setCfgModalOpen] = useState(false);

  // Scan state
  const [scanningText, setScanningText] = useState('');
  const [scanErrors, setScanErrors] = useState<string[]>([]);
  const [batchItems, setBatchItems] = useState<BatchScanItem[]>([]);
  const [batchReviewOpen, setBatchReviewOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'kt' | 'cho'>('all');

  // Export state
  const [exportMsg, setExportMsg] = useState('');
  const [driveSaveOpen, setDriveSaveOpen] = useState(false);
  const [driveSaveKind, setDriveSaveKind] = useState<'pdf' | 'xlsx' | 'detail'>('xlsx');
  const [driveSaveToken, setDriveSaveToken] = useState<string | null>(null);
  const [driveSubFolderName, setDriveSubFolderName] = useState('');

  // AI Essay Queue state
  const [aiQueueRunning, setAiQueueRunning] = useState(false);
  const [aiCooldownSec, setAiCooldownSec] = useState(0);
  const aiPausedRef = useRef(false);
  const aiActiveCountRef = useRef(0);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const multiFileInputRef = useRef<HTMLInputElement>(null);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  const filteredPapers = useMemo(() => {
    return papers.filter((p) =>
      selectedClassId ? p.classId === selectedClassId : !p.classId || p.classId === ''
    );
  }, [papers, selectedClassId]);

  const gradedList = useMemo(() => {
    if (!selectedExam) return [];
    const dupMap = C.markDup(filteredPapers, selectedClass);
    return filteredPapers.map((p) => {
      const effExam = p.loose ? C.looseExam(selectedExam) : selectedExam;
      const g = C.grade(p, effExam, selectedClass);
      const dup = Boolean(g.student && dupMap[g.student.id] > 1);
      return { paper: p, g, dup };
    });
  }, [filteredPapers, selectedExam, selectedClass]);

  const visibleGradedList = useMemo(() => {
    if (filterTab === 'kt') return gradedList.filter((x) => x.g.status === 'kt' || x.dup);
    if (filterTab === 'cho') return gradedList.filter((x) => x.g.status === 'cho');
    return gradedList;
  }, [gradedList, filterTab]);

  const detailPaper = useMemo(
    () => papers.find((p) => p.id === detailPaperId) || null,
    [papers, detailPaperId]
  );

  const refreshClasses = useCallback(async () => {
    const clsList = await loadClassViews();
    setClasses(clsList);
    return clsList;
  }, []);

  const refreshPapers = useCallback(async (examId: string) => {
    if (!examId) {
      setPapers([]);
      return [];
    }
    const list = await listPapersByExam(examId);
    setPapers(list);
    return list;
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [clsList, examList, savedCfg] = await Promise.all([
          loadClassViews(),
          listExams(),
          loadGradingConfig(),
        ]);
        if (!alive) return;
        setClasses(clsList);
        setExams(examList);
        setCfg(savedCfg);
        if (clsList.length > 0) setSelectedClassId(clsList[0].id);
        if (examList.length > 0) {
          setSelectedExamId(examList[0].id);
          const pList = await listPapersByExam(examList[0].id);
          if (alive) setPapers(pList);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!loading && selectedExamId) {
      refreshPapers(selectedExamId);
    }
  }, [selectedExamId, loading, refreshPapers]);

  // Cooldown timer tick
  useEffect(() => {
    if (aiCooldownSec <= 0) return;
    const t = setInterval(() => {
      setAiCooldownSec((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [aiCooldownSec]);

  async function handleSaveExam(exam: ExamRecord) {
    await saveExam(exam);
    const list = await listExams();
    setExams(list);
    setSelectedExamId(exam.id);
    showToast(`Đã lưu bài kiểm tra "${exam.name}".`, 'success');
  }

  async function handleConfirmDeleteExam() {
    if (!deleteExamTarget) return;
    await deleteExam(deleteExamTarget.id);
    const list = await listExams();
    setExams(list);
    if (selectedExamId === deleteExamTarget.id) {
      setSelectedExamId(list[0]?.id || '');
      setPapers([]);
    }
    setDeleteExamTarget(null);
    showToast('Đã xóa bài kiểm tra và các bài làm liên quan.', 'info');
  }

  async function handleRunDemo() {
    setScanningText('Đang tạo lớp mẫu, đề mẫu và chạy OMR nhận diện 3 phiếu...');
    try {
      const res = await createDemoSession(cfg);
      await refreshClasses();
      const examList = await listExams();
      setExams(examList);
      setSelectedClassId(res.cls.id);
      setSelectedExamId(res.exam.id);
      setPapers(res.papers);
      setStep(3);
      showToast('Đã tạo dữ liệu mẫu và quét OMR thành công 3 bài.', 'success');
    } catch (err) {
      showToast((err as Error)?.message || 'Không tạo được bài mẫu.', 'error');
    } finally {
      setScanningText('');
    }
  }

  async function handleUpdatePaper(next: PaperRecord) {
    await savePaper(next);
    setPapers((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  }

  async function handleDeletePaper(paper: PaperRecord) {
    await deletePaper(paper);
    setPapers((prev) => prev.filter((p) => p.id !== paper.id));
    showToast('Đã xóa bài làm.', 'info');
  }

  // ---- Batch scanning & instant capture ----
  async function handleQuickCapture(files: FileList | File[] | null) {
    if (!files || !files.length || !selectedExam) return;
    const list = Array.from(files).sort(
      (a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, 'vi', { numeric: true })
    );
    if (list.length > 1) {
      // Open batch review modal to preview front/back/extra grouping
      await openBatchReview(list);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
      return;
    }

    setScanningText('Đang quét và nhận diện phiếu OMR...');
    setScanErrors([]);
    try {
      const res = await ingestScannedBatch({
        items: list.map((file) => ({ file })),
        exam: selectedExam,
        cls: selectedClass,
        existingPapers: papers,
        th: { full: cfg.full, faint: cfg.faint },
        onProgress: (i, n) => setScanningText(`Đang quét phiếu ${i}/${n}...`),
      });
      await refreshPapers(selectedExam.id);
      if (res.errors.length) {
        setScanErrors(res.errors);
        showToast(res.errors[0], 'error');
      } else if (res.createdOrUpdated.length) {
        showToast('Đã quét phiếu thành công.', 'success');
      }
    } finally {
      setScanningText('');
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
    }
  }

  async function handleImportSheetsFromDrive(tokenOverride?: string) {
    if (!selectedExam) return;
    const token = tokenOverride || accessToken;
    if (!token) {
      openConnectModal({
        reason:
          'Đăng nhập Google để chọn ảnh phiếu làm bài của học sinh từ Google Drive đưa thẳng vào chấm OMR.',
        onConnected: (newToken) => {
          void handleImportSheetsFromDrive(newToken);
        },
      });
      return;
    }

    try {
      const picked = await pickDriveFiles(token, {
        mimeTypes: 'image/jpeg,image/png,image/webp',
        multiSelect: true,
        title: 'Chọn ảnh phiếu bài làm từ Google Drive',
      });
      if (!picked.length) return;

      const downloaded: File[] = [];
      for (let i = 0; i < picked.length; i++) {
        setScanningText(
          `Đang tải ảnh phiếu từ Google Drive (${i + 1}/${picked.length}): ${picked[i].name}`
        );
        const file = await downloadDriveFileAsFile(token, picked[i]);
        downloaded.push(file);
      }
      setScanningText('');

      if (downloaded.length > 0) {
        await handleQuickCapture(downloaded);
      }
    } catch (err) {
      setScanningText('');
      showToast(handleDriveError(err), 'error');
    }
  }

  async function openBatchReview(files: File[]) {
    const initial: BatchScanItem[] = files.map((file) => ({
      id: C.uid(),
      file,
      thumbUrl: URL.createObjectURL(file),
      kind: '',
    }));
    setBatchItems(initial);
    setBatchReviewOpen(true);

    // Pre-scan sequentially in OMR worker to identify front/back/x1/x2
    for (let i = 0; i < initial.length; i++) {
      const item = initial[i];
      try {
        const scanned = await scanPhotoFile(item.file, { full: cfg.full, faint: cfg.faint });
        const kind = scanned.result.ok && scanned.result.side ? scanned.result.side : 'loi';
        setBatchItems((prev) =>
          prev.map((x) => (x.id === item.id ? { ...x, kind, scanned } : x))
        );
      } catch {
        setBatchItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, kind: 'loi' } : x)));
      }
    }
  }

  function closeBatchReview() {
    batchItems.forEach((x) => URL.revokeObjectURL(x.thumbUrl));
    setBatchItems([]);
    setBatchReviewOpen(false);
  }

  async function commitBatchReview() {
    if (!selectedExam || !batchItems.length) return;
    setScanningText('Đang lưu kết quả quét lô phiếu...');
    setScanErrors([]);
    try {
      const res = await ingestScannedBatch({
        items: batchItems.map((x) => ({ file: x.file, preScanned: x.scanned })),
        exam: selectedExam,
        cls: selectedClass,
        existingPapers: papers,
        th: { full: cfg.full, faint: cfg.faint },
        onProgress: (i, n) => setScanningText(`Đang lưu phiếu ${i}/${n}...`),
      });
      await refreshPapers(selectedExam.id);
      if (res.errors.length) {
        setScanErrors(res.errors);
      }
      showToast(
        `Đã xử lý ${res.createdOrUpdated.length} bài${res.errors.length ? `, ${res.errors.length} ảnh lỗi` : ''}.`,
        res.errors.length ? 'info' : 'success'
      );
      closeBatchReview();
    } finally {
      setScanningText('');
    }
  }

  // ---- AI Essay Queue ----
  async function gradeSinglePaper(paper: PaperRecord) {
    if (!selectedExam) return;
    const runningPaper: PaperRecord = { ...paper, tl: { st: 'running' } };
    await handleUpdatePaper(runningPaper);
    try {
      const effExam = paper.loose ? C.looseExam(selectedExam) : selectedExam;
      const tl = await gradeEssayForPaper(runningPaper, effExam, cfg);
      const nextOk = { ...(paper.ok || {}) };
      Object.keys(nextOk).forEach((k) => {
        if (/^tl/.test(k)) delete nextOk[k];
      });
      const nextOv = { ...(paper.ov || {}) };
      Object.keys(nextOv).forEach((k) => {
        if (/^y:/.test(k)) delete nextOv[k];
      });
      await handleUpdatePaper({ ...paper, tl, ok: nextOk, ov: nextOv });
    } catch (err) {
      const aiErr = err as Partial<AiError>;
      if (aiErr?.cho) {
        await handleUpdatePaper({ ...paper, tl: { st: 'pending' } });
        throw aiErr;
      }
      await handleUpdatePaper({
        ...paper,
        tl: { st: 'error', err: aiErr?.vi || 'Lỗi kết nối AI' },
      });
      if (aiErr?.stop) throw aiErr;
    }
  }

  async function runPendingEssayQueue() {
    if (!selectedExam) return;
    if (!hasAiKey()) {
      showToast('Vui lòng cấu hình khóa API AI trong Cài đặt trước khi chấm tự luận.', 'error');
      return;
    }
    aiPausedRef.current = false;
    setAiQueueRunning(true);

    const queue = filteredPapers.filter(
      (p) => p.tl?.st === 'pending' || p.tl?.st === 'wait' || p.tl?.st === 'error'
    );
    if (!queue.length) {
      setAiQueueRunning(false);
      showToast('Không có bài tự luận nào đang chờ chấm.', 'info');
      return;
    }

    let cursor = 0;
    const maxConc = Math.max(1, Math.min(10, cfg.concurrency || 2));

    const workerLoop = async () => {
      while (!aiPausedRef.current && cursor < queue.length) {
        const paper = queue[cursor++];
        aiActiveCountRef.current++;
        try {
          await gradeSinglePaper(paper);
        } catch (err) {
          const aiErr = err as Partial<AiError>;
          if (aiErr?.stop) {
            aiPausedRef.current = true;
            showToast(aiErr.vi || 'Đã dừng hàng đợi chấm AI.', 'error');
          } else if (aiErr?.cho) {
            const waitSec = aiErr.cho > 0 ? aiErr.cho : 15;
            setAiCooldownSec(waitSec);
            showToast(`AI báo quá nhanh, tạm chờ ${waitSec} giây rồi thử lại.`, 'info');
            cursor--;
            await new Promise((r) => setTimeout(r, waitSec * 1000));
          }
        } finally {
          aiActiveCountRef.current--;
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(maxConc, queue.length) }, () => workerLoop()));
    setAiQueueRunning(false);
    if (!aiPausedRef.current) {
      showToast('Đã hoàn tất đợt chấm tự luận bằng AI.', 'success');
    }
  }

  function pauseEssayQueue() {
    aiPausedRef.current = true;
    setAiQueueRunning(false);
  }

  // ---- Exports ----
  async function handleExport(kind: 'pdf' | 'xlsx' | 'detail') {
    if (!selectedExam) return;
    setExportMsg(
      kind === 'detail'
        ? 'Đang tạo PDF chi tiết bài làm từng học sinh...'
        : kind === 'xlsx'
          ? 'Đang tạo bảng điểm Excel...'
          : 'Đang tạo bảng điểm PDF...'
    );
    try {
      if (kind === 'pdf') {
        const [fname, blob] = await exportClassPDF({
          exam: selectedExam,
          cls: selectedClass,
          papers: filteredPapers,
          cfg,
        });
        saveBlob(fname, blob);
      } else if (kind === 'xlsx') {
        const [fname, blob] = await exportClassXLSX({
          exam: selectedExam,
          cls: selectedClass,
          papers: filteredPapers,
          cfg,
        });
        saveBlob(fname, blob);
      } else {
        const [fname, blob] = await exportDetailPDF({
          exam: selectedExam,
          cls: selectedClass,
          papers: filteredPapers,
          cfg,
          getPhoto: getGradePhoto,
          onStep: (i, n) => setExportMsg(`Đang xuất bài chi tiết ${i}/${n}...`),
        });
        saveBlob(fname, blob);
      }
      showToast('Đã xuất tệp thành công.', 'success');
    } catch (err) {
      const msg = (err as { vi?: string; message?: string })?.vi || (err as Error)?.message;
      showToast(msg || 'Không xuất được tệp.', 'error');
    } finally {
      setExportMsg('');
    }
  }

  function requestSaveGradingToDrive() {
    if (!selectedExam || filteredPapers.length === 0) return;
    if (!accessToken) {
      openConnectModal({
        reason:
          'Đăng nhập Google để chọn thư mục và lưu bảng điểm PDF, Excel hoặc bài làm chi tiết lên Google Drive của bạn.',
        onConnected: (newToken) => {
          setDriveSaveToken(newToken);
          setDriveSaveOpen(true);
        },
      });
      return;
    }
    setDriveSaveToken(accessToken);
    setDriveSaveOpen(true);
  }

  async function confirmSaveGradingToDrive() {
    if (!selectedExam) return;
    const token = driveSaveToken || accessToken;
    if (!token) {
      showToast('Vui lòng đăng nhập Google trước khi lưu lên Drive.', 'warning');
      return;
    }
    setDriveSaveOpen(false);
    setExportMsg(
      driveSaveKind === 'detail'
        ? 'Đang tạo PDF chi tiết bài làm để lưu lên Google Drive...'
        : driveSaveKind === 'xlsx'
          ? 'Đang tạo bảng điểm Excel để lưu lên Google Drive...'
          : 'Đang tạo bảng điểm PDF để lưu lên Google Drive...'
    );
    try {
      let fname = '';
      let blob: Blob;
      if (driveSaveKind === 'pdf') {
        [fname, blob] = await exportClassPDF({
          exam: selectedExam,
          cls: selectedClass,
          papers: filteredPapers,
          cfg,
        });
      } else if (driveSaveKind === 'xlsx') {
        [fname, blob] = await exportClassXLSX({
          exam: selectedExam,
          cls: selectedClass,
          papers: filteredPapers,
          cfg,
        });
      } else {
        [fname, blob] = await exportDetailPDF({
          exam: selectedExam,
          cls: selectedClass,
          papers: filteredPapers,
          cfg,
          getPhoto: getGradePhoto,
          onStep: (i, n) => setExportMsg(`Đang xuất bài chi tiết ${i}/${n}...`),
        });
      }

      setExportMsg(`Đang chuẩn bị thư mục lưu trên Google Drive...`);
      const { folderId, displayPath } = await resolveUploadFolder(token, {
        selectedFolder: lastDriveFolder,
        defaultSubFolder: 'Chấm phiếu',
        newSubFolderName: driveSubFolderName,
      });
      setExportMsg(`Đang tải "${fname}" lên Google Drive (${displayPath})...`);
      await uploadBlobToDrive(token, {
        blob,
        name: fname,
        mimeType: blob.type || undefined,
        folderId,
      });
      setDriveSubFolderName('');
      showToast(`Đã lưu "${fname}" vào Google Drive (${displayPath}).`, 'success');
    } catch (err) {
      showToast(handleDriveError(err), 'error');
    } finally {
      setExportMsg('');
      setDriveSaveToken(null);
    }
  }

  // Derived stats for Step 4
  const scoreRows = useMemo(
    () => (selectedExam ? C.rows(filteredPapers, selectedExam, selectedClass) : []),
    [filteredPapers, selectedExam, selectedClass]
  );
  const examStats = useMemo(
    () => (selectedExam ? C.stats(filteredPapers, selectedExam, selectedClass) : null),
    [filteredPapers, selectedExam, selectedClass]
  );
  const looseComparison = useMemo(() => {
    const pairs = gradedList
      .filter((x) => x.paper.loose && x.paper.gv != null && x.g.tlP != null)
      .map((x) => ({ ai: x.g.tlP, gv: x.paper.gv ?? null }));
    return pairs.length ? C.compare(pairs) : null;
  }, [gradedList]);

  const pendingEssayCount = filteredPapers.filter(
    (p) => p.tl?.st === 'pending' || p.tl?.st === 'wait' || p.tl?.st === 'error'
  ).length;
  const issuePaperCount = gradedList.filter((x) => x.g.status === 'kt' || x.dup).length;

  const batchGroups = useMemo(() => groupBatchItems(batchItems), [batchItems]);
  const batchDoneCount = batchItems.filter((x) => Boolean(x.kind)).length;

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-[var(--color-muted)]">
        Đang tải dữ liệu chấm phiếu...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[var(--color-border)] pb-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Chấm phiếu trắc nghiệm & tự luận</h1>
          <p className="text-sm text-[var(--color-muted)] mt-1">
            Chấm phiếu OMR trực tiếp trên trình duyệt, hỗ trợ AI đọc và chấm phần tự luận viết tay.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setCfgModalOpen(true)}>
            <SlidersHorizontal className="w-4 h-4" />
            Tùy chọn chấm
          </Button>
          <Button variant="secondary" size="sm" onClick={handleRunDemo} disabled={Boolean(scanningText)}>
            <BookOpen className="w-4 h-4" />
            Thử bài mẫu
          </Button>
        </div>
      </div>

      {/* 4-Step Progress Navigation */}
      <nav aria-label="Các bước chấm phiếu" className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {STEPS.map((st) => {
          const active = step === st.id;
          const disabled = (st.id === 3 || st.id === 4) && !selectedExam;
          return (
            <button
              key={st.id}
              type="button"
              disabled={disabled}
              onClick={() => setStep(st.id)}
              className={`min-h-[48px] px-3 py-2 text-left border rounded-[var(--radius-md)] transition-colors ${
                active
                  ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)] text-[var(--color-brand-ink)]'
                  : disabled
                    ? 'border-[var(--color-border)] opacity-50 cursor-not-allowed'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)]'
              }`}
            >
              <div className="text-sm font-semibold">{st.label}</div>
              <div className="text-xs text-[var(--color-muted)] truncate mt-0.5">
                {st.id === 1 && (selectedClass ? `${selectedClass.name} (${selectedClass.students.length} HS)` : 'Chấm nhanh (không theo lớp)')}
                {st.id === 2 && (selectedExam ? selectedExam.name : 'Chưa chọn đề')}
                {st.id === 3 && `${filteredPapers.length} bài đã quét`}
                {st.id === 4 && (examStats ? `TB: ${C.fmt(examStats.avg)} đ` : 'Bảng điểm & xuất')}
              </div>
            </button>
          );
        })}
      </nav>

      {/* ==================== STEP 1: CHỌN LỚP ==================== */}
      {step === 1 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Bước 1: Chọn lớp học</h2>
              <p className="text-sm text-[var(--color-muted)]">
                Danh sách lớp dùng chung với mục Cài đặt. Thầy cô vẫn có thể chấm ngay mà không cần tạo lớp trước.
              </p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <Button variant="secondary" onClick={() => setClassModalOpen(true)} className="flex-1 sm:flex-none">
                <Users className="w-4 h-4" />
                Quản lý lớp
              </Button>
              <Button variant="primary" onClick={() => setStep(2)} className="flex-1 sm:flex-none">
                Tiếp: Chọn đề
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* No-class fast grading card */}
            <button
              type="button"
              onClick={() => setSelectedClassId('')}
              className={`text-left p-4 border rounded-[var(--radius-md)] transition-colors ${
                selectedClassId === ''
                  ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">Chấm nhanh (không theo lớp)</span>
                {selectedClassId === '' && (
                  <CheckCircle2 className="w-4 h-4 text-[var(--color-brand-ink)] shrink-0" />
                )}
              </div>
              <p className="text-xs text-[var(--color-muted)] mt-1.5">
                Phù hợp khi chưa nhập danh sách học sinh. Hệ thống vẫn chấm đầy đủ theo SBD trên phiếu và xuất bảng điểm.
              </p>
            </button>

            {classes.map((c) => {
              const active = selectedClassId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedClassId(c.id)}
                  className={`text-left p-4 border rounded-[var(--radius-md)] transition-colors ${
                    active
                      ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm">{c.name}</span>
                    {active && (
                      <CheckCircle2 className="w-4 h-4 text-[var(--color-brand-ink)] shrink-0" />
                    )}
                  </div>
                  <div className="text-xs text-[var(--color-muted)] mt-1.5 tabular-nums">
                    {c.students.length} học sinh{c.schoolYear ? ` · ${c.schoolYear}` : ''}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== STEP 2: ĐỀ & ĐÁP ÁN ==================== */}
      {step === 2 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Bước 2: Chọn hoặc tạo đề & đáp án</h2>
              <p className="text-sm text-[var(--color-muted)]">
                Nhập đáp án thủ công, quét phiếu gốc, hoặc tải PDF/Word đề kiểm tra để AI tự dựng khung điểm.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setEditingExam(null);
                  setExamModalOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                Tạo đề mới
              </Button>
              <Button variant="primary" disabled={!selectedExam} onClick={() => setStep(3)}>
                Tiếp theo: Quét phiếu
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {exams.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 className="w-6 h-6" />}
              title="Chưa có bài kiểm tra nào"
              description="Tạo đề mới (nhập tay hoặc đọc tự động từ PDF/Word bằng AI), hoặc dùng bài mẫu để trải nghiệm ngay."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    variant="primary"
                    onClick={() => {
                      setEditingExam(null);
                      setExamModalOpen(true);
                    }}
                  >
                    <Plus className="w-4 h-4" />
                    Tạo đề mới
                  </Button>
                  <Button variant="secondary" onClick={handleRunDemo}>
                    <BookOpen className="w-4 h-4" />
                    Thử bài mẫu
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {exams.map((ex) => {
                const active = selectedExamId === ex.id;
                const rbCount = C.rubricOf(ex, ex.codes[0]?.code).length;
                const maxPt = C.maxAll(ex, ex.codes[0]?.code);
                return (
                  <div
                    key={ex.id}
                    className={`border rounded-[var(--radius-md)] p-4 transition-colors flex flex-col justify-between gap-3 ${
                      active
                        ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)]'
                    }`}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedExamId(ex.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setSelectedExamId(ex.id);
                      }}
                      className="cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-base">{ex.name}</h3>
                        {active && (
                          <CheckCircle2 className="w-4 h-4 text-[var(--color-brand-ink)] shrink-0 mt-1" />
                        )}
                      </div>
                      <div className="text-xs text-[var(--color-muted)]">
                        {ex.subject || 'Chưa ghi môn'} · {ex.codes.length} mã đề ({ex.codes.map((c) => c.code).join(', ')})
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-[var(--color-fg)] pt-1">
                        <span>Trắc nghiệm: {ex.nTN} câu</span>
                        <span>Đúng/Sai: {ex.nDS} câu</span>
                        <span>Tự luận: {rbCount} câu</span>
                        <span className="font-semibold">Tổng: {C.fmt(maxPt)} đ</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--color-border)]/70">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSelectedExamId(ex.id);
                          setEditingExam(ex);
                          setExamModalOpen(true);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Sửa / In phiếu
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteExamTarget(ex)}
                        title="Xóa đề"
                      >
                        <Trash2 className="w-4 h-4 text-red-600" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================== STEP 3: QUÉT PHIẾU ==================== */}
      {step === 3 && selectedExam && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Bước 3: Quét phiếu & Chấm bài</h2>
              <p className="text-sm text-[var(--color-muted)]">
                Đang chấm <strong>{selectedExam.name}</strong> ·{' '}
                {selectedClass ? `Lớp ${selectedClass.name}` : 'Chấm nhanh (không theo lớp)'}
              </p>
            </div>
            <Button variant="primary" onClick={() => setStep(4)}>
              Xem bảng điểm & Xuất
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>

          {/* Scan action bar */}
          <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 rounded-[var(--radius-md)] space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => handleQuickCapture(e.target.files)}
              />
              <input
                ref={multiFileInputRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => handleQuickCapture(e.target.files)}
              />
              <Button
                variant="primary"
                onClick={() => cameraInputRef.current?.click()}
                disabled={Boolean(scanningText)}
              >
                <Camera className="w-4 h-4" />
                Chụp phiếu ngay
              </Button>
              <Button
                variant="secondary"
                onClick={() => multiFileInputRef.current?.click()}
                disabled={Boolean(scanningText)}
              >
                <Upload className="w-4 h-4" />
                Chọn nhiều ảnh phiếu
              </Button>
              <Button
                variant="secondary"
                onClick={() => void handleImportSheetsFromDrive()}
                disabled={Boolean(scanningText)}
              >
                <GoogleDriveLogo className="w-4 h-4 shrink-0" />
                Lấy từ Google Drive
              </Button>
              <Button
                variant="secondary"
                onClick={() => setLooseModalOpen(true)}
                disabled={Boolean(scanningText)}
              >
                <Layers className="w-4 h-4" />
                Chấm thử tự luận giấy khác
              </Button>
            </div>

            {scanningText && (
              <div className="text-sm text-[var(--color-brand-ink)] bg-[var(--color-brand-soft)] px-3 py-2 rounded-[var(--radius-sm)]">
                {scanningText}
              </div>
            )}

            {scanErrors.length > 0 && (
              <div className="border border-red-400/50 bg-red-50 dark:bg-red-950/30 p-3 rounded-[var(--radius-sm)] space-y-1">
                <div className="text-xs font-semibold text-red-700 dark:text-red-300">
                  Ảnh không nhận diện được ({scanErrors.length}):
                </div>
                <ul className="list-disc pl-5 text-xs text-red-700 dark:text-red-200 space-y-0.5">
                  {scanErrors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* AI Essay Queue Bar */}
            {C.rubricOf(selectedExam, selectedExam.codes[0]?.code).length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--color-border)]">
                <div className="text-sm">
                  <span className="font-medium">Chấm tự luận bằng AI:</span>{' '}
                  <span className="text-[var(--color-muted)] tabular-nums">
                    {pendingEssayCount > 0
                      ? `${pendingEssayCount} bài đang chờ chấm`
                      : 'Tất cả bài có tự luận đã được chấm'}
                    {aiCooldownSec > 0 ? ` · Đang chờ giới hạn AI (${aiCooldownSec}s)` : ''}
                  </span>
                  {!hasAiKey() && (
                    <span className="ml-2 text-xs text-amber-700 dark:text-amber-300">
                      (Chưa có khóa API —{' '}
                      <Link to="/cai-dat" className="underline font-medium">
                        nhập ở Cài đặt
                      </Link>
                      )
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {aiQueueRunning ? (
                    <Button variant="secondary" size="sm" onClick={pauseEssayQueue}>
                      <Pause className="w-4 h-4" />
                      Tạm dừng
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={pendingEssayCount === 0}
                      onClick={runPendingEssayQueue}
                    >
                      <Play className="w-4 h-4" />
                      Chấm tự luận ({pendingEssayCount})
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)]">
            {(
              [
                ['all', `Tất cả (${gradedList.length})`],
                ['kt', `Cần kiểm tra (${issuePaperCount})`],
                ['cho', `Đang chờ AI (${pendingEssayCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterTab(key)}
                className={`min-h-[42px] px-3 text-sm font-medium border-b-2 transition-colors tabular-nums ${
                  filterTab === key
                    ? 'border-[var(--color-brand)] text-[var(--color-brand-ink)]'
                    : 'border-transparent text-[var(--color-muted)] hover:text-[var(--color-fg)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Paper List */}
          {visibleGradedList.length === 0 ? (
            <EmptyState
              icon={<Camera className="w-6 h-6" />}
              title={filteredPapers.length ? 'Không có bài nào trong mục lọc này' : 'Chưa có phiếu nào được quét'}
              description={
                filteredPapers.length
                  ? 'Chuyển sang tab Tất cả để xem danh sách bài đã quét.'
                  : 'Chụp ảnh phiếu hoặc chọn nhiều ảnh từ máy để hệ thống nhận diện OMR tự động.'
              }
            />
          ) : (
            <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-surface)]">
              {visibleGradedList.map(({ paper, g, dup }) => (
                <button
                  key={paper.id}
                  type="button"
                  onClick={() => setDetailPaperId(paper.id)}
                  className="w-full text-left px-3 py-3 sm:px-4 hover:bg-[var(--color-surface-subtle)] transition-colors flex items-start sm:items-center justify-between gap-2.5 sm:gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-sm break-words">
                        {g.student
                          ? g.student.name
                          : paper.loose
                            ? 'Bài tự luận ngoài mẫu'
                            : `SBD ${paper.sbd?.s || '?'}`}
                      </span>
                      {(g.status === 'kt' || dup) && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Cần kiểm tra
                        </span>
                      )}
                      {paper.tl?.st === 'running' && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--color-brand-ink)]">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          AI đang chấm...
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--color-muted)] tabular-nums break-words">
                      {!paper.loose && (
                        <>
                          SBD: {g.student ? g.student.sbd : paper.sbd?.s || '?'} · Mã đề: {g.code || '?'}
                          {' · '}
                        </>
                      )}
                      {selectedExam.nTN > 0 && !paper.loose && `P1: ${g.tnOK}/${selectedExam.nTN} · `}
                      {selectedExam.nDS > 0 && !paper.loose && `P2: ${C.fmt(g.dsP)}đ · `}
                      {g.hasTL &&
                        `P3: ${
                          g.tlP != null
                            ? `${C.fmt(g.tlP)}đ`
                            : paper.tl?.st === 'error'
                              ? 'lỗi AI'
                              : 'chờ chấm'
                        }`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-lg font-bold text-[var(--color-brand-ink)]">
                      {g.total != null ? C.fmt(g.total) : g.partial != null ? `${C.fmt(g.partial)}*` : '—'}
                    </div>
                    <div className="text-[11px] text-[var(--color-muted)]">Xem & sửa</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ==================== STEP 4: KẾT QUẢ & XUẤT ==================== */}
      {step === 4 && selectedExam && examStats && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Bước 4: Bảng điểm & Xuất báo cáo</h2>
              <p className="text-sm text-[var(--color-muted)]">
                {selectedExam.name} ·{' '}
                {selectedClass ? `Lớp ${selectedClass.name}` : 'Chấm nhanh (không theo lớp)'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                disabled={Boolean(exportMsg) || filteredPapers.length === 0}
                onClick={() => handleExport('pdf')}
              >
                <FileText className="w-4 h-4" />
                Xuất PDF Bảng điểm
              </Button>
              <Button
                variant="secondary"
                disabled={Boolean(exportMsg) || filteredPapers.length === 0}
                onClick={() => handleExport('xlsx')}
              >
                <FileSpreadsheet className="w-4 h-4" />
                Xuất Excel (.xlsx)
              </Button>
              <Button
                variant="primary"
                disabled={Boolean(exportMsg) || filteredPapers.length === 0}
                onClick={() => handleExport('detail')}
              >
                <Table2 className="w-4 h-4" />
                Xuất PDF từng em
              </Button>
              <Button
                variant="secondary"
                disabled={Boolean(exportMsg) || filteredPapers.length === 0}
                onClick={requestSaveGradingToDrive}
              >
                <GoogleDriveLogo className="w-4 h-4 shrink-0" />
                Lưu lên Drive
              </Button>
            </div>
          </div>

          {exportMsg && (
            <div className="text-sm text-[var(--color-brand-ink)] bg-[var(--color-brand-soft)] px-3 py-2 rounded-[var(--radius-sm)]">
              {exportMsg}
            </div>
          )}

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 rounded-[var(--radius-md)]">
              <div className="text-xs text-[var(--color-muted)]">Số bài đã chấm</div>
              <div className="text-2xl font-bold tabular-nums mt-1">
                {examStats.n}
                {selectedClass ? (
                  <span className="text-sm font-normal text-[var(--color-muted)]">
                    /{selectedClass.students.length}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 rounded-[var(--radius-md)]">
              <div className="text-xs text-[var(--color-muted)]">Điểm trung bình</div>
              <div className="text-2xl font-bold tabular-nums mt-1 text-[var(--color-brand-ink)]">
                {C.fmt(examStats.avg)}
              </div>
            </div>
            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 rounded-[var(--radius-md)]">
              <div className="text-xs text-[var(--color-muted)]">Điểm cao nhất</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{C.fmt(examStats.max)}</div>
            </div>
            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 rounded-[var(--radius-md)]">
              <div className="text-xs text-[var(--color-muted)]">Điểm thấp nhất</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{C.fmt(examStats.min)}</div>
            </div>
          </div>

          {/* Loose Trial Comparison */}
          {looseComparison && (
            <div className="border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 rounded-[var(--radius-md)]">
              <h3 className="text-sm font-semibold mb-2">
                Đối chiếu AI với điểm giáo viên tự chấm ({looseComparison.n} bài)
              </h3>
              <div className="flex flex-wrap gap-6 text-sm tabular-nums">
                <span>
                  Lệch trung bình: <strong>{C.fmt(looseComparison.mean)} đ</strong>
                </span>
                <span>
                  Lệch tối đa: <strong>{C.fmt(looseComparison.max)} đ</strong>
                </span>
                <span>
                  Khớp trong ±0,5đ:{' '}
                  <strong>
                    {looseComparison.near}/{looseComparison.n} bài
                  </strong>
                </span>
              </div>
            </div>
          )}

          {/* Score Table */}
          <div className="border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-surface)] overflow-x-auto">
            <table className="w-full min-w-[540px] text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-muted)]">
                  <th className="py-2.5 px-3">STT</th>
                  <th className="py-2.5 px-3">SBD</th>
                  <th className="py-2.5 px-3">Họ và tên</th>
                  <th className="py-2.5 px-3 text-center">Mã đề</th>
                  <th className="py-2.5 px-3 text-right">Phần I</th>
                  <th className="py-2.5 px-3 text-right">Phần II</th>
                  <th className="py-2.5 px-3 text-right">Phần III</th>
                  <th className="py-2.5 px-3 text-right">Tổng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {scoreRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[var(--color-muted)]">
                      Chưa có dữ liệu điểm nào.
                    </td>
                  </tr>
                ) : (
                  scoreRows.map((r, i) => (
                    <tr
                      key={r.p?.id || r.s?.id || i}
                      onClick={() => r.p && setDetailPaperId(r.p.id)}
                      className={r.p ? 'cursor-pointer hover:bg-[var(--color-surface-subtle)]' : ''}
                    >
                      <td className="py-2.5 px-3 tabular-nums text-[var(--color-muted)]">
                        {r.s ? r.s.stt : i + 1}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {r.s ? r.s.sbd : r.p?.sbd?.s || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-medium">
                        {r.s ? r.s.name : r.p?.loose ? 'Bài tự luận ngoài mẫu' : 'Chưa rõ học sinh'}
                        {r.star && (
                          <span className="ml-1.5 text-amber-600 font-bold" title="Cần kiểm tra">
                            *
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums">
                        {r.g?.key ? r.g.code : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {r.g?.key ? C.fmt(r.g.tnP) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {r.g?.key ? C.fmt(r.g.dsP) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {r.g?.key ? (r.g.tlP != null ? C.fmt(r.g.tlP) : 'Chờ') : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums text-[var(--color-brand-ink)]">
                        {r.g ? (r.g.total != null ? C.fmt(r.g.total) : '—') : 'Chưa nộp'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Distribution & Hardest Questions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 rounded-[var(--radius-md)] space-y-2.5">
              <h3 className="text-sm font-semibold">Phổ điểm theo mức</h3>
              <div className="space-y-2">
                {examStats.bands.map((b) => {
                  const pct = examStats.done ? Math.round((b.c * 100) / examStats.done) : 0;
                  return (
                    <div key={b.n} className="space-y-1">
                      <div className="flex justify-between text-xs tabular-nums">
                        <span>{b.n}</span>
                        <span>
                          {b.c} bài ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-[var(--color-surface-subtle)] rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-[var(--color-brand)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 rounded-[var(--radius-md)] space-y-2.5">
              <h3 className="text-sm font-semibold">Các câu học sinh sai nhiều nhất</h3>
              {examStats.hard.length === 0 ? (
                <p className="text-xs text-[var(--color-muted)]">Chưa có đủ dữ liệu thống kê.</p>
              ) : (
                <ol className="space-y-1.5 text-sm">
                  {examStats.hard.map((h, i) => (
                    <li
                      key={h.n}
                      className="flex items-center justify-between border-b border-[var(--color-border)]/60 pb-1.5 last:border-none tabular-nums"
                    >
                      <span>
                        {i + 1}. {h.n}
                      </span>
                      <span className="text-xs font-medium text-red-600 dark:text-red-400">
                        {h.w}/{h.t} bài sai
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ==================== MODALS ==================== */}

      {/* Manage Shared Classes Modal */}
      <Modal
        open={classModalOpen}
        onClose={() => {
          setClassModalOpen(false);
          refreshClasses();
        }}
        title="Quản lý danh sách lớp dùng chung"
        size="xl"
      >
        <ClassManager
          onClassesChange={() => {
            refreshClasses();
          }}
        />
      </Modal>

      {/* Exam Editor Modal */}
      {examModalOpen && (
        <ExamEditorModal
          open={examModalOpen}
          onClose={() => setExamModalOpen(false)}
          initialExam={editingExam}
          cfg={cfg}
          selectedClass={selectedClass}
          onSave={handleSaveExam}
        />
      )}

      {/* Delete Exam Confirm */}
      <ConfirmDialog
        open={Boolean(deleteExamTarget)}
        onCancel={() => setDeleteExamTarget(null)}
        onConfirm={handleConfirmDeleteExam}
        title="Xóa bài kiểm tra?"
        message={`Xóa "${deleteExamTarget?.name}" sẽ xóa toàn bộ phiếu đã quét của bài kiểm tra này. Hành động không thể hoàn tác.`}
        confirmLabel="Xóa vĩnh viễn"
        danger
      />

      {/* Paper Detail Modal */}
      {selectedExam && (
        <PaperDetailModal
          open={Boolean(detailPaper)}
          onClose={() => setDetailPaperId(null)}
          paper={detailPaper}
          exam={selectedExam}
          cls={selectedClass}
          cfg={cfg}
          onUpdatePaper={handleUpdatePaper}
          onRegradeEssay={async (p) => {
            try {
              await gradeSinglePaper(p);
              showToast('Đã chấm lại phần tự luận.', 'success');
            } catch (err) {
              const msg = (err as Partial<AiError>)?.vi;
              if (msg) showToast(msg, 'error');
            }
          }}
          onDeletePaper={handleDeletePaper}
        />
      )}

      {/* Loose Trial Modal */}
      {selectedExam && (
        <LooseTrialModal
          open={looseModalOpen}
          onClose={() => setLooseModalOpen(false)}
          exam={selectedExam}
          classId={selectedClassId}
          onCreated={(created) => {
            setPapers((prev) => [...created, ...prev]);
          }}
        />
      )}

      {/* Multi-file Batch Review Modal */}
      <Modal
        open={batchReviewOpen}
        onClose={closeBatchReview}
        title={`Kiểm tra lô ảnh trước khi chấm (${batchDoneCount}/${batchItems.length})`}
        size="xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span className="text-xs text-[var(--color-muted)] tabular-nums">
              Phát hiện {batchGroups.filter((g) => g.front).length} bài học sinh
            </span>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <Button variant="secondary" size="sm" onClick={closeBatchReview}>
                Hủy
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={batchDoneCount < batchItems.length || Boolean(scanningText)}
                onClick={commitBatchReview}
              >
                {batchDoneCount < batchItems.length
                  ? `Đang đọc OMR (${batchDoneCount}/${batchItems.length})...`
                  : 'Xác nhận lưu'}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[var(--color-muted)]">
            Hệ thống tự ghép mặt trước, mặt sau và tờ làm thêm theo thứ tự ảnh. Kiểm tra nếu có cảnh báo thiếu mặt trước.
          </p>
          {batchGroups.map((grp, idx) => (
            <div
              key={idx}
              className="border border-[var(--color-border)] p-3 rounded-[var(--radius-sm)] space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="font-semibold">
                  Nhóm bài #{idx + 1} ({grp.items.length} trang)
                </span>
                {grp.warning && (
                  <span className="text-amber-700 dark:text-amber-300 font-medium">
                    {grp.warning}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2">
                {grp.items.map(({ item, index }) => (
                  <div
                    key={item.id}
                    className="border border-[var(--color-border)] rounded-sm overflow-hidden bg-[var(--color-surface-subtle)]"
                  >
                    <img
                      src={item.thumbUrl}
                      alt={`Ảnh ${index}`}
                      className="w-full aspect-[3/4] object-cover"
                    />
                    <div className="px-1.5 py-1 text-[11px] flex items-center justify-between bg-[var(--color-surface)]">
                      <span>#{index}</span>
                      <span
                        className={
                          item.kind === 'loi'
                            ? 'text-red-600 font-semibold'
                            : 'text-[var(--color-muted)]'
                        }
                      >
                        {item.kind === 'front'
                          ? 'Mặt trước'
                          : item.kind === 'back'
                            ? 'Mặt sau'
                            : item.kind === 'x1'
                              ? 'Tờ thêm 1'
                              : item.kind === 'x2'
                                ? 'Tờ thêm 2'
                                : item.kind === 'loi'
                                  ? 'Lỗi góc'
                                  : 'Đang đọc...'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* Grading Config Modal */}
      <Modal
        open={cfgModalOpen}
        onClose={() => setCfgModalOpen(false)}
        title="Tùy chọn chấm phiếu & xuất bảng điểm"
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <Button variant="secondary" onClick={() => setCfgModalOpen(false)}>
              Đóng
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-sm font-medium">Tên trường (hiện trên bảng điểm)</span>
              <input
                type="text"
                value={cfg.school}
                onChange={(e) => {
                  const next = { ...cfg, school: e.target.value };
                  setCfg(next);
                  saveGradingConfig({ school: e.target.value });
                }}
                placeholder="VD: THCS Nguyễn Du"
                className="w-full min-h-[42px] px-3 text-sm border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Tên giáo viên</span>
              <input
                type="text"
                value={cfg.teacher}
                onChange={(e) => {
                  const next = { ...cfg, teacher: e.target.value };
                  setCfg(next);
                  saveGradingConfig({ teacher: e.target.value });
                }}
                placeholder="VD: Nguyễn Thị Lan"
                className="w-full min-h-[42px] px-3 text-sm border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Ngưỡng tô đậm OMR ({cfg.full})</span>
              <input
                type="number"
                step="0.02"
                min="0.15"
                max="0.6"
                value={cfg.full}
                onChange={(e) => {
                  const full = Number(e.target.value) || 0.3;
                  setCfg({ ...cfg, full });
                  saveGradingConfig({ full });
                }}
                className="w-full min-h-[40px] px-2.5 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Ngưỡng tô mờ OMR ({cfg.faint})</span>
              <input
                type="number"
                step="0.01"
                min="0.04"
                max="0.3"
                value={cfg.faint}
                onChange={(e) => {
                  const faint = Number(e.target.value) || 0.1;
                  setCfg({ ...cfg, faint });
                  saveGradingConfig({ faint });
                }}
                className="w-full min-h-[40px] px-2.5 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Bước điểm tự luận</span>
              <select
                value={cfg.step}
                onChange={(e) => {
                  const step = Number(e.target.value) || 0.25;
                  setCfg({ ...cfg, step });
                  saveGradingConfig({ step });
                }}
                className="w-full min-h-[40px] px-2.5 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              >
                <option value={0.25}>0,25 điểm</option>
                <option value={0.5}>0,5 điểm</option>
                <option value={0.1}>0,1 điểm</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Số bài AI chấm song song</span>
              <select
                value={cfg.concurrency}
                onChange={(e) => {
                  const concurrency = Number(e.target.value) || 2;
                  setCfg({ ...cfg, concurrency });
                  saveGradingConfig({ concurrency });
                }}
                className="w-full min-h-[40px] px-2.5 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              >
                <option value={1}>1 bài/lần (ổn định nhất)</option>
                <option value={2}>2 bài/lần (mặc định)</option>
                <option value={5}>5 bài/lần (nhanh)</option>
              </select>
            </label>
          </div>

          <label className="flex items-start gap-3 p-3 border border-[var(--color-border)] rounded-[var(--radius-sm)] cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.doublePass}
              onChange={(e) => {
                const doublePass = e.target.checked;
                setCfg({ ...cfg, doublePass });
                saveGradingConfig({ doublePass });
              }}
              className="mt-1 w-4 h-4 accent-[var(--color-brand)]"
            />
            <div>
              <div className="text-sm font-medium">Chấm AI 2 lượt để đối chiếu</div>
              <div className="text-xs text-[var(--color-muted)]">
                Mỗi bài tự luận được AI chấm độc lập 2 lần rồi lấy điểm trung bình; nếu 2 lượt lệch nhiều sẽ gắn cờ cần kiểm tra.
              </div>
            </div>
          </label>
        </div>
      </Modal>

      {/* Save Grading Report to Google Drive Confirmation Modal */}
      <Modal
        open={driveSaveOpen}
        onClose={() => {
          setDriveSaveOpen(false);
          setDriveSaveToken(null);
        }}
        title="Lưu kết quả chấm lên Google Drive"
        description={`${selectedExam?.name || ''} · ${selectedClass ? `Lớp ${selectedClass.name}` : 'Chấm nhanh'}`}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setDriveSaveOpen(false);
                setDriveSaveToken(null);
              }}
            >
              Hủy
            </Button>
            <Button variant="primary" onClick={() => void confirmSaveGradingToDrive()}>
              <GoogleDriveLogo className="w-4 h-4 shrink-0" />
              Xác nhận lưu lên Drive
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--color-muted)] uppercase">
              Loại tệp kết quả
            </p>
            {(
              [
                ['xlsx', 'Bảng điểm Excel (.xlsx)', 'Phù hợp nhập sổ điểm điện tử và tổng hợp theo lớp.'],
                ['pdf', 'Bảng điểm PDF', 'Định dạng sẵn bảng điểm và thống kê để in hoặc gửi phụ huynh.'],
                ['detail', 'PDF bài làm chi tiết từng em', 'Kèm ảnh phiếu đã chấm và nhận xét chi tiết của từng học sinh.'],
              ] as const
            ).map(([id, title, desc]) => (
              <label
                key={id}
                className={`flex cursor-pointer items-start gap-3 rounded-[var(--radius-sm)] border p-3 transition-colors ${
                  driveSaveKind === id
                    ? 'border-[var(--color-brand)] bg-[var(--color-brand-soft)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)]'
                }`}
              >
                <input
                  type="radio"
                  name="drive-save-kind"
                  checked={driveSaveKind === id}
                  onChange={() => setDriveSaveKind(id)}
                  className="mt-1 h-4 w-4 accent-[var(--color-brand)]"
                />
                <span className="text-sm">
                  <strong className="block font-medium">{title}</strong>
                  <span className="text-xs text-[var(--color-muted)]">{desc}</span>
                </span>
              </label>
            ))}
          </div>

          <DriveDestinationPicker
            accessToken={driveSaveToken || accessToken}
            selectedFolder={lastDriveFolder}
            onChangeFolder={setLastDriveFolder}
            defaultLabel="GV Star / Chấm phiếu"
            newSubFolderName={driveSubFolderName}
            onChangeNewSubFolderName={setDriveSubFolderName}
          />
        </div>
      </Modal>
    </div>
  );
}
