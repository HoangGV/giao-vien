import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Info,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  clearAiKey,
  DEFAULT_AI_MODELS,
  fetchGeminiModels,
  getAiConfig,
  saveAiConfig,
  SUGGESTED_CLAUDE_MODELS,
  SUGGESTED_GEMINI_MODELS,
  testAiConnection,
  type AiError,
  type AiProvider,
} from '../../lib/ai';
import {
  exportBackupJson,
  getStorageSummary,
  importBackupJson,
  wipeAllData,
} from '../../lib/storage/db';
import { OPEN_SOURCE_LICENSES, SITE_CONFIG } from '../../config/site';
import { useTheme } from '../../hooks/useTheme';
import { useToast } from '../../hooks/useToast';
import {
  GoogleDriveLogo,
  GoogleSignInButton,
  useGoogleAuth,
} from '../../hooks/useGoogleAuth';
import {
  downloadDriveFileAsFile,
  pickDriveFiles,
  resolveUploadFolder,
  uploadBlobToDrive,
} from '../../lib/google/driveApi';
import { usePwa } from '../../components/pwa/PwaProvider';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Modal } from '../../components/ui/Modal';
import { DriveDestinationPicker } from '../../components/ui/DriveDestinationPicker';
import { ClassManager } from '../classes/ClassManager';

