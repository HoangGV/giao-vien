import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckSquare,
  CopyPlus,
  Download,
  FilePlus2,
  FolderOpen,
  HardDrive,
  Layers,
  Merge,
  Pencil,
  RotateCw,
  Search,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { db, type ScanDocRecord, type ScanPageRecord } from '../../lib/storage/db';
import { FILTERS, type ScanFilterId } from './core/filters';
import { turnMarks, type ScanMark } from './core/marks';
import {
  combinePagesOnA4,
  createScanDoc,
  deleteScanDoc,
  deleteScanPages,
  dropOriginalBlobs,
  duplicateScanPage,
  finalizeCroppedItemsIntoDoc,
  getDocPages,
  getScanBlob,
  getScanPrefs,
  ingestFilesIntoDoc,
  listScanDocs,
  mergeDocsIntoTarget,
  preloadScanWorker,
  prepareFilesForCrop,
  renameScanDoc,
  reorderDocPages,
  reprocessPage,
  saveScanPrefs,
  type PreparedCropItem,
  type ScanPreferences,
  DEFAULT_SCAN_PREFS,
} from './services/scanStore';
import type { OcrLang } from './services/ocr';
import { CameraModal } from './components/CameraModal';
import { PreScanCropModal } from './components/PreScanCropModal';
import { PageEditorModal } from './components/PageEditorModal';
import { ExportModal } from './components/ExportModal';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../hooks/useToast';
import { GoogleDriveLogo, useGoogleAuth } from '../../hooks/useGoogleAuth';
import { downloadDriveFileAsFile, pickDriveFiles } from '../../lib/google/driveApi';

function PageThumb({ pageId, alt }: { pageId: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    void (async () => {
      const b = (await getScanBlob(pageId, 't')) || (await getScanBlob(pageId, 'p'));
      if (b && active) {
        objUrl = URL.createObjectURL(b);
        setUrl(objUrl);
      }
    })();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [pageId]);

  if (!url) {
    return <div className="aspect-[3/4] w-full animate-pulse rounded bg-surface-subtle" />;
  }
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      className="aspect-[3/4] w-full rounded border border-line bg-white object-contain"
    />
  );
}

