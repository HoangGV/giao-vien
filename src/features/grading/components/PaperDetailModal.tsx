import { useEffect, useState, useRef } from 'react';
import {
  CheckCircle2,
  RefreshCw,
  Trash2,
  Plus,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../hooks/useToast';
import { hasAiKey } from '../../../lib/ai';
import * as C from '../core/core';
import * as S from '../core/sheet';
import type {
  ClassView,
  ExamRecord,
  GradingConfig,
  PaperRecord,
} from '../core/types';
import {
  attachExtraPageToPaper,
  getGradePhoto,
  nextExtraSheetNumber,
  scanPhotoFile,
} from '../services/gradingStore';

interface PaperDetailModalProps {
  open: boolean;
  onClose: () => void;
  paper: PaperRecord | null;
  exam: ExamRecord;
  cls: ClassView | null;
  cfg: GradingConfig;
  onUpdatePaper: (next: PaperRecord) => Promise<void>;
  onRegradeEssay: (paper: PaperRecord) => Promise<void>;
  onDeletePaper: (paper: PaperRecord) => Promise<void>;
}

export function PaperDetailModal({
  open,
  onClose,
  paper,
  exam,
  cls,
  cfg,
  onUpdatePaper,
  onRegradeEssay,
  onDeletePaper,
}: PaperDetailModalProps) {
  const { showToast } = useToast();
  const [pageIdx, setPageIdx] = useState(0);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [addingPage, setAddingPage] = useState(false);
  const extraFileRef = useRef<HTMLInputElement>(null);

  const pages = paper
    ? [
        ...(paper.loose ? [] : [{ id: `${paper.id}_f`, n: 0, label: 'Mặt trước', side: 'front' as const }]),
        ...C.pagesOf(paper).map((g) => ({
          id: `${paper.id}_b${g.n}`,
          n: g.n,
          label: g.name,
          side: g.side,
        })),
      ]
    : [];

  const activePage = pages[Math.min(pageIdx, Math.max(0, pages.length - 1))] || null;

  useEffect(() => {
    setPageIdx(0);
  }, [paper?.id]);

  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    if (!open || !activePage) {
      setPhotoUrl(null);
      return;
    }
    getGradePhoto(activePage.id).then((blob) => {
      if (!alive) return;
      if (blob) {
        url = URL.createObjectURL(blob);
        setPhotoUrl(url);
      } else {
        setPhotoUrl(null);
      }
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [open, activePage?.id]);

  if (!paper) return null;

  const effExam = paper.loose ? C.looseExam(exam) : exam;
  const g = C.grade(paper, effExam, cls);
  const rubric = g.key ? C.rubricOf(effExam, g.code) : [];
  const nx = g.key ? C.nhanXet(paper, effExam, g) : { tot: '', ren: '' };

  async function patchPaper(updater: (p: PaperRecord) => PaperRecord) {
    if (!paper) return;
    const next = updater(structuredClone(paper));
    await onUpdatePaper(next);
  }

  async function toggleTnOverride(q: number, optIdx: number) {
    await patchPaper((p) => {
      p.ov = p.ov || {};
      p.ok = p.ok || {};
      const curVal = p.ov[`tn:${q}`] !== undefined ? p.ov[`tn:${q}`] : p.tn[q]?.v ?? -1;
      p.ov[`tn:${q}`] = curVal === optIdx ? -1 : optIdx;
      p.ok[`tn:${q}`] = true;
      return p;
    });
  }

  async function toggleDsOverride(q: number, y: number, optIdx: number) {
    await patchPaper((p) => {
      p.ov = p.ov || {};
      p.ok = p.ok || {};
      const curVal = p.ov[`ds:${q}:${y}`] !== undefined ? p.ov[`ds:${q}:${y}`] : p.ds[q]?.[y]?.v ?? -1;
      p.ov[`ds:${q}:${y}`] = curVal === optIdx ? -1 : optIdx;
      p.ok[`ds:${q}:${y}`] = true;
      return p;
    });
  }

  async function setEssayPoint(pointId: string, val: number) {
    await patchPaper((p) => {
      p.ov = p.ov || {};
      p.ov[`y:${pointId}`] = val;
      return p;
    });
  }

  async function markAllIssuesChecked() {
    await patchPaper((p) => {
      p.ok = p.ok || {};
      g.issues.forEach((iss) => {
        if (!iss.hard) p.ok![iss.k] = true;
      });
      return p;
    });
    showToast('Đã đánh dấu đã kiểm tra các mục nghi ngờ.', 'success');
  }

  async function handleAddExtraPage(files: FileList | null) {
    if (!files || !files.length || !paper) return;
    setAddingPage(true);
    try {
      const file = files[0];
      const { result, warpedBlob } = await scanPhotoFile(file, {
        full: cfg.full,
        faint: cfg.faint,
      });
      if (result.ok && warpedBlob && result.side !== 'front') {
        const info =
          result.side === 'back'
            ? { k: 'b' as const }
            : result.side === 'x1'
              ? { k: 'x1' as const, to: result.to || nextExtraSheetNumber(paper), sbd: result.sbd?.s }
              : { k: 'x2' as const, to: nextExtraSheetNumber(paper) };
        const updated = await attachExtraPageToPaper(paper, info, warpedBlob, (result.sharp ?? 100) < 60);
        await onUpdatePaper(updated);
        showToast('Đã thêm trang vào bài làm của học sinh.', 'success');
      } else {
        // Store raw image as loose extra page if not standard back/x1/x2
        const updated = await attachExtraPageToPaper(paper, { k: 'l' }, file, false);
        await onUpdatePaper(updated);
        showToast('Đã đính kèm thêm trang ảnh bài làm.', 'success');
      }
    } catch (err) {
      showToast((err as Error)?.message || 'Không thêm được trang ảnh.', 'error');
    } finally {
      setAddingPage(false);
      if (extraFileRef.current) extraFileRef.current.value = '';
    }
  }

  // Error boxes on active page for SVG overlay
  const errorBoxes =
    paper.tl?.st === 'done' && paper.tl.cau && activePage
      ? paper.tl.cau.flatMap((c) =>
          (c.loi || [])
            .filter((l) => l.n === activePage.n && l.w && l.h)
            .map((l) => ({
              x: l.x || 0,
              y: l.y || 0,
              w: l.w || 0,
              h: l.h || 0,
              ly: l.ly,
            }))
        )
      : [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        g.student
          ? `${g.student.name} — SBD ${g.student.sbd}`
          : paper.loose
            ? 'Bài chấm thử tự luận'
            : `Phiếu SBD ${paper.sbd?.s || '?'}`
      }
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              await onDeletePaper(paper);
              onClose();
            }}
          >
            <Trash2 className="w-4 h-4" />
            Xóa bài này
          </Button>
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {g.issues.some((i) => !i.hard) && (
              <Button variant="secondary" size="sm" onClick={markAllIssuesChecked}>
                <CheckCircle2 className="w-4 h-4" />
                Đã kiểm tra
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={onClose}>
              Đóng
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Sheet image with OMR & Essay SVG overlay */}
        <div className="lg:col-span-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {pages.map((pg, idx) => (
                <button
                  key={pg.id}
                  type="button"
                  onClick={() => setPageIdx(idx)}
                  className={`min-h-[36px] px-2.5 text-xs font-medium border rounded-[var(--radius-sm)] ${
                    idx === pageIdx
                      ? 'bg-[var(--color-brand)] text-white border-[var(--color-brand)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-fg)]'
                  }`}
                >
                  {pg.label}
                </button>
              ))}
            </div>
            <div>
              <input
                ref={extraFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleAddExtraPage(e.target.files)}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => extraFileRef.current?.click()}
                disabled={addingPage}
              >
                <Plus className="w-4 h-4" />
                {addingPage ? 'Đang xử lý...' : 'Thêm trang'}
              </Button>
            </div>
          </div>

          <div className="relative border border-[var(--color-border)] bg-[var(--color-surface-subtle)] rounded-[var(--radius-sm)] overflow-hidden">
            {photoUrl ? (
              <div className="relative w-full">
                <img src={photoUrl} alt="Ảnh phiếu làm bài" className="w-full h-auto block" />
                {!paper.loose && (
                  <svg
                    viewBox={`0 0 ${S.W} ${S.H}`}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    {/* OMR bubble overlays on front page */}
                    {activePage?.side === 'front' && g.key && (
                      <>
                        {g.tn.map((item, q) => {
                          const keyIdx = C.LETTER.indexOf(item.key as (typeof C.LETTER)[number]);
                          return (
                            <g key={`tn-${q}`}>
                              {item.v >= 0 && (
                                <circle
                                  cx={S.tn(q, item.v).x}
                                  cy={S.tn(q, item.v).y}
                                  r={9.5}
                                  fill="none"
                                  stroke={item.good ? '#16a34a' : '#dc2626'}
                                  strokeWidth={2.5}
                                />
                              )}
                              {!item.good && keyIdx >= 0 && (
                                <circle
                                  cx={S.tn(q, keyIdx).x}
                                  cy={S.tn(q, keyIdx).y}
                                  r={8.5}
                                  fill="none"
                                  stroke="#d97706"
                                  strokeWidth={2}
                                  strokeDasharray="3 2"
                                />
                              )}
                            </g>
                          );
                        })}
                        {g.ds.map((row, q) =>
                          row.map((item, y) => {
                            const keyIdx = C.DS.indexOf(item.key as (typeof C.DS)[number]);
                            return (
                              <g key={`ds-${q}-${y}`}>
                                {item.v >= 0 && (
                                  <circle
                                    cx={S.ds(q, y, item.v).x}
                                    cy={S.ds(q, y, item.v).y}
                                    r={9.5}
                                    fill="none"
                                    stroke={item.good ? '#16a34a' : '#dc2626'}
                                    strokeWidth={2.5}
                                  />
                                )}
                                {!item.good && keyIdx >= 0 && (
                                  <circle
                                    cx={S.ds(q, y, keyIdx).x}
                                    cy={S.ds(q, y, keyIdx).y}
                                    r={8.5}
                                    fill="none"
                                    stroke="#d97706"
                                    strokeWidth={2}
                                    strokeDasharray="3 2"
                                  />
                                )}
                              </g>
                            );
                          })
                        )}
                      </>
                    )}
                    {/* Essay error ovals */}
                    {errorBoxes.map((b, idx) => (
                      <g key={`err-${idx}`}>
                        <rect
                          x={b.x}
                          y={b.y}
                          width={b.w}
                          height={b.h}
                          rx={Math.min(12, b.h / 2)}
                          fill="none"
                          stroke="#dc2626"
                          strokeWidth={2.6}
                        />
                        <circle cx={b.x} cy={b.y} r={9} fill="#dc2626" />
                        <text
                          x={b.x}
                          y={b.y + 4}
                          textAnchor="middle"
                          fill="#fff"
                          fontSize="12"
                          fontWeight="bold"
                        >
                          {idx + 1}
                        </text>
                      </g>
                    ))}
                  </svg>
                )}
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-[var(--color-muted)]">
                Không có ảnh phiếu trên thiết bị này.
              </div>
            )}
          </div>
        </div>

        {/* Right: Controls & Detailed Scoring */}
        <div className="lg:col-span-6 space-y-4">
          {/* Score summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border border-[var(--color-border)] p-3 rounded-[var(--radius-sm)]">
            <div>
              <div className="text-xs text-[var(--color-muted)]">Tổng điểm</div>
              <div className="text-xl font-bold tabular-nums text-[var(--color-brand-ink)]">
                {g.total != null ? C.fmt(g.total) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--color-muted)]">Phần I</div>
              <div className="text-base font-semibold tabular-nums">
                {g.tnP != null ? C.fmt(g.tnP) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--color-muted)]">Phần II</div>
              <div className="text-base font-semibold tabular-nums">
                {g.dsP != null ? C.fmt(g.dsP) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--color-muted)]">Phần III</div>
              <div className="text-base font-semibold tabular-nums">
                {g.tlP != null ? C.fmt(g.tlP) : g.hasTL ? 'Chờ' : '—'}
              </div>
            </div>
          </div>

          {/* Issues */}
          {g.issues.length > 0 && (
            <div className="border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-[var(--radius-sm)] space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Mục cần giáo viên kiểm tra ({g.issues.length})
              </div>
              <ul className="list-disc pl-5 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
                {g.issues.map((iss) => (
                  <li key={iss.k}>{iss.label}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Student & Exam Code selectors */}
          {!paper.loose && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {cls && cls.students.length > 0 ? (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--color-muted)]">Học sinh (SBD: {paper.sbd?.s || '?'})</span>
                  <select
                    value={g.student?.id || ''}
                    onChange={(e) =>
                      patchPaper((p) => {
                        p.student = e.target.value || undefined;
                        p.ok = { ...(p.ok || {}), sbd: true };
                        return p;
                      })
                    }
                    className="w-full min-h-[40px] px-2.5 text-sm border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                  >
                    <option value="">— Chưa gán học sinh —</option>
                    {cls.students.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.sbd} · {st.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--color-muted)]">Số báo danh</span>
                  <input
                    type="text"
                    value={paper.sbd?.s || ''}
                    onChange={(e) =>
                      patchPaper((p) => {
                        p.sbd = { s: e.target.value, f: '' };
                        return p;
                      })
                    }
                    className="w-full min-h-[40px] px-2.5 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--color-muted)]">Mã đề (OMR đọc: {paper.made?.s || '?'})</span>
                <select
                  value={g.code || ''}
                  onChange={(e) =>
                    patchPaper((p) => {
                      p.code = e.target.value;
                      p.ok = { ...(p.ok || {}), made: true };
                      if (p.tl?.st === 'hold') p.tl = { st: 'pending' };
                      return p;
                    })
                  }
                  className="w-full min-h-[40px] px-2.5 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                >
                  <option value="">— Chọn mã đề —</option>
                  {exam.codes.map((c) => (
                    <option key={c.code} value={c.code}>
                      Mã đề {c.code}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* Loose paper teacher comparison score */}
          {paper.loose && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--color-muted)]">
                Điểm giáo viên tự chấm (để so sánh với AI)
              </span>
              <input
                type="number"
                step={cfg.step}
                min={0}
                value={paper.gv ?? ''}
                onChange={(e) =>
                  patchPaper((p) => {
                    p.gv = e.target.value === '' ? null : Number(e.target.value);
                    return p;
                  })
                }
                placeholder="Nhập điểm giáo viên đã chấm..."
                className="w-full sm:w-48 min-h-[40px] px-2.5 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
            </label>
          )}

          {/* Part I TN interactive override */}
          {!paper.loose && exam.nTN > 0 && g.key && (
            <div className="space-y-2">
              <div className="text-sm font-semibold">
                Phần I: Trắc nghiệm ({g.tnOK}/{exam.nTN} câu đúng · {C.fmt(g.tnP)} đ)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {g.tn.map((item, q) => (
                  <div
                    key={q}
                    className={`flex min-w-0 items-center justify-between gap-2 px-2.5 py-1.5 border rounded-[var(--radius-sm)] text-xs ${
                      item.good
                        ? 'border-[var(--color-border)]'
                        : 'border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-red-950/20'
                    }`}
                  >
                    <span className="tabular-nums font-medium shrink-0">
                      Câu {q + 1} <span className="text-[var(--color-muted)]">({item.key})</span>
                    </span>
                    <div className="flex gap-1 shrink-0">
                      {C.LETTER.map((lt, idx) => (
                        <button
                          key={lt}
                          type="button"
                          onClick={() => toggleTnOverride(q, idx)}
                          className={`w-8 h-8 sm:w-7 sm:h-7 text-xs font-semibold rounded-sm ${
                            item.v === idx
                              ? item.good
                                ? 'bg-emerald-600 text-white'
                                : 'bg-red-600 text-white'
                              : 'hover:bg-[var(--color-surface-subtle)] text-[var(--color-muted)]'
                          }`}
                        >
                          {lt}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Part II DS interactive override */}
          {!paper.loose && exam.nDS > 0 && g.key && (
            <div className="space-y-2">
              <div className="text-sm font-semibold">
                Phần II: Đúng/Sai ({g.dsOK}/{exam.nDS * 4} ý đúng · {C.fmt(g.dsP)} đ)
              </div>
              <div className="space-y-1.5">
                {g.ds.map((row, q) => (
                  <div
                    key={q}
                    className="flex flex-wrap items-center gap-2 border border-[var(--color-border)] p-2 rounded-[var(--radius-sm)] text-xs"
                  >
                    <span className="font-semibold w-12">Câu {q + 1}</span>
                    {row.map((item, y) => (
                      <div key={y} className="inline-flex items-center gap-1 mr-2">
                        <span className="text-[var(--color-muted)]">
                          {'abcd'[y]}({item.key}):
                        </span>
                        {C.DS.map((opt, idx) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => toggleDsOverride(q, y, idx)}
                            className={`w-6 h-6 text-[11px] font-semibold rounded-sm border ${
                              item.v === idx
                                ? item.good
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-red-600 text-white border-red-600'
                                : 'border-[var(--color-border)] text-[var(--color-muted)]'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Part III Essay AI Grading */}
          {rubric.length > 0 && (
            <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold">
                  Phần III: Tự luận{' '}
                  {g.tlP != null ? `(${C.fmt(g.tlP)}/${C.fmt(g.tlMax)} đ)` : ''}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={paper.tl?.st === 'running'}
                  onClick={() => {
                    if (!hasAiKey()) {
                      showToast('Chưa nhập khóa API AI trong mục Cài đặt.', 'error');
                      return;
                    }
                    onRegradeEssay(paper);
                  }}
                >
                  {paper.tl?.st === 'running' ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      AI đang chấm...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      {paper.tl?.st === 'done' ? 'Chấm lại tự luận' : 'Chấm tự luận bằng AI'}
                    </>
                  )}
                </Button>
              </div>

              {paper.tl?.st === 'error' && (
                <div className="text-xs text-red-600 dark:text-red-400">
                  Lỗi chấm tự luận: {paper.tl.err}
                </div>
              )}

              {paper.tl?.st === 'done' && paper.tl.cau && (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {paper.tl.cau.map((c) => {
                    const rbQ = rubric.find((r) => r.so === c.so);
                    return (
                      <div
                        key={c.so}
                        className="border border-[var(--color-border)] p-2.5 rounded-[var(--radius-sm)] space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-sm font-semibold">
                          <span>Câu {c.so}</span>
                          {!c.lam && (
                            <span className="text-xs font-normal text-[var(--color-muted)]">
                              Không làm
                            </span>
                          )}
                        </div>
                        {c.chep && (
                          <div className="text-xs text-[var(--color-muted)] bg-[var(--color-surface-subtle)] p-2 rounded-sm whitespace-pre-wrap">
                            {c.chep}
                          </div>
                        )}
                        {c.y.map((pt) => {
                          const desc = rbQ?.y.find((ry) => ry.id === pt.id)?.mota || '';
                          const curVal = C.tlPoint(paper, pt);
                          return (
                            <div
                              key={pt.id}
                              className="flex items-start justify-between gap-2 text-xs pt-1 border-t border-[var(--color-border)]/60"
                            >
                              <div className="min-w-0 space-y-0.5">
                                {desc && <div className="font-medium text-[var(--color-fg)]">{desc}</div>}
                                {pt.ly && <div className="text-[var(--color-muted)]">{pt.ly}</div>}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <input
                                  type="number"
                                  step={cfg.step}
                                  min={0}
                                  max={pt.max}
                                  value={curVal}
                                  onChange={(e) =>
                                    setEssayPoint(
                                      pt.id,
                                      Math.max(0, Math.min(pt.max, Number(e.target.value) || 0))
                                    )
                                  }
                                  className="w-16 min-h-[32px] px-1.5 text-right tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-sm"
                                />
                                <span className="text-[var(--color-muted)] tabular-nums">
                                  /{C.fmt(pt.max)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Feedback summary */}
          {(nx.tot || nx.ren) && (
            <div className="border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 rounded-[var(--radius-sm)] text-xs space-y-1">
              {nx.tot && (
                <p>
                  <strong>Nhận xét:</strong> {nx.tot}
                </p>
              )}
              {nx.ren && (
                <p>
                  <strong>Lời khuyên:</strong> {nx.ren}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