function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'Chưa xác định';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const {
    user: googleUser,
    accessToken,
    isDriveConnected,
    isSigningIn,
    authError,
    lastDriveFolder,
    setLastDriveFolder,
    signIn: signInGoogle,
    signOut: signOutGoogle,
    openConnectModal,
    handleDriveError,
  } = useGoogleAuth();
  const { canInstall, isStandalone, isIosSafari, needRefresh, promptInstall, checkForUpdate, applyUpdate } =
    usePwa();

  // AI settings state
  const initialAi = getAiConfig();
  const [provider, setProvider] = useState<AiProvider>(initialAi.provider);
  const [apiKey, setApiKey] = useState(initialAi.key);
  const [model, setModel] = useState(initialAi.model);
  const [showKey, setShowKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [geminiModels, setGeminiModels] = useState<string[]>(SUGGESTED_GEMINI_MODELS);
  const [aiStatusMsg, setAiStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Data state
  const [summary, setSummary] = useState<{
    classes: number;
    exams: number;
    papers: number;
    scanDocs: number;
    scanPages: number;
    usageBytes: number | null;
  } | null>(null);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [backupStep, setBackupStep] = useState<'choose' | 'drive'>('choose');
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [driveBackupToken, setDriveBackupToken] = useState<string | null>(null);
  const [driveBackupSubFolder, setDriveBackupSubFolder] = useState('');
  const [driveBackupBusy, setDriveBackupBusy] = useState(false);
  const [driveRestoreBusy, setDriveRestoreBusy] = useState(false);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<{
    name: string;
    text: string;
  } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const loadSummary = async () => {
    const s = await getStorageSummary();
    setSummary(s);
  };

  useEffect(() => {
    void loadSummary();
  }, []);

  const handleProviderChange = (nextProvider: AiProvider) => {
    setProvider(nextProvider);
    const nextModel = DEFAULT_AI_MODELS[nextProvider];
    setModel(nextModel);
    saveAiConfig({ provider: nextProvider, model: nextModel, key: apiKey });
    setAiStatusMsg(null);
  };

  const handleSaveAi = () => {
    saveAiConfig({ provider, key: apiKey, model: model || DEFAULT_AI_MODELS[provider] });
    showToast('Đã lưu cấu hình AI trên máy.', 'success');
  };

  const handleClearKey = () => {
    clearAiKey();
    setApiKey('');
    setAiStatusMsg(null);
    showToast('Đã xóa API key khỏi trình duyệt.', 'info');
  };

  const handleFetchModels = async () => {
    if (!apiKey.trim()) {
      showToast('Hãy nhập khóa API Gemini trước.', 'warning');
      return;
    }
    setLoadingModels(true);
    try {
      const list = await fetchGeminiModels(apiKey);
      if (list.length) {
        const merged = Array.from(new Set([DEFAULT_AI_MODELS.gemini, ...list]));
        setGeminiModels(merged);
        showToast(`Đã tải ${list.length} mẫu Gemini khả dụng.`, 'success');
      }
    } catch (e) {
      const err = e as AiError;
      showToast(err.vi || 'Không tải được danh sách model.', 'error');
    } finally {
      setLoadingModels(false);
    }
  };

  const handleTestAi = async () => {
    if (!apiKey.trim()) {
      showToast('Vui lòng nhập API key trước khi kiểm tra.', 'warning');
      return;
    }
    saveAiConfig({ provider, key: apiKey, model: model || DEFAULT_AI_MODELS[provider] });
    setTestingAi(true);
    setAiStatusMsg(null);
    try {
      const msg = await testAiConnection({
        provider,
        key: apiKey,
        model: model || DEFAULT_AI_MODELS[provider],
      });
      setAiStatusMsg({ tone: 'ok', text: msg });
      showToast('Kết nối AI thành công.', 'success');
    } catch (e) {
      const err = e as AiError;
      const text = err.vi || 'Không kết nối được tới máy chủ AI.';
      setAiStatusMsg({ tone: 'err', text });
      showToast(text, 'error');
    } finally {
      setTestingAi(false);
    }
  };

  const handleBackup = async () => {
    try {
      const payload = await exportBackupJson();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gv-star-sao-luu-${stamp}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Đã tải xuống tệp sao lưu dữ liệu (không gồm API key).', 'success');
    } catch {
      showToast('Không thể tạo tệp sao lưu.', 'error');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const stats = await importBackupJson(text);
      await loadSummary();
      showToast(
        `Khôi phục xong: ${stats.classes} lớp, ${stats.exams} đề, ${stats.papers} bài chấm, ${stats.scanDocs} tài liệu scan.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể khôi phục tệp sao lưu.',
        'error'
      );
    }
  };

  const closeBackupModal = () => {
    if (driveBackupBusy) return;
    setBackupModalOpen(false);
    setBackupStep('choose');
    setDriveBackupToken(null);
  };

  const openBackupModal = () => {
    setBackupStep('choose');
    setDriveBackupToken(accessToken);
    setBackupModalOpen(true);
  };

  const confirmBackupToDrive = async () => {
    const token = driveBackupToken || accessToken;
    if (!token) {
      showToast('Vui lòng đăng nhập Google trước khi sao lưu lên Drive.', 'warning');
      return;
    }
    setDriveBackupBusy(true);
    try {
      const payload = await exportBackupJson();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const fileName = `gv-star-sao-luu-${stamp}.json`;

      const { folderId, displayPath } = await resolveUploadFolder(token, {
        selectedFolder: lastDriveFolder,
        defaultSubFolder: 'Sao lưu',
        newSubFolderName: driveBackupSubFolder,
      });

      await uploadBlobToDrive(token, {
        blob,
        name: fileName,
        mimeType: 'application/json',
        folderId,
      });

      setDriveBackupSubFolder('');
      setBackupModalOpen(false);
      setBackupStep('choose');
      setDriveBackupToken(null);
      showToast(
        `Đã sao lưu "${fileName}" lên Google Drive (${displayPath}) — không gồm API key.`,
        'success'
      );
    } catch (err) {
      showToast(handleDriveError(err), 'error');
    } finally {
      setDriveBackupBusy(false);
    }
  };

  const handlePickRestoreFromDrive = async (tokenOverride?: string) => {
    const token = tokenOverride || accessToken;
    if (!token) {
      openConnectModal({
        reason:
          'Đăng nhập Google để chọn tệp sao lưu GV Star (.json) từ Google Drive để khôi phục sang máy này.',
        onConnected: (newToken) => {
          void handlePickRestoreFromDrive(newToken);
        },
      });
      return;
    }

    setDriveRestoreBusy(true);
    try {
      const picked = await pickDriveFiles(token, {
        mimeTypes: 'application/json',
        multiSelect: false,
        title: 'Chọn tệp sao lưu GV Star (.json) từ Google Drive',
      });
      if (!picked.length) return;

      const file = await downloadDriveFileAsFile(token, picked[0]);
      const text = await file.text();
      setPendingRestoreFile({ name: file.name, text });
    } catch (err) {
      showToast(handleDriveError(err), 'error');
    } finally {
      setDriveRestoreBusy(false);
    }
  };

  const confirmRestoreFromDrive = async () => {
    if (!pendingRestoreFile) return;
    setDriveRestoreBusy(true);
    try {
      const stats = await importBackupJson(pendingRestoreFile.text);
      await loadSummary();
      setPendingRestoreFile(null);
      showToast(
        `Khôi phục từ Drive xong: ${stats.classes} lớp, ${stats.exams} đề, ${stats.papers} bài chấm, ${stats.scanDocs} tài liệu scan.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Tệp trên Drive không phải bản sao lưu GV Star hợp lệ.',
        'error'
      );
    } finally {
      setDriveRestoreBusy(false);
    }
  };

  const handleWipeAll = async () => {
    setWiping(true);
    try {
      await wipeAllData();
      setApiKey('');
      setAiStatusMsg(null);
      await loadSummary();
      setWipeOpen(false);
      showToast('Đã xóa toàn bộ dữ liệu GV Star trên thiết bị này.', 'info');
    } finally {
      setWiping(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const hasUpdate = await checkForUpdate();
      if (hasUpdate || needRefresh) {
        showToast('Đã phát hiện phiên bản mới. Bấm "Tải lại" để cập nhật.', 'success');
      } else {
        showToast('GV Star đang ở phiên bản mới nhất.', 'info');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallPwa = async () => {
    const res = await promptInstall();
    if (res === 'accepted') {
      showToast('Đang cài đặt GV Star lên thiết bị.', 'success');
    } else if (res === 'unavailable') {
      showToast(
        isIosSafari
          ? 'Trên iPhone/iPad: bấm nút Chia sẻ ở thanh Safari rồi chọn "Thêm vào Màn hình chính".'
          : 'Hãy mở trình duyệt Chrome hoặc Edge và chọn biểu tượng Cài đặt trên thanh địa chỉ.',
        'info',
        5500
      );
    }
  };

  const modelOptions = provider === 'gemini' ? geminiModels : SUGGESTED_CLAUDE_MODELS;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <header className="border-b border-line pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Cài đặt</h1>
        <p className="mt-1.5 text-sm text-ink-muted">
          Thiết lập dùng chung cho toàn bộ công cụ GV Star trên trình duyệt này.
        </p>
      </header>

      <div className="mt-8 space-y-10">
        {/* 0. Google Account & Google Drive */}
        <section aria-labelledby="sec-google" className="border-b border-line pb-8">
          <div className="flex items-center gap-2">
            <GoogleDriveLogo className="h-5 w-5 shrink-0" />
            <h2 id="sec-google" className="text-lg font-semibold text-ink">
              Tài khoản Google &amp; Google Drive
            </h2>
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            Đăng nhập bằng Google để lấy ảnh bài làm học sinh từ Google Drive vào Scan / Chấm phiếu và
            lưu kết quả xuất ra (PDF, Excel, JPG) trực tiếp vào thư mục <strong>GV Star</strong> trên Drive.
          </p>

          <div className="mt-4 rounded-md border border-line bg-surface-subtle p-4">
            {!googleUser ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-ink-secondary">
                  <p className="font-medium text-ink">Chưa kết nối tài khoản Google</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Không bắt buộc — mọi tính năng Scan &amp; Chấm phiếu vẫn hoạt động ngoại tuyến trên máy.
                  </p>
                </div>
                <GoogleSignInButton
                  loading={isSigningIn}
                  onClick={async () => {
                    const token = await signInGoogle();
                    if (token) {
                      showToast('Đã đăng nhập Google và kết nối Google Drive.', 'success');
                    }
                  }}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  {googleUser.photoURL ? (
                    <img
                      src={googleUser.photoURL}
                      alt={googleUser.displayName || 'Google'}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-ink">
                      {(googleUser.displayName || googleUser.email || 'G').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {googleUser.displayName || 'Tài khoản Google'}
                    </p>
                    <p className="truncate text-xs text-ink-muted">{googleUser.email}</p>
                    <p
                      className={`mt-0.5 text-xs font-medium ${
                        isDriveConnected ? 'text-ok' : 'text-warn'
                      }`}
                    >
                      {isDriveConnected
                        ? 'Google Drive đang kết nối trong phiên này'
                        : 'Chưa có quyền Drive cho phiên hiện tại — bấm kết nối lại'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isDriveConnected && (
                    <GoogleSignInButton
                      compact
                      loading={isSigningIn}
                      label="Kết nối lại Drive"
                      onClick={async () => {
                        const token = await signInGoogle();
                        if (token) {
                          showToast('Đã kết nối lại Google Drive.', 'success');
                        }
                      }}
                    />
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      await signOutGoogle();
                      showToast('Đã đăng xuất tài khoản Google.', 'info');
                    }}
                  >
                    <LogOut className="h-4 w-4" />
                    Đăng xuất
                  </Button>
                </div>
              </div>
            )}

            {authError && (
              <p className="mt-3 rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
                {authError}
              </p>
            )}
          </div>

          <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">
            Quyền riêng tư: GV Star chỉ sử dụng duy nhất phạm vi không nhạy cảm{' '}
            <code className="font-mono">drive.file</code> — chỉ đọc tệp do bạn tự chọn qua Google
            Picker và chỉ lưu vào thư mục bạn chọn. Mã truy cập chỉ giữ tạm trong bộ nhớ phiên hiện
            tại. Xem thêm{' '}
            <Link
              to="/chinh-sach-bao-mat"
              className="font-medium text-brand-ink underline underline-offset-2"
            >
              Chính sách bảo mật
            </Link>
            .
          </p>
        </section>

        {/* 1. AI Configuration */}
        <section aria-labelledby="sec-ai" className="border-b border-line pb-8">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-brand-ink" />
            <h2 id="sec-ai" className="text-lg font-semibold text-ink">
              Cấu hình AI (dùng để tạo đề tự động & chấm tự luận)
            </h2>
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            Chấm trắc nghiệm & đúng/sai và Scan tài liệu chạy hoàn toàn không cần AI. Chỉ cần nhập
            khóa API khi muốn dùng AI đọc đề hoặc chấm bài viết tay tự luận.
          </p>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ai-provider" className="block text-sm font-medium text-ink">
                Nhà cung cấp AI
              </label>
              <select
                id="ai-provider"
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as AiProvider)}
                className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
              >
                <option value="gemini">Google Gemini (Google AI Studio)</option>
                <option value="claude">Anthropic Claude</option>
              </select>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label htmlFor="ai-model" className="block text-sm font-medium text-ink">
                  Model sử dụng
                </label>
                {provider === 'gemini' && (
                  <button
                    type="button"
                    onClick={() => void handleFetchModels()}
                    disabled={loadingModels}
                    className="cursor-pointer text-xs font-medium text-brand-ink hover:underline disabled:opacity-50"
                  >
                    {loadingModels ? 'Đang tải...' : 'Tải danh sách model'}
                  </button>
                )}
              </div>
              <input
                id="ai-model"
                list="gv-star-ai-models"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                onBlur={handleSaveAi}
                placeholder={DEFAULT_AI_MODELS[provider]}
                className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 font-mono text-sm text-ink"
              />
              <datalist id="gv-star-ai-models">
                {modelOptions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="mt-4">
            <label htmlFor="ai-key" className="block text-sm font-medium text-ink">
              API Key ({provider === 'gemini' ? 'Gemini' : 'Claude'})
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <input
                  id="ai-key"
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={provider === 'gemini' ? 'AIza...' : 'sk-ant-...'}
                  className="min-h-11 w-full rounded-md border border-line-strong bg-surface pr-12 pl-3 font-mono text-sm text-ink"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Ẩn API key' : 'Hiện API key'}
                  className="absolute top-0 right-0 flex min-h-11 min-w-11 cursor-pointer items-center justify-center text-ink-muted hover:text-ink"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={handleSaveAi}>
                  Lưu khóa
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void handleTestAi()}
                  disabled={testingAi || !apiKey.trim()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {testingAi ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
                </Button>
                {apiKey && (
                  <Button variant="danger" onClick={handleClearKey}>
                    <Trash2 className="h-4 w-4" />
                    Xóa
                  </Button>
                )}
              </div>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              Bảo mật: API key chỉ lưu trong trình duyệt trên máy này, gửi trực tiếp tới{' '}
              {provider === 'gemini' ? 'Google Gemini' : 'Anthropic Claude'} khi bạn yêu cầu, và{' '}
              <strong className="font-medium text-ink-secondary">
                không bao giờ được đưa vào tệp sao lưu JSON
              </strong>
              .
            </p>
            {aiStatusMsg && (
              <div
                className={`mt-3 rounded-md border px-3.5 py-2.5 text-sm ${
                  aiStatusMsg.tone === 'ok'
                    ? 'border-ok/40 bg-ok-soft text-ok'
                    : 'border-danger/40 bg-danger-soft text-danger'
                }`}
              >
                {aiStatusMsg.text}
              </div>
            )}
          </div>
        </section>

        {/* 2. Shared Classes */}
        <section aria-labelledby="sec-classes" className="border-b border-line pb-8">
          <div id="sec-classes">
            <ClassManager onClassesChange={() => void loadSummary()} />
          </div>
        </section>

        {/* 3. Appearance */}
        <section aria-labelledby="sec-theme" className="border-b border-line pb-8">
          <h2 id="sec-theme" className="text-lg font-semibold text-ink">
            Giao diện
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            GV Star luôn mặc định nền sáng dễ đọc. Bạn có thể chuyển sang nền tối nếu làm việc ban đêm.
          </p>
          <div className="mt-4 grid max-w-md grid-cols-2 gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`flex min-h-12 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                theme === 'light'
                  ? 'border-brand bg-brand-soft text-brand-ink'
                  : 'border-line-strong bg-surface text-ink-secondary hover:bg-surface-subtle'
              }`}
            >
              <Sun className="h-4 w-4 shrink-0" />
              <span className="truncate">Giao diện sáng</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`flex min-h-12 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                theme === 'dark'
                  ? 'border-brand bg-brand-soft text-brand-ink'
                  : 'border-line-strong bg-surface text-ink-secondary hover:bg-surface-subtle'
              }`}
            >
              <Moon className="h-4 w-4 shrink-0" />
              <span className="truncate">Giao diện tối</span>
            </button>
          </div>
        </section>

        {/* 4. Data Backup & Wipe */}
        <section aria-labelledby="sec-data" className="border-b border-line pb-8">
          <h2 id="sec-data" className="text-lg font-semibold text-ink">
            Dữ liệu trên thiết bị
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Sao lưu danh sách lớp, đề kiểm tra, kết quả chấm điểm và thông tin tài liệu sang tệp JSON
            để chuyển sang máy khác (tệp sao lưu không chứa API key).
          </p>

          {summary && (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-md border border-line bg-surface-subtle px-3.5 py-3">
                <p className="text-xs text-ink-muted">Lớp học</p>
                <p className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                  {summary.classes}
                </p>
              </div>
              <div className="rounded-md border border-line bg-surface-subtle px-3.5 py-3">
                <p className="text-xs text-ink-muted">Đề kiểm tra</p>
                <p className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                  {summary.exams}
                </p>
              </div>
              <div className="rounded-md border border-line bg-surface-subtle px-3.5 py-3">
                <p className="text-xs text-ink-muted">Bài đã chấm</p>
                <p className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                  {summary.papers}
                </p>
              </div>
              <div className="rounded-md border border-line bg-surface-subtle px-3.5 py-3">
                <p className="text-xs text-ink-muted">Tài liệu scan</p>
                <p className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                  {summary.scanDocs}
                </p>
              </div>
              <div className="col-span-2 rounded-md border border-line bg-surface-subtle px-3.5 py-3 sm:col-span-1">
                <p className="text-xs text-ink-muted">Bộ nhớ dùng</p>
                <p className="mt-1 font-mono text-sm font-semibold text-ink tabular-nums">
                  {formatBytes(summary.usageBytes)}
                </p>
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={driveBackupBusy}
              onClick={openBackupModal}
            >
              <Download className="h-4 w-4" />
              {driveBackupBusy ? 'Đang sao lưu...' : 'Sao lưu dữ liệu'}
            </Button>
            <input
              ref={restoreInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleRestoreFile(e)}
              className="hidden"
            />
            <Button
              variant="secondary"
              disabled={driveRestoreBusy}
              onClick={() => setRestoreModalOpen(true)}
            >
              <Upload className="h-4 w-4" />
              {driveRestoreBusy ? 'Đang tải từ Drive...' : 'Khôi phục dữ liệu'}
            </Button>
            <Button variant="danger" onClick={() => setWipeOpen(true)}>
              <ShieldAlert className="h-4 w-4" />
              Xóa toàn bộ dữ liệu
            </Button>
          </div>
        </section>

        {/* 5. App Info, PWA & Licenses */}
        <section aria-labelledby="sec-info">
          <div className="flex items-center gap-2">
            <Info className="h-5 w-5 text-brand-ink" />
            <h2 id="sec-info" className="text-lg font-semibold text-ink">
              Thông tin ứng dụng
            </h2>
          </div>

          <div className="mt-4 rounded-md border border-line bg-surface-subtle p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={SITE_CONFIG.logo}
                  alt={SITE_CONFIG.name}
                  width={36}
                  height={36}
                  className="h-9 w-9 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    {SITE_CONFIG.name}{' '}
                    <span className="font-mono text-xs font-normal text-ink-muted">
                      v{SITE_CONFIG.version}
                    </span>
                  </p>
                  <p className="text-xs text-ink-muted">
                    Ứng dụng web chạy cục bộ (PWA) — hoạt động cả khi ngoại tuyến.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {needRefresh ? (
                  <Button variant="primary" size="sm" onClick={() => void applyUpdate()}>
                    <RefreshCw className="h-4 w-4" />
                    Cập nhật ngay
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCheckUpdate()}
                    disabled={checkingUpdate}
                  >
                    <RefreshCw className={`h-4 w-4 ${checkingUpdate ? 'animate-spin' : ''}`} />
                    {checkingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra bản cập nhật'}
                  </Button>
                )}
                {!isStandalone && (
                  <Button
                    variant={canInstall ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => void handleInstallPwa()}
                  >
                    <Smartphone className="h-4 w-4" />
                    Cài đặt lên máy
                  </Button>
                )}
              </div>
            </div>
            {isStandalone && (
              <p className="mt-3 text-xs text-ok">
                Ứng dụng đang chạy ở chế độ cài đặt độc lập trên thiết bị.
              </p>
            )}
          </div>

          <div className="mt-6">
            <h3 className="text-sm font-semibold text-ink">Giấy phép mã nguồn mở</h3>
            <ul className="mt-2 divide-y divide-line rounded-md border border-line bg-surface text-sm">
              {OPEN_SOURCE_LICENSES.map((item) => (
                <li
                  key={item.name}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-medium text-ink">{item.name}</p>
                    <p className="text-xs text-ink-muted">{item.note}</p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-ink-secondary">
                    {item.license}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={wipeOpen}
        title="Xóa toàn bộ dữ liệu trên máy?"
        message={
          'Thao tác này sẽ xóa vĩnh viễn toàn bộ danh sách lớp, đề kiểm tra, bài chấm, ảnh bài làm, tài liệu scan và khóa API trên trình duyệt này.\n\nBạn nên tải tệp sao lưu JSON trước khi tiếp tục.'
        }
        confirmLabel="Xóa vĩnh viễn"
        danger
        busy={wiping}
        onConfirm={() => void handleWipeAll()}
        onCancel={() => setWipeOpen(false)}
      />

      <Modal
        open={backupModalOpen}
        onClose={closeBackupModal}
        title={backupStep === 'drive' ? 'Sao lưu lên Google Drive' : 'Sao lưu dữ liệu'}
        description="Tệp sao lưu (JSON) gồm danh sách lớp, đề kiểm tra, kết quả chấm điểm và thông tin tài liệu — không bao gồm API key."
        size="md"
        footer={
          backupStep === 'drive' ? (
            <>
              <Button
                variant="secondary"
                disabled={driveBackupBusy}
                onClick={() => setBackupStep('choose')}
              >
                Quay lại
              </Button>
              {(driveBackupToken || accessToken) && (
                <Button
                  variant="primary"
                  disabled={driveBackupBusy}
                  onClick={() => void confirmBackupToDrive()}
                >
                  <GoogleDriveLogo className="h-4 w-4 shrink-0" />
                  {driveBackupBusy ? 'Đang tải lên Drive...' : 'Xác nhận sao lưu lên Drive'}
                </Button>
              )}
            </>
          ) : (
            <Button variant="secondary" onClick={closeBackupModal}>
              Đóng
            </Button>
          )
        }
      >
        {backupStep === 'choose' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setBackupModalOpen(false);
                void handleBackup();
              }}
              className="flex cursor-pointer flex-col items-start gap-2 rounded-md border border-line bg-surface-subtle p-4 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface text-brand-ink">
                <HardDrive className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">Lưu về máy (JSON)</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Tải tệp sao lưu trực tiếp về máy tính hoặc điện thoại để tự lưu trữ.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setDriveBackupToken(accessToken);
                setBackupStep('drive');
              }}
              className="flex cursor-pointer flex-col items-start gap-2 rounded-md border border-line bg-surface-subtle p-4 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface">
                <GoogleDriveLogo className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">Lưu lên Google Drive</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Chọn thư mục trên Google Drive để lưu bản sao lưu và dễ khôi phục trên máy khác.
                </p>
              </div>
            </button>
          </div>
        ) : !(driveBackupToken || accessToken) ? (
          <div className="rounded-md border border-line bg-surface-subtle p-4">
            <p className="text-sm font-medium text-ink">Kết nối Google Drive trước khi sao lưu</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Đăng nhập Google để chọn thư mục và tải tệp sao lưu dữ liệu GV Star (JSON) lên Google Drive của bạn.
            </p>
            <div className="mt-4">
              <GoogleSignInButton
                loading={isSigningIn}
                onClick={async () => {
                  const newToken = await signInGoogle();
                  if (newToken) {
                    setDriveBackupToken(newToken);
                    showToast('Đã kết nối Google Drive.', 'success');
                  }
                }}
              />
            </div>
          </div>
        ) : (
          <DriveDestinationPicker
            accessToken={driveBackupToken || accessToken}
            selectedFolder={lastDriveFolder}
            onChangeFolder={setLastDriveFolder}
            defaultLabel="GV Star / Sao lưu"
            newSubFolderName={driveBackupSubFolder}
            onChangeNewSubFolderName={setDriveBackupSubFolder}
            disabled={driveBackupBusy}
          />
        )}
      </Modal>

      <Modal
        open={restoreModalOpen}
        onClose={() => setRestoreModalOpen(false)}
        title="Khôi phục dữ liệu"
        description="Chọn nguồn tệp sao lưu GV Star (.json). API key hiện tại trên thiết bị sẽ được giữ nguyên."
        size="md"
        footer={
          <Button variant="secondary" onClick={() => setRestoreModalOpen(false)}>
            Đóng
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setRestoreModalOpen(false);
              restoreInputRef.current?.click();
            }}
            className="flex cursor-pointer flex-col items-start gap-2 rounded-md border border-line bg-surface-subtle p-4 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface text-brand-ink">
              <HardDrive className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">Chọn tệp từ máy (JSON)</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Mở tệp sao lưu <code>.json</code> có sẵn trên máy tính hoặc điện thoại này.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setRestoreModalOpen(false);
              void handlePickRestoreFromDrive();
            }}
            className="flex cursor-pointer flex-col items-start gap-2 rounded-md border border-line bg-surface-subtle p-4 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface">
              <GoogleDriveLogo className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">Chọn tệp từ Google Drive</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Chọn tệp sao lưu <code>.json</code> từ Google Drive của bạn để nhập vào thiết bị này.
              </p>
            </div>
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingRestoreFile)}
        title="Khôi phục dữ liệu từ Google Drive?"
        message={`Nhập dữ liệu từ tệp "${pendingRestoreFile?.name || ''}" vào thiết bị này? Danh sách lớp, đề kiểm tra và bài chấm trùng mã sẽ được cập nhật theo bản sao lưu (API key hiện tại trên máy vẫn được giữ nguyên).`}
        confirmLabel="Khôi phục dữ liệu"
        busy={driveRestoreBusy}
        onConfirm={() => void confirmRestoreFromDrive()}
        onCancel={() => setPendingRestoreFile(null)}
      />
    </div>
  );
}