export default function ScanPage() {
  const { showToast } = useToast();
  const { accessToken, openConnectModal, handleDriveError } = useGoogleAuth();
  const [docs, setDocs] = useState<ScanDocRecord[]>([]);
  const [allPagesIndex, setAllPagesIndex] = useState<Record<string, string>>({});
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [pages, setPages] = useState<ScanPageRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [prefs, setPrefs] = useState<ScanPreferences>(DEFAULT_SCAN_PREFS);
  const [prefsOpen, setPrefsOpen] = useState(false);

  // Modals & busy states
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pendingCropItems, setPendingCropItems] = useState<PreparedCropItem[]>([]);
  const [savingPreCrop, setSavingPreCrop] = useState(false);
  const [savingPreCropText, setSavingPreCropText] = useState('');
  const [editingPage, setEditingPage] = useState<ScanPageRecord | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [ingestStatus, setIngestStatus] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Doc actions
  const [renamingDoc, setRenamingDoc] = useState<ScanDocRecord | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deletingDoc, setDeletingDoc] = useState<ScanDocRecord | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeDoc = useMemo(
    () => docs.find((d) => d.id === activeDocId) || null,
    [docs, activeDocId]
  );

  const refreshLibrary = async () => {
    const [docList, allPages, p] = await Promise.all([
      listScanDocs(),
      db.scanPages.toArray(),
      getScanPrefs(),
    ]);
    setDocs(docList);
    setPrefs(p);
    const ocrByDoc: Record<string, string> = {};
    for (const pg of allPages) {
      if (pg.ocrText) {
        ocrByDoc[pg.docId] = `${ocrByDoc[pg.docId] || ''} ${pg.ocrText}`;
      }
    }
    setAllPagesIndex(ocrByDoc);
  };

  const refreshActivePages = async (docId: string) => {
    const list = await getDocPages(docId);
    setPages(list);
  };

  useEffect(() => {
    void refreshLibrary();
    // Warm up ONNX corner model & WASM runtime immediately in background
    preloadScanWorker();
  }, []);

  useEffect(() => {
    if (activeDocId) {
      void refreshActivePages(activeDocId);
      setSelectMode(false);
      setSelectedIds(new Set());
    } else {
      setPages([]);
    }
  }, [activeDocId]);

  const ensureActiveDoc = async (): Promise<string> => {
    if (activeDocId) return activeDocId;
    const created = await createScanDoc();
    setDocs((prev) => [created, ...prev]);
    setActiveDocId(created.id);
    return created.id;
  };

  const clearPendingCropItems = () => {
    setPendingCropItems((prev) => {
      prev.forEach((it) => URL.revokeObjectURL(it.previewUrl));
      return [];
    });
  };

  const handleAddFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (!arr.length) return;
    setIngesting(true);
    setIngestStatus('Đang đọc ảnh và nhận diện khung viền tờ giấy...');
    try {
      const { cropItems, directBlobs } = await prepareFilesForCrop(arr, {
        source: 'file',
        onProgress: (done, total) => {
          if (total > 1) {
            setIngestStatus(`Đang nhận diện khung viền (${done}/${total} ảnh)...`);
          }
        },
      });

      // Digital PDF / SVG pages are already flat — save them directly
      if (directBlobs.length > 0) {
        const docId = await ensureActiveDoc();
        const added = await ingestFilesIntoDoc(docId, directBlobs, {
          autoCropOverride: false,
          source: 'pdf',
          onProgress: (done, total) =>
            setIngestStatus(`Đang nhập trang PDF/SVG (${done}/${total})...`),
        });
        await Promise.all([refreshLibrary(), refreshActivePages(docId)]);
        if (cropItems.length === 0) {
          showToast(`Đã thêm ${added.length} trang vào tài liệu.`, 'success');
        }
      }

      // Photos open directly in interactive Pre-Scan Crop Review before saving
      if (cropItems.length > 0) {
        setPendingCropItems(cropItems);
      }
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : 'Không thể xử lý tệp ảnh này.', 'error');
    } finally {
      setIngesting(false);
      setIngestStatus('');
    }
  };

  const handleImportFromDrive = async (tokenOverride?: string) => {
    const token = tokenOverride || accessToken;
    if (!token) {
      openConnectModal({
        reason:
          'Đăng nhập Google để chọn ảnh hoặc tệp PDF từ Google Drive đưa thẳng vào Scan tài liệu.',
        onConnected: (newToken) => {
          void handleImportFromDrive(newToken);
        },
      });
      return;
    }

    try {
      const picked = await pickDriveFiles(token, {
        mimeTypes:
          'image/jpeg,image/png,image/webp,image/heic,image/heif,image/tiff,application/pdf',
        multiSelect: true,
        title: 'Chọn ảnh hoặc PDF từ Google Drive',
      });
      if (!picked.length) return;

      setIngesting(true);
      const downloaded: File[] = [];
      for (let i = 0; i < picked.length; i++) {
        setIngestStatus(`Đang tải từ Google Drive (${i + 1}/${picked.length}): ${picked[i].name}`);
        const file = await downloadDriveFileAsFile(token, picked[i]);
        downloaded.push(file);
      }
      setIngesting(false);
      setIngestStatus('');

      if (downloaded.length > 0) {
        await handleAddFiles(downloaded);
      }
    } catch (err) {
      setIngesting(false);
      setIngestStatus('');
      showToast(handleDriveError(err), 'error');
    }
  };

  const handleConfirmPendingCrop = async (confirmedItems: PreparedCropItem[]) => {
    if (!confirmedItems.length) {
      clearPendingCropItems();
      return;
    }
    setSavingPreCrop(true);
    setSavingPreCropText(
      confirmedItems.length > 1
        ? `Đang xử lý & lưu (0/${confirmedItems.length} trang)...`
        : 'Đang cắt viền, làm sạch nền và lưu trang...'
    );
    try {
      const docId = await ensureActiveDoc();
      const added = await finalizeCroppedItemsIntoDoc(docId, confirmedItems, (done, total) => {
        if (total > 1) {
          setSavingPreCropText(`Đang xử lý & lưu (${done}/${total} trang)...`);
        }
      });
      clearPendingCropItems();
      await Promise.all([refreshLibrary(), refreshActivePages(docId)]);
      showToast(`Đã lưu ${added.length} trang vào kho tài liệu.`, 'success');
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : 'Không thể lưu trang scan.', 'error');
    } finally {
      setSavingPreCrop(false);
      setSavingPreCropText('');
    }
  };

  const handleConfirmCameraCropped = async (item: PreparedCropItem) => {
    const docId = await ensureActiveDoc();
    await finalizeCroppedItemsIntoDoc(docId, [item]);
    await Promise.all([refreshLibrary(), refreshActivePages(docId)]);
  };

  const handleMovePage = async (idx: number, delta: -1 | 1) => {
    if (!activeDoc) return;
    const target = idx + delta;
    if (target < 0 || target >= pages.length) return;
    const nextOrder = pages.map((p) => p.id);
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(target, 0, moved);
    await reorderDocPages(activeDoc.id, nextOrder);
    await refreshActivePages(activeDoc.id);
  };

  const handleRotatePageQuick = async (pg: ScanPageRecord) => {
    try {
      const aspect = pg.width / Math.max(1, pg.height);
      await reprocessPage(pg, {
        rotation: ((pg.rotation || 0) + 1) % 4,
        marks: turnMarks((pg.marks as ScanMark[]) || [], aspect),
      });
      await refreshActivePages(pg.docId);
    } catch {
      showToast('Không thể xoay trang.', 'error');
    }
  };

  const handleDuplicatePage = async (pg: ScanPageRecord) => {
    await duplicateScanPage(pg);
    await Promise.all([refreshLibrary(), refreshActivePages(pg.docId)]);
    showToast('Đã nhân đôi trang.', 'info');
  };

  const handleDeleteSelected = async () => {
    if (!activeDoc || selectedIds.size === 0) return;
    const ids = [...selectedIds];
    await deleteScanPages(activeDoc.id, ids);
    setSelectedIds(new Set());
    setSelectMode(false);
    await Promise.all([refreshLibrary(), refreshActivePages(activeDoc.id)]);
    showToast(`Đã xóa ${ids.length} trang.`, 'info');
  };

  const handleCombineSelected = async () => {
    if (!activeDoc || selectedIds.size < 2 || selectedIds.size > 8) {
      showToast('Hãy chọn từ 2 đến 8 trang để ghép trên một tờ A4.', 'warning');
      return;
    }
    setIngesting(true);
    try {
      const ordered = pages.filter((p) => selectedIds.has(p.id)).map((p) => p.id);
      await combinePagesOnA4(activeDoc.id, ordered);
      setSelectedIds(new Set());
      setSelectMode(false);
      await Promise.all([refreshLibrary(), refreshActivePages(activeDoc.id)]);
      showToast('Đã ghép các trang đã chọn thành 1 tờ A4 mới.', 'success');
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : 'Không thể ghép trang.', 'error');
    } finally {
      setIngesting(false);
    }
  };

  const handleRotateSelected = async () => {
    if (!activeDoc || selectedIds.size === 0) return;
    setIngesting(true);
    try {
      for (const pg of pages) {
        if (!selectedIds.has(pg.id)) continue;
        const aspect = pg.width / Math.max(1, pg.height);
        await reprocessPage(pg, {
          rotation: ((pg.rotation || 0) + 1) % 4,
          marks: turnMarks((pg.marks as ScanMark[]) || [], aspect),
        });
      }
      await refreshActivePages(activeDoc.id);
      showToast(`Đã xoay ${selectedIds.size} trang.`, 'success');
    } finally {
      setIngesting(false);
    }
  };

  const handleApplyFilterToAll = async (
    filter: string,
    brightness: number,
    contrast: number
  ) => {
    if (!activeDoc) return;
    setIngesting(true);
    try {
      for (const pg of pages) {
        await reprocessPage(pg, { filter, brightness, contrast });
      }
      await refreshActivePages(activeDoc.id);
      showToast('Đã áp dụng bộ lọc cho toàn bộ các trang.', 'success');
    } finally {
      setIngesting(false);
    }
  };

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter((d) => {
      const inName = d.name.toLowerCase().includes(q);
      const inOcr = (allPagesIndex[d.id] || '').toLowerCase().includes(q);
      return inName || inOcr;
    });
  }, [docs, searchQuery, allPagesIndex]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      className="mx-auto max-w-6xl px-4 py-6 sm:px-6"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) {
          void handleAddFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden universal file picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.heic,.heif,.tif,.tiff,application/pdf,.svg"
        onChange={(e) => {
          if (e.target.files?.length) void handleAddFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Step guide bar */}
      <div className="mb-6 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">Scan tài liệu</h1>
          <p className="mt-1 text-sm text-ink-muted">
            1. Chụp hoặc chọn ảnh / PDF &rarr; 2. Tự cắt viền &amp; chỉnh lọc &rarr; 3. Xuất PDF, JPG, ZIP hoặc OCR.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Button
            variant="primary"
            onClick={() => setCameraOpen(true)}
            disabled={ingesting}
            className="w-full sm:order-4 sm:w-auto"
          >
            <Camera className="h-4 w-4" />
            Chụp tài liệu
          </Button>
          <Button
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={ingesting}
            className="w-full sm:order-3 sm:w-auto"
          >
            <Upload className="h-4 w-4" />
            Chọn ảnh / PDF
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleImportFromDrive()}
            disabled={ingesting}
            className="w-full sm:order-2 sm:w-auto"
          >
            <GoogleDriveLogo className="h-4 w-4 shrink-0" />
            Từ Google Drive
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPrefsOpen(true)}
            className="w-full sm:order-1 sm:w-auto"
          >
            <Sliders className="h-4 w-4" />
            Tùy chọn scan
          </Button>
        </div>
      </div>

      {dragOver && (
        <div className="mb-4 rounded-md border-2 border-dashed border-brand bg-brand-soft px-4 py-6 text-center text-sm font-medium text-brand-ink">
          Thả ảnh, TIFF, HEIC hoặc PDF vào đây để scan ngay
        </div>
      )}

      {ingesting && (
        <div className="mb-4 rounded-md border border-brand/30 bg-brand-soft px-4 py-3 text-sm font-medium text-brand-ink">
          {ingestStatus || 'Đang xử lý ảnh, nhận diện viền giấy và làm sạch nền...'}
        </div>
      )}

      {/* VIEW A: DOCUMENT LIBRARY */}
      {!activeDoc ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên tài liệu hoặc nội dung chữ OCR..."
                className="min-h-11 w-full rounded-md border border-line-strong bg-surface pr-3 pl-9 text-sm text-ink"
              />
            </div>
            <Button
              variant="secondary"
              onClick={async () => {
                const doc = await createScanDoc();
                await refreshLibrary();
                setActiveDocId(doc.id);
              }}
            >
              <FilePlus2 className="h-4 w-4" />
              Tạo bộ mới
            </Button>
          </div>

          {filteredDocs.length === 0 ? (
            <EmptyState
              icon={<FolderOpen className="h-9 w-9" />}
              title={searchQuery ? 'Không tìm thấy tài liệu phù hợp' : 'Chưa có tài liệu scan nào'}
              description="Chụp ảnh trang giấy bằng camera hoặc chọn ảnh/PDF từ thiết bị. Ảnh được xử lý hoàn toàn ngoại tuyến ngay trên máy."
              action={
                <>
                  <Button variant="primary" onClick={() => setCameraOpen(true)}>
                    <Camera className="h-4 w-4" />
                    Chụp tài liệu ngay
                  </Button>
                  <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="h-4 w-4" />
                    Chọn ảnh hoặc PDF
                  </Button>
                  <Button variant="secondary" onClick={() => void handleImportFromDrive()}>
                    <GoogleDriveLogo className="h-4 w-4 shrink-0" />
                    Từ Google Drive
                  </Button>
                </>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
              {filteredDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex min-w-0 flex-col justify-between overflow-hidden rounded-md border border-line bg-surface-raised p-3.5 transition-colors hover:border-line-strong sm:p-4"
                >
                  <button
                    type="button"
                    onClick={() => setActiveDocId(doc.id)}
                    className="flex min-w-0 cursor-pointer gap-3 text-left sm:gap-4"
                  >
                    <div className="w-20 shrink-0">
                      {doc.pageIds[0] ? (
                        <PageThumb pageId={doc.pageIds[0]} alt={doc.name} />
                      ) : (
                        <div className="flex aspect-[3/4] w-full items-center justify-center rounded border border-dashed border-line-strong bg-surface-subtle text-xs text-ink-muted">
                          Trống
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="line-clamp-2 text-sm font-semibold text-ink">{doc.name}</h2>
                      <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
                        {doc.pageIds.length} trang
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {new Date(doc.updatedAt).toLocaleString('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </button>

                  <div className="mt-4 flex items-center justify-end gap-1 border-t border-line pt-3">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRenamingDoc(doc);
                        setRenameText(doc.name);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Đổi tên
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger hover:bg-danger-soft hover:text-danger"
                      onClick={() => setDeletingDoc(doc)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* VIEW B: ACTIVE DOCUMENT WORKSPACE */
        <div className="space-y-5">
          {/* Document Header Bar */}
          <div className="flex flex-col gap-3 rounded-md border border-line bg-surface-subtle p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-3.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => setActiveDocId(null)}>
                <ArrowLeft className="h-4 w-4" />
                Tất cả bộ
              </Button>
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setRenamingDoc(activeDoc);
                    setRenameText(activeDoc.name);
                  }}
                  className="flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 rounded px-1.5 text-left hover:bg-surface"
                  title="Bấm để đổi tên tài liệu"
                >
                  <span className="truncate text-sm font-semibold text-ink sm:text-base">
                    {activeDoc.name}
                  </span>
                  <Pencil className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                </button>
                <span className="shrink-0 font-mono text-xs text-ink-muted tabular-nums">
                  ({pages.length} trang)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {docs.length > 1 && (
                <Button size="sm" variant="secondary" onClick={() => setMergeOpen(true)}>
                  <Merge className="h-4 w-4" />
                  Gộp bộ
                </Button>
              )}
              <Button
                size="sm"
                variant={selectMode ? 'primary' : 'secondary'}
                onClick={() => {
                  setSelectMode((v) => !v);
                  setSelectedIds(new Set());
                }}
              >
                <CheckSquare className="h-4 w-4" />
                {selectMode ? 'Hủy chọn' : 'Chọn nhiều'}
              </Button>
              <Button
                variant="primary"
                disabled={pages.length === 0}
                onClick={() => setExportOpen(true)}
                className="flex-1 sm:flex-none"
              >
                <Download className="h-4 w-4" />
                Xuất PDF / Ảnh
              </Button>
            </div>
          </div>

          {/* Multi-select batch toolbar */}
          {selectMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-brand/30 bg-brand-soft px-4 py-2.5">
              <span className="text-sm font-medium text-brand-ink tabular-nums">
                Đã chọn {selectedIds.size}/{pages.length} trang
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === pages.length
                        ? new Set()
                        : new Set(pages.map((p) => p.id))
                    )
                  }
                >
                  {selectedIds.size === pages.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={selectedIds.size === 0}
                  onClick={() => void handleRotateSelected()}
                >
                  <RotateCw className="h-4 w-4" />
                  Xoay
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={selectedIds.size < 2 || selectedIds.size > 8}
                  onClick={() => void handleCombineSelected()}
                >
                  <Layers className="h-4 w-4" />
                  Ghép vào 1 tờ A4
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={selectedIds.size === 0}
                  onClick={() => void handleDeleteSelected()}
                >
                  <Trash2 className="h-4 w-4" />
                  Xóa ({selectedIds.size})
                </Button>
              </div>
            </div>
          )}

          {/* Pages grid */}
          {pages.length === 0 ? (
            <EmptyState
              icon={<Camera className="h-8 w-8" />}
              title="Bộ tài liệu đang trống"
              description="Bấm Chụp tài liệu hoặc Chọn ảnh / PDF để thêm trang đầu tiên."
              action={
                <>
                  <Button variant="primary" onClick={() => setCameraOpen(true)}>
                    <Camera className="h-4 w-4" />
                    Chụp trang đầu tiên
                  </Button>
                  <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="h-4 w-4" />
                    Chọn từ máy
                  </Button>
                  <Button variant="secondary" onClick={() => void handleImportFromDrive()}>
                    <GoogleDriveLogo className="h-4 w-4 shrink-0" />
                    Từ Google Drive
                  </Button>
                </>
              }
            />
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {pages.map((pg, idx) => {
                const isSelected = selectedIds.has(pg.id);
                return (
                  <div
                    key={pg.id}
                    className={`flex min-w-0 flex-col overflow-hidden rounded-md border bg-surface-raised p-2 transition-colors sm:p-2.5 ${
                      isSelected ? 'border-brand ring-1 ring-brand' : 'border-line'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => (selectMode ? toggleSelect(pg.id) : setEditingPage(pg))}
                      className="relative block w-full cursor-pointer overflow-hidden rounded text-left"
                    >
                      <PageThumb pageId={pg.id} alt={`Trang ${idx + 1}`} />
                      <span className="absolute top-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white tabular-nums sm:top-2 sm:left-2 sm:px-2 sm:text-xs">
                        {idx + 1}
                      </span>
                      {(pg.blurry || pg.cornersConf < 0.85) && (
                        <span
                          title={
                            pg.blurry
                              ? 'Ảnh hơi mờ, nên kiểm tra lại'
                              : 'Viền giấy chưa chắc chắn, bấm để kiểm tra cắt viền'
                          }
                          className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 truncate rounded bg-warn px-1.5 py-0.5 text-[10px] font-medium text-white sm:top-2 sm:right-2 sm:bottom-auto sm:left-auto sm:text-[11px]"
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span className="truncate">{pg.blurry ? 'Hơi mờ' : 'Xem viền'}</span>
                        </span>
                      )}
                    </button>

                    <div className="mt-2 grid grid-cols-5 gap-0.5 border-t border-line pt-1.5 sm:mt-2.5 sm:pt-2">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMovePage(idx, -1)}
                        aria-label="Chuyển sang trái"
                        title="Chuyển sang trái"
                        className="flex h-10 w-full min-w-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-subtle hover:text-ink disabled:opacity-30"
                      >
                        <ArrowLeft className="h-4 w-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => void handleMovePage(idx, 1)}
                        aria-label="Chuyển sang phải"
                        title="Chuyển sang phải"
                        className="flex h-10 w-full min-w-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-subtle hover:text-ink disabled:opacity-30"
                      >
                        <ArrowRight className="h-4 w-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRotatePageQuick(pg)}
                        aria-label="Xoay 90 độ"
                        title="Xoay 90 độ"
                        className="flex h-10 w-full min-w-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-subtle hover:text-ink"
                      >
                        <RotateCw className="h-4 w-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicatePage(pg)}
                        aria-label="Nhân đôi trang"
                        title="Nhân đôi trang"
                        className="flex h-10 w-full min-w-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-subtle hover:text-ink"
                      >
                        <CopyPlus className="h-4 w-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteScanPages(activeDoc.id, [pg.id]);
                          await Promise.all([refreshLibrary(), refreshActivePages(activeDoc.id)]);
                        }}
                        aria-label="Xóa trang"
                        title="Xóa trang"
                        className="flex h-10 w-full min-w-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4 shrink-0" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onConfirmCropped={handleConfirmCameraCropped}
      />

      <PreScanCropModal
        open={pendingCropItems.length > 0}
        mode="files"
        items={pendingCropItems}
        saving={savingPreCrop}
        savingText={savingPreCropText}
        onCancel={clearPendingCropItems}
        onConfirmDone={handleConfirmPendingCrop}
      />

      <PageEditorModal
        page={editingPage}
        onClose={() => setEditingPage(null)}
        onSaved={(updated) => {
          setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          void refreshLibrary();
        }}
        onApplyFilterToAll={handleApplyFilterToAll}
      />

      <ExportModal
        open={exportOpen}
        doc={activeDoc}
        pages={pages}
        onClose={() => setExportOpen(false)}
      />

      {/* Rename doc modal */}
      <Modal
        open={Boolean(renamingDoc)}
        onClose={() => setRenamingDoc(null)}
        title="Đổi tên tài liệu"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRenamingDoc(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!renamingDoc || !renameText.trim()) return;
                await renameScanDoc(renamingDoc.id, renameText);
                setRenamingDoc(null);
                await refreshLibrary();
                showToast('Đã đổi tên tài liệu.', 'success');
              }}
            >
              Lưu tên mới
            </Button>
          </>
        }
      >
        <input
          type="text"
          value={renameText}
          onChange={(e) => setRenameText(e.target.value)}
          className="min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
          autoFocus
        />
      </Modal>

      {/* Merge modal */}
      <Modal
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        title="Gộp tài liệu khác vào bộ này"
        description="Toàn bộ trang của tài liệu được chọn sẽ được chuyển sang cuối bộ hiện tại."
        size="sm"
      >
        <div className="space-y-2">
          {docs
            .filter((d) => d.id !== activeDocId)
            .map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={async () => {
                  if (!activeDocId) return;
                  await mergeDocsIntoTarget(activeDocId, d.id);
                  setMergeOpen(false);
                  await Promise.all([refreshLibrary(), refreshActivePages(activeDocId)]);
                  showToast(`Đã gộp "${d.name}" vào tài liệu hiện tại.`, 'success');
                }}
                className="flex min-h-12 w-full cursor-pointer items-center justify-between rounded-md border border-line px-3.5 text-left text-sm hover:border-brand hover:bg-brand-soft/40"
              >
                <span className="truncate font-medium text-ink">{d.name}</span>
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {d.pageIds.length} trang
                </span>
              </button>
            ))}
        </div>
      </Modal>

      {/* Scan Preferences Modal */}
      <Modal
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        title="Tùy chọn Scan tài liệu"
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setPrefsOpen(false)}>
            Xong
          </Button>
        }
      >
        <div className="space-y-4">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
            <span className="text-sm text-ink">Tự động nhận diện &amp; cắt viền giấy</span>
            <input
              type="checkbox"
              checked={prefs.autoCrop}
              onChange={async (e) => {
                const next = await saveScanPrefs({ autoCrop: e.target.checked });
                setPrefs(next);
              }}
              className="h-5 w-5 accent-brand"
            />
          </label>

          <div>
            <label htmlFor="pref-quality" className="block text-sm font-medium text-ink">
              Độ sắc nét trang scan
            </label>
            <select
              id="pref-quality"
              value={prefs.maxSide}
              onChange={async (e) => {
                const next = await saveScanPrefs({
                  maxSide: Number(e.target.value) || 2600,
                });
                setPrefs(next);
              }}
              className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
            >
              <option value={1800}>Nhẹ &amp; nhanh (1800 px)</option>
              <option value={2600}>Rõ nét chuẩn A4 (2600 px — khuyên dùng)</option>
              <option value={3200}>Siêu nét cho chữ nhỏ / đề thi (3200 px)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-filter" className="block text-sm font-medium text-ink">
              Bộ lọc mặc định
            </label>
            <select
              id="pref-filter"
              value={prefs.defaultFilter}
              onChange={async (e) => {
                const next = await saveScanPrefs({
                  defaultFilter: e.target.value as '' | ScanFilterId,
                });
                setPrefs(next);
              }}
              className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
            >
              <option value="">Tự chọn theo loại tài liệu</option>
              {FILTERS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pref-ocr" className="block text-sm font-medium text-ink">
              Ngôn ngữ nhận dạng chữ (OCR)
            </label>
            <select
              id="pref-ocr"
              value={prefs.ocrLang}
              onChange={async (e) => {
                const next = await saveScanPrefs({ ocrLang: e.target.value as OcrLang });
                setPrefs(next);
              }}
              className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
            >
              <option value="vie+eng">Tiếng Việt + Tiếng Anh</option>
              <option value="vie">Chỉ Tiếng Việt</option>
              <option value="eng">Chỉ Tiếng Anh</option>
            </select>
          </div>

          <div className="border-t border-line pt-4">
            <p className="text-xs text-ink-muted">
              Xóa ảnh gốc độ phân giải cao (vẫn giữ nguyên bản đã xử lý và cắt gọn) để tiết kiệm bộ nhớ trình duyệt.
            </p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-2"
              onClick={async () => {
                const count = await dropOriginalBlobs();
                showToast(
                  count > 0
                    ? `Đã giải phóng ảnh gốc của ${count} trang.`
                    : 'Không còn ảnh gốc nào cần giải phóng.',
                  'info'
                );
              }}
            >
              <HardDrive className="h-4 w-4" />
              Giải phóng dung lượng ảnh gốc
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingDoc)}
        title="Xóa tài liệu scan"
        message={`Xóa vĩnh viễn "${deletingDoc?.name || ''}" cùng toàn bộ ${
          deletingDoc?.pageIds.length || 0
        } trang bên trong?`}
        confirmLabel="Xóa tài liệu"
        danger
        onConfirm={async () => {
          if (!deletingDoc) return;
          await deleteScanDoc(deletingDoc.id);
          if (activeDocId === deletingDoc.id) setActiveDocId(null);
          setDeletingDoc(null);
          await refreshLibrary();
          showToast('Đã xóa tài liệu.', 'info');
        }}
        onCancel={() => setDeletingDoc(null)}
      />
    </div>
  );
}
