import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  createId,
  deleteClass,
  listClasses,
  saveClass,
  type ClassRecord,
  type StudentRecord,
} from '../../lib/storage/db';
import {
  downloadStudentTemplateCsv,
  downloadStudentTemplateXlsx,
  parseStudentsFromFile,
  parseStudentsFromText,
} from './studentImport';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { useToast } from '../../hooks/useToast';

interface ClassManagerProps {
  onClassesChange?: (classes: ClassRecord[]) => void;
  compact?: boolean;
}

function defaultSchoolYear(): string {
  const now = new Date();
  const y = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${y + 1}`;
}

export function ClassManager({ onClassesChange, compact = false }: ClassManagerProps) {
  const { showToast } = useToast();
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ClassRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleting, setDeleting] = useState<ClassRecord | null>(null);

  // Modal form state
  const [className, setClassName] = useState('');
  const [schoolYear, setSchoolYear] = useState(defaultSchoolYear);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [newSbd, setNewSbd] = useState('');
  const [newName, setNewName] = useState('');
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      const list = await listClasses();
      setClasses(list);
      onClassesChange?.(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setClassName('');
    setSchoolYear(defaultSchoolYear());
    setStudents([]);
    setNewSbd('01');
    setNewName('');
    setPasteMode(false);
    setPasteText('');
    setModalOpen(true);
  };

  const openEdit = (cls: ClassRecord) => {
    setEditing(cls);
    setClassName(cls.name);
    setSchoolYear(cls.schoolYear || defaultSchoolYear());
    setStudents([...cls.students]);
    setNewSbd(String(cls.students.length + 1).padStart(2, '0'));
    setNewName('');
    setPasteMode(false);
    setPasteText('');
    setModalOpen(true);
  };

  const handleAddSingleStudent = () => {
    const trimmedName = newName.trim();
    if (!trimmedName) return;
    const sbd = newSbd.trim() || String(students.length + 1).padStart(2, '0');
    const next = [...students, { sbd, name: trimmedName }];
    setStudents(next);
    setNewName('');
    setNewSbd(String(next.length + 1).padStart(2, '0'));
  };

  const handleApplyPaste = () => {
    const parsed = parseStudentsFromText(pasteText);
    if (!parsed.length) {
      showToast('Không tìm thấy tên học sinh hợp lệ trong nội dung dán.', 'warning');
      return;
    }
    setStudents((prev) => [...prev, ...parsed]);
    setPasteText('');
    setPasteMode(false);
    showToast(`Đã thêm ${parsed.length} học sinh từ văn bản.`, 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseStudentsFromFile(file);
      if (!parsed.length) {
        showToast('Không đọc được danh sách học sinh từ tệp này.', 'warning');
        return;
      }
      setStudents(parsed);
      showToast(`Đã nhập ${parsed.length} học sinh từ ${file.name}.`, 'success');
    } catch {
      showToast('Không thể đọc tệp danh sách lớp. Vui lòng kiểm tra lại định dạng.', 'error');
    }
  };

  const handleSave = async () => {
    const trimmed = className.trim();
    if (!trimmed) {
      showToast('Vui lòng nhập tên lớp (ví dụ: 8A1).', 'warning');
      return;
    }
    const cleanStudents = students
      .map((s, idx) => ({
        sbd: s.sbd.trim() || String(idx + 1).padStart(2, '0'),
        name: s.name.trim(),
      }))
      .filter((s) => s.name.length > 0);

    const record: ClassRecord = {
      id: editing?.id || createId('cls'),
      name: trimmed,
      schoolYear: schoolYear.trim() || defaultSchoolYear(),
      students: cleanStudents,
      updatedAt: Date.now(),
    };

    await saveClass(record);
    setModalOpen(false);
    await refresh();
    showToast(
      editing ? `Đã cập nhật lớp ${record.name}.` : `Đã tạo lớp ${record.name}.`,
      'success'
    );
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    await deleteClass(deleting.id);
    const name = deleting.name;
    setDeleting(null);
    await refresh();
    showToast(`Đã xóa lớp ${name}.`, 'info');
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className={compact ? 'text-base font-semibold text-ink' : 'text-lg font-semibold text-ink'}>
            Danh sách lớp dùng chung
          </h3>
          <p className="mt-0.5 text-sm text-ink-muted">
            Dùng chung cho Chấm phiếu trắc nghiệm và các công cụ lớp học khác.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={downloadStudentTemplateXlsx}>
            <Download className="h-4 w-4" />
            Tải mẫu Excel
          </Button>
          <Button variant="secondary" size="sm" onClick={downloadStudentTemplateCsv}>
            <FileSpreadsheet className="h-4 w-4" />
            Mẫu CSV
          </Button>
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Thêm lớp
          </Button>
        </div>
      </div>

      <div className="mt-4">
        {loading ? (
          <div className="h-24 animate-pulse rounded-md border border-line bg-surface-subtle" />
        ) : classes.length === 0 ? (
          <EmptyState
            icon={<Users className="h-8 w-8" />}
            title="Chưa có lớp học nào"
            description="Thêm lớp học và nhập danh sách học sinh từ Excel, CSV hoặc gõ trực tiếp để chấm bài và xuất bảng điểm nhanh hơn."
            action={
              <Button variant="primary" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Tạo lớp đầu tiên
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-md border border-line bg-surface">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted uppercase">
                  <th className="px-3 py-2.5 sm:px-4 sm:py-3">Lớp</th>
                  <th className="hidden px-4 py-3 sm:table-cell">Năm học</th>
                  <th className="px-2.5 py-2.5 text-right sm:px-4 sm:py-3">Sĩ số</th>
                  <th className="px-2.5 py-2.5 text-right sm:px-4 sm:py-3">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {classes.map((cls) => (
                  <tr key={cls.id} className="hover:bg-surface-subtle/60">
                    <td className="px-3 py-2.5 font-medium text-ink sm:px-4 sm:py-3">
                      <div className="truncate">{cls.name}</div>
                      {cls.schoolYear && (
                        <div className="mt-0.5 font-mono text-[11px] font-normal text-ink-muted tabular-nums sm:hidden">
                          {cls.schoolYear}
                        </div>
                      )}
                    </td>
                    <td className="hidden px-4 py-3 font-mono text-xs text-ink-secondary tabular-nums sm:table-cell">
                      {cls.schoolYear || '—'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-mono text-xs text-ink-secondary tabular-nums sm:px-4 sm:py-3 sm:text-sm">
                      {cls.students.length} HS
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right sm:px-4 sm:py-3">
                      <div className="inline-flex items-center gap-0.5 sm:gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(cls)}
                          aria-label={`Sửa lớp ${cls.name}`}
                          className="px-2 sm:px-3"
                        >
                          <Pencil className="h-4 w-4" />
                          <span className="hidden sm:inline">Sửa</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleting(cls)}
                          aria-label={`Xóa lớp ${cls.name}`}
                          className="px-2 text-danger hover:bg-danger-soft hover:text-danger sm:px-3"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Class Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Chỉnh sửa lớp ${editing.name}` : 'Thêm lớp học mới'}
        description="Nhập thông tin lớp và danh sách học sinh (có thể nhập từng em, dán danh sách hoặc tải tệp Excel/CSV/Word)."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button variant="primary" onClick={() => void handleSave()}>
              Lưu lớp học
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="cls-name" className="block text-sm font-medium text-ink">
              Tên lớp <span className="text-danger">*</span>
            </label>
            <input
              id="cls-name"
              type="text"
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              placeholder="Ví dụ: 8A1, 10A2..."
              className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted"
            />
          </div>
          <div>
            <label htmlFor="cls-year" className="block text-sm font-medium text-ink">
              Năm học
            </label>
            <input
              id="cls-year"
              type="text"
              value={schoolYear}
              onChange={(e) => setSchoolYear(e.target.value)}
              placeholder="Ví dụ: 2025-2026"
              className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted"
            />
          </div>
        </div>

        {/* Import toolbar */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <p className="text-sm font-semibold text-ink tabular-nums">
            Danh sách học sinh ({students.length})
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,.txt,.docx"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              Nhập Excel / CSV / Word
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPasteMode((prev) => !prev)}
            >
              {pasteMode ? 'Ẩn khung dán' : 'Dán danh sách'}
            </Button>
          </div>
        </div>

        {pasteMode && (
          <div className="mt-3 rounded-md border border-line bg-surface-subtle p-3">
            <label htmlFor="paste-students" className="block text-xs font-medium text-ink-secondary">
              Mỗi dòng một học sinh (dạng &quot;01 Nguyễn Văn An&quot; hoặc chỉ họ tên):
            </label>
            <textarea
              id="paste-students"
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'01 Nguyễn Minh Anh\n02 Trần Gia Bảo\n03 Lê Thảo Chi'}
              className="mt-2 w-full rounded-md border border-line-strong bg-surface p-2.5 text-sm text-ink"
            />
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={() => setPasteMode(false)}>
                Đóng
              </Button>
              <Button size="sm" variant="primary" onClick={handleApplyPaste}>
                Thêm vào danh sách
              </Button>
            </div>
          </div>
        )}

        {/* Quick add single student */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={newSbd}
            onChange={(e) => setNewSbd(e.target.value)}
            placeholder="SBD"
            aria-label="Số báo danh"
            className="min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 font-mono text-sm text-ink sm:w-24"
          />
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSingleStudent();
              }
            }}
            placeholder="Họ và tên học sinh..."
            aria-label="Họ và tên học sinh"
            className="min-h-11 flex-1 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
          />
          <Button variant="secondary" onClick={handleAddSingleStudent}>
            <UserPlus className="h-4 w-4" />
            Thêm HS
          </Button>
        </div>

        {/* Editable student table */}
        {students.length > 0 && (
          <div className="mt-3 max-h-64 overflow-y-auto rounded-md border border-line">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 bg-surface-subtle text-xs font-semibold text-ink-muted uppercase">
                <tr className="border-b border-line">
                  <th className="w-24 px-3 py-2">SBD</th>
                  <th className="px-3 py-2">Họ và tên</th>
                  <th className="w-14 px-2 py-2 text-right">Xóa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {students.map((st, idx) => (
                  <tr key={`${idx}-${st.sbd}`}>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={st.sbd}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStudents((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, sbd: val } : item))
                          );
                        }}
                        aria-label={`SBD dòng ${idx + 1}`}
                        className="min-h-9 w-full rounded border border-transparent px-2 font-mono text-xs text-ink hover:border-line-strong focus:border-brand"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={st.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStudents((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, name: val } : item))
                          );
                        }}
                        aria-label={`Họ tên dòng ${idx + 1}`}
                        className="min-h-9 w-full rounded border border-transparent px-2 text-sm text-ink hover:border-line-strong focus:border-brand"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => setStudents((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Xóa ${st.name}`}
                        className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Xóa lớp học"
        message={`Bạn có chắc muốn xóa lớp "${deleting?.name || ''}"? Các đề thi đã chấm trước đó vẫn giữ nguyên điểm đã lưu.`}
        confirmLabel="Xóa lớp"
        danger
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
