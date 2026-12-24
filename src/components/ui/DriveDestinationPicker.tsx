import { useState } from 'react';
import { Folder, FolderPlus, RotateCcw } from 'lucide-react';
import { pickDriveFolder, type PickedDriveFolder } from '../../lib/google/driveApi';
import { useGoogleAuth } from '../../hooks/useGoogleAuth';
import { useToast } from '../../hooks/useToast';
import { Button } from './Button';

interface DriveDestinationPickerProps {
  accessToken: string | null;
  selectedFolder: PickedDriveFolder | null;
  onChangeFolder: (folder: PickedDriveFolder | null) => void;
  defaultLabel: string;
  newSubFolderName: string;
  onChangeNewSubFolderName: (name: string) => void;
  disabled?: boolean;
}

export function DriveDestinationPicker({
  accessToken,
  selectedFolder,
  onChangeFolder,
  defaultLabel,
  newSubFolderName,
  onChangeNewSubFolderName,
  disabled = false,
}: DriveDestinationPickerProps) {
  const { handleDriveError } = useGoogleAuth();
  const { showToast } = useToast();
  const [picking, setPicking] = useState(false);

  const handleChooseFolder = async () => {
    if (!accessToken) return;
    setPicking(true);
    try {
      const folder = await pickDriveFolder(accessToken, {
        title: 'Chọn thư mục lưu trên Google Drive',
      });
      if (folder) {
        onChangeFolder(folder);
      }
    } catch (err) {
      showToast(handleDriveError(err), 'error');
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="space-y-3 rounded-md border border-line bg-surface-subtle p-3.5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-muted uppercase">Thư mục lưu trên Google Drive</p>
          <div className="mt-1 flex items-center gap-2 text-sm font-medium text-ink">
            <Folder className="h-4 w-4 shrink-0 text-brand-ink" />
            <span className="truncate">
              {selectedFolder ? selectedFolder.name : defaultLabel}
            </span>
          </div>
          {!selectedFolder && (
            <p className="mt-0.5 text-xs text-ink-muted">
              Mặc định tạo tự động nếu chưa chọn thư mục riêng.
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled || picking || !accessToken}
            onClick={() => void handleChooseFolder()}
          >
            <Folder className="h-3.5 w-3.5" />
            {picking ? 'Đang mở...' : selectedFolder ? 'Đổi thư mục' : 'Chọn thư mục'}
          </Button>
          {selectedFolder && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || picking}
              onClick={() => onChangeFolder(null)}
              title="Quay về thư mục mặc định"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Mặc định
            </Button>
          )}
        </div>
      </div>

      <div className="border-t border-line pt-2.5">
        <label className="block">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
            <FolderPlus className="h-3.5 w-3.5 text-ink-muted" />
            Tạo thêm thư mục con bên trong (tùy chọn)
          </span>
          <input
            type="text"
            value={newSubFolderName}
            disabled={disabled}
            onChange={(e) => onChangeNewSubFolderName(e.target.value)}
            placeholder="VD: Lớp 9A - Giữa kì 1 (để trống nếu lưu trực tiếp)"
            className="mt-1.5 min-h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted"
          />
        </label>
      </div>
    </div>
  );
}
