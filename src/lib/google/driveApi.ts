import firebaseConfig from '../../../firebase-applet-config.json';

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
}

export interface PickedDriveFolder {
  id: string;
  name: string;
}

export interface UploadedDriveFile {
  id: string;
  name: string;
  webViewLink?: string;
}

export class DriveAuthError extends Error {
  readonly isAuthError = true;
  constructor(message = 'Phiên kết nối Google Drive đã hết hạn. Vui lòng đăng nhập Google lại.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export class DriveApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

interface GooglePickerDoc {
  id?: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
}

interface GooglePickerCallbackData {
  action: string;
  docs?: GooglePickerDoc[];
}

interface GooglePickerApi {
  Action: { PICKED: string; CANCEL: string };
  ViewId: { DOCS: string; DOCS_IMAGES: string; FOLDERS: string };
  DocsViewMode?: { GRID: string; LIST: string };
  Feature: { MULTISELECT_ENABLED: string; SUPPORT_DRIVES?: string };
  DocsView: new (viewId?: string) => {
    setIncludeFolders(flag: boolean): unknown;
    setSelectFolderEnabled(flag: boolean): unknown;
    setMimeTypes(mimeTypes: string): unknown;
    setMode?: (mode: string) => unknown;
  };
  PickerBuilder: new () => {
    addView(view: unknown): unknown;
    enableFeature(feature: string): unknown;
    setAppId(appId: string): unknown;
    setLocale(locale: string): unknown;
    setTitle(title: string): unknown;
    setOAuthToken(token: string): unknown;
    setOrigin(origin: string): unknown;
    setCallback(cb: (data: GooglePickerCallbackData) => void): unknown;
    build(): { setVisible(visible: boolean): void };
  };
}

declare global {
  interface Window {
    gapi?: {
      load: (
        api: string,
        options: {
          callback: () => void;
          onerror?: () => void;
        }
      ) => void;
    };
    google?: {
      picker?: GooglePickerApi;
    };
  }
}

let pickerLoaderPromise: Promise<GooglePickerApi> | null = null;

function loadGooglePickerApi(): Promise<GooglePickerApi> {
  if (window.google?.picker) {
    return Promise.resolve(window.google.picker);
  }
  if (pickerLoaderPromise) return pickerLoaderPromise;

  pickerLoaderPromise = new Promise<GooglePickerApi>((resolve, reject) => {
    const loadPickerModule = () => {
      if (!window.gapi) {
        pickerLoaderPromise = null;
        reject(new Error('Không tải được thư viện Google Picker API.'));
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker) {
            resolve(window.google.picker);
          } else {
            pickerLoaderPromise = null;
            reject(new Error('Google Picker không sẵn sàng trên trình duyệt này.'));
          }
        },
        onerror: () => {
          pickerLoaderPromise = null;
          reject(new Error('Không thể khởi tạo Google Picker.'));
        },
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]'
    );
    if (existing && window.gapi) {
      loadPickerModule();
      return;
    }

    const script = existing || document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () => {
      pickerLoaderPromise = null;
      reject(new Error('Không tải được Google API (kiểm tra kết nối mạng).'));
    };
    if (!existing) {
      document.head.appendChild(script);
    }
  });

  return pickerLoaderPromise;
}

function getPickerOrigin(): string {
  const ancestors = window.location.ancestorOrigins;
  if (ancestors && ancestors.length > 0) {
    return ancestors[ancestors.length - 1];
  }
  return window.location.origin;
}

export async function pickDriveFiles(
  accessToken: string,
  options: {
    mimeTypes: string;
    multiSelect?: boolean;
    title?: string;
  }
): Promise<PickedDriveFile[]> {
  if (!accessToken) {
    throw new DriveAuthError();
  }

  const pickerApi = await loadGooglePickerApi();

  return new Promise<PickedDriveFile[]>((resolve, reject) => {
    try {
      const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS);
      view.setIncludeFolders(true);
      view.setSelectFolderEnabled(false);
      view.setMimeTypes(options.mimeTypes);
      if (pickerApi.DocsViewMode?.GRID && view.setMode) {
        view.setMode(pickerApi.DocsViewMode.GRID);
      }

      const builder = new pickerApi.PickerBuilder();
      builder.addView(view);
      if (options.multiSelect !== false) {
        builder.enableFeature(pickerApi.Feature.MULTISELECT_ENABLED);
      }
      if (pickerApi.Feature.SUPPORT_DRIVES) {
        builder.enableFeature(pickerApi.Feature.SUPPORT_DRIVES);
      }
      if (firebaseConfig.messagingSenderId) {
        builder.setAppId(firebaseConfig.messagingSenderId);
      }
      builder.setLocale('vi');
      if (options.title) {
        builder.setTitle(options.title);
      }
      // Important: Do NOT pass a developer key in AI Studio / PickerBuilder.
      builder.setOAuthToken(accessToken);
      builder.setOrigin(getPickerOrigin());
      builder.setCallback((data) => {
        if (data.action === pickerApi.Action.PICKED) {
          const docs = (data.docs || [])
            .filter((d): d is GooglePickerDoc & { id: string } => Boolean(d.id))
            .map((d) => ({
              id: d.id,
              name: d.name || `drive-${d.id}`,
              mimeType: d.mimeType || 'application/octet-stream',
              sizeBytes: d.sizeBytes,
            }));
          resolve(docs);
        } else if (data.action === pickerApi.Action.CANCEL) {
          resolve([]);
        }
      });

      const picker = builder.build();
      picker.setVisible(true);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Không mở được Google Drive Picker.'));
    }
  });
}

export async function pickDriveFolder(
  accessToken: string,
  options?: { title?: string }
): Promise<PickedDriveFolder | null> {
  if (!accessToken) {
    throw new DriveAuthError();
  }

  const pickerApi = await loadGooglePickerApi();

  return new Promise<PickedDriveFolder | null>((resolve, reject) => {
    try {
      const view = new pickerApi.DocsView(pickerApi.ViewId.FOLDERS);
      view.setIncludeFolders(true);
      view.setSelectFolderEnabled(true);
      view.setMimeTypes('application/vnd.google-apps.folder');

      const builder = new pickerApi.PickerBuilder();
      builder.addView(view);
      if (pickerApi.Feature.SUPPORT_DRIVES) {
        builder.enableFeature(pickerApi.Feature.SUPPORT_DRIVES);
      }
      if (firebaseConfig.messagingSenderId) {
        builder.setAppId(firebaseConfig.messagingSenderId);
      }
      builder.setLocale('vi');
      builder.setTitle(options?.title || 'Chọn thư mục lưu trên Google Drive');
      // Important: Do NOT pass a developer key in AI Studio / PickerBuilder.
      builder.setOAuthToken(accessToken);
      builder.setOrigin(getPickerOrigin());
      builder.setCallback((data) => {
        if (data.action === pickerApi.Action.PICKED) {
          const first = (data.docs || []).find(
            (d): d is GooglePickerDoc & { id: string } => Boolean(d.id)
          );
          resolve(first ? { id: first.id, name: first.name || 'Thư mục Drive' } : null);
        } else if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      });

      const picker = builder.build();
      picker.setVisible(true);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Không mở được trình chọn thư mục Google Drive.'));
    }
  });
}

async function handleDriveResponseError(res: Response): Promise<never> {
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  let detail = '';
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    detail = json.error?.message || '';
  } catch {
    // ignore body parse error
  }
  if (res.status === 403) {
    throw new DriveApiError(
      403,
      detail
        ? `Không đủ quyền Google Drive: ${detail}`
        : 'Không đủ quyền truy cập tệp trên Google Drive. Vui lòng kiểm tra Google Drive API và phạm vi quyền.'
    );
  }
  throw new DriveApiError(
    res.status,
    detail || `Lỗi kết nối Google Drive (mã ${res.status}).`
  );
}

export async function downloadDriveFileAsFile(
  accessToken: string,
  doc: PickedDriveFile
): Promise<File> {
  if (!accessToken) throw new DriveAuthError();

  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.id)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    await handleDriveResponseError(res);
  }

  const blob = await res.blob();
  const mime = doc.mimeType && doc.mimeType !== 'application/octet-stream'
    ? doc.mimeType
    : blob.type || 'application/octet-stream';

  return new File([blob], doc.name, {
    type: mime,
    lastModified: Date.now(),
  });
}

async function findOrCreateFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const safeName = folderName.replace(/'/g, "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${safeName}' and trashed = false${parentClause}`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`;

  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!searchRes.ok) {
    await handleDriveResponseError(searchRes);
  }

  const found = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (found.files && found.files.length > 0) {
    return found.files[0].id;
  }

  const metadata: Record<string, unknown> = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) {
    metadata.parents = [parentId];
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(metadata),
    }
  );
  if (!createRes.ok) {
    await handleDriveResponseError(createRes);
  }

  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function ensureGvStarFolder(
  accessToken: string,
  subFolder?: 'Scan tài liệu' | 'Chấm phiếu' | 'Sao lưu'
): Promise<string> {
  const rootFolderId = await findOrCreateFolder(accessToken, 'GV Star');
  if (!subFolder) return rootFolderId;
  return findOrCreateFolder(accessToken, subFolder, rootFolderId);
}

export async function resolveUploadFolder(
  accessToken: string,
  opts: {
    selectedFolder: PickedDriveFolder | null;
    defaultSubFolder: 'Scan tài liệu' | 'Chấm phiếu' | 'Sao lưu';
    newSubFolderName?: string;
  }
): Promise<{ folderId: string; displayPath: string }> {
  let baseFolderId: string;
  let basePath: string;

  if (opts.selectedFolder) {
    baseFolderId = opts.selectedFolder.id;
    basePath = opts.selectedFolder.name;
  } else {
    baseFolderId = await ensureGvStarFolder(accessToken, opts.defaultSubFolder);
    basePath = `GV Star / ${opts.defaultSubFolder}`;
  }

  const cleanSub = opts.newSubFolderName?.trim();
  if (cleanSub) {
    const subId = await findOrCreateFolder(accessToken, cleanSub, baseFolderId);
    return { folderId: subId, displayPath: `${basePath} / ${cleanSub}` };
  }

  return { folderId: baseFolderId, displayPath: basePath };
}

export async function uploadBlobToDrive(
  accessToken: string,
  params: {
    blob: Blob;
    name: string;
    mimeType?: string;
    folderId?: string;
  }
): Promise<UploadedDriveFile> {
  if (!accessToken) throw new DriveAuthError();

  const mimeType = params.mimeType || params.blob.type || 'application/octet-stream';
  const metadata: Record<string, unknown> = {
    name: params.name,
    mimeType,
  };
  if (params.folderId) {
    metadata.parents = [params.folderId];
  }

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' })
  );
  form.append('file', params.blob, params.name);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }
  );

  if (!res.ok) {
    await handleDriveResponseError(res);
  }

  return (await res.json()) as UploadedDriveFile;
}
