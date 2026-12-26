import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { ClipboardPaste, FileSpreadsheet, Sparkles, UserPlus, X } from 'lucide-react';
import { MEMBERSHIP_STATUSES, type MembershipStatus } from '@shared/constants';
import { Button } from '../../../../ui/Button';

export type IngestInputMode = 'paste' | 'file' | 'single';

export interface IngestInputPanelProps {
  orgUnitOptions: readonly { code: string; name: string }[];
  isAnalyzing: boolean;
  onAnalyzeText: (payload: {
    rawText: string;
    mode: 'auto' | 'single';
    defaultOrgUnitId?: string;
  }) => void;
  onAnalyzeFile: (payload: { file: File; defaultOrgUnitId?: string }) => void;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.xlsx', '.csv', '.tsv'] as const;

const MODE_TABS: readonly { id: IngestInputMode; label: string; icon: typeof ClipboardPaste }[] = [
  { id: 'paste', label: 'Paste Anything', icon: ClipboardPaste },
  { id: 'file', label: 'Upload File', icon: FileSpreadsheet },
  { id: 'single', label: 'Quick Add Single', icon: UserPlus },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

function validateFile(file: File): string | null {
  const lower = file.name.trim().toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasAllowedExt) {
    return 'Unsupported file format. Please upload a .xlsx, .csv, or .tsv file.';
  }
  if (file.size === 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_FILE_BYTES) {
    return 'File exceeds the 2 MB upload limit.';
  }
  return null;
}

function sanitizeTsvCell(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ').trim();
}

export function IngestInputPanel({
  orgUnitOptions,
  isAnalyzing,
  onAnalyzeText,
  onAnalyzeFile,
}: IngestInputPanelProps) {
  const [mode, setMode] = useState<IngestInputMode>('paste');
  const [defaultOrgUnitId, setDefaultOrgUnitId] = useState('');
  const [rawText, setRawText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [singleName, setSingleName] = useState('');
  const [singleEmail, setSingleEmail] = useState('');
  const [singleOrgUnitId, setSingleOrgUnitId] = useState('');
  const [singleStatus, setSingleStatus] = useState<MembershipStatus>('ACTIVE');
  const [singleAliases, setSingleAliases] = useState('');
  const [singleError, setSingleError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const effectiveDefaultOrg = defaultOrgUnitId.trim() || undefined;

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    const error = validateFile(file);
    if (error) {
      setSelectedFile(null);
      setFileError(error);
      return;
    }
    setFileError(null);
    setSelectedFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isAnalyzing) return;
    pickFile(event.dataTransfer.files?.[0]);
  };

  const handleZoneKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isAnalyzing) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const handleSubmitPaste = () => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    onAnalyzeText({
      rawText: trimmed,
      mode: 'auto',
      defaultOrgUnitId: effectiveDefaultOrg,
    });
  };

  const handleSubmitFile = () => {
    if (!selectedFile) return;
    onAnalyzeFile({
      file: selectedFile,
      defaultOrgUnitId: effectiveDefaultOrg,
    });
  };

  const handleSubmitSingle = () => {
    const name = sanitizeTsvCell(singleName);
    const email = sanitizeTsvCell(singleEmail);
    const orgUnit = sanitizeTsvCell(singleOrgUnitId || defaultOrgUnitId);
    const aliases = sanitizeTsvCell(singleAliases);

    if (name.length < 2) {
      setSingleError('Enter a full name (at least 2 characters).');
      return;
    }
    setSingleError(null);

    const header = 'fullName\temail\torgUnitId\tmembershipStatus\taliases';
    const row = [name, email, orgUnit, singleStatus, aliases].join('\t');
    onAnalyzeText({
      rawText: `${header}\n${row}`,
      mode: 'single',
      defaultOrgUnitId: orgUnit || effectiveDefaultOrg,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center justify-between">
        <div
          role="tablist"
          aria-label="Member ingestion mode"
          className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-sunken p-1"
        >
          {MODE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={isAnalyzing}
                onClick={() => setMode(tab.id)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                  active
                    ? 'border-brand-glow/45 bg-brand-soft text-brand-text'
                    : 'border-line text-muted hover:bg-white/[0.08] hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="shrink-0">
          <label htmlFor="ingest-default-org" className="field-label text-[12px]">
            Default committee (optional)
          </label>
          <select
            id="ingest-default-org"
            className="field py-2 text-[13px]"
            value={defaultOrgUnitId}
            disabled={isAnalyzing}
            onChange={(event) => setDefaultOrgUnitId(event.target.value)}
          >
            <option value="">Auto-detect from input</option>
            {orgUnitOptions.map((unit) => (
              <option key={unit.code} value={unit.code}>
                {unit.code} — {unit.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {mode === 'paste' && (
        <div className="space-y-3">
          <textarea
            className="field font-mono text-[12px]"
            dir="auto"
            rows={6}
            disabled={isAnalyzing}
            aria-label="Paste member data"
            placeholder={`Paste anything: Google Sheet rows, CSV/TSV, Arabic/English WhatsApp lists, or raw notes.\n\nExample:\nSara Ahmed, sara@gmail.com, SCOME, ACTIVE\nأحمد علي - scoph - ahmed.ali@gmail.com`}
            value={rawText}
            onChange={(event) => setRawText(event.target.value)}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-muted">
              Structured CSV/TSV parses locally (zero AI cost). Freeform Arabic/English lists use AI extraction.
            </p>
            <Button
              size="sm"
              disabled={isAnalyzing || rawText.trim().length === 0}
              onClick={handleSubmitPaste}
            >
              <Sparkles className="h-4 w-4" />
              {isAnalyzing ? 'Analyzing…' : 'Analyze Input'}
            </Button>
          </div>
        </div>
      )}

      {mode === 'file' && (
        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,.tsv"
            className="hidden"
            onChange={(event) => {
              pickFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload spreadsheet file"
            onClick={() => {
              if (!isAnalyzing) fileInputRef.current?.click();
            }}
            onKeyDown={handleZoneKeyDown}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-10 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-brand-glow/45 bg-brand-soft'
                : 'border-line-strong bg-sunken hover:border-brand-glow/45'
            }`}
          >
            <FileSpreadsheet className="h-6 w-6 text-brand-text" />
            <div className="space-y-1">
              <p className="text-[14px] font-medium text-ink">
                Drop a spreadsheet here, or click to browse
              </p>
              <p className="text-[12px] text-muted">Supports .xlsx, .csv, and .tsv up to 2 MB</p>
            </div>
          </div>

          {fileError && (
            <p role="alert" className="text-[12px] text-red-300">
              {fileError}
            </p>
          )}

          {selectedFile && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-strong bg-elevated px-3.5 py-2.5 text-[13px]">
              <div className="min-w-0">
                <p className="truncate font-medium text-ink" dir="auto">
                  {selectedFile.name}
                </p>
                <p className="font-mono text-[12px] text-muted">{formatBytes(selectedFile.size)}</p>
              </div>
              <button
                type="button"
                aria-label="Remove selected file"
                onClick={() => setSelectedFile(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-white/[0.08] hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-2">
            <span />
            <Button size="sm" disabled={isAnalyzing || !selectedFile} onClick={handleSubmitFile}>
              <Sparkles className="h-4 w-4" />
              {isAnalyzing ? 'Analyzing…' : 'Analyze File'}
            </Button>
          </div>
        </div>
      )}

      {mode === 'single' && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="single-full-name" className="field-label text-[12px]">
                Full name
              </label>
              <input
                id="single-full-name"
                type="text"
                dir="auto"
                disabled={isAnalyzing}
                value={singleName}
                onChange={(event) => setSingleName(event.target.value)}
                placeholder="e.g. Sara Ahmed or سارة أحمد"
                className="field py-2 text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="single-email" className="field-label text-[12px]">
                Email
              </label>
              <input
                id="single-email"
                type="email"
                disabled={isAnalyzing}
                value={singleEmail}
                onChange={(event) => setSingleEmail(event.target.value)}
                placeholder="sara@gmail.com"
                className="field py-2 text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="single-org" className="field-label text-[12px]">
                Committee / Org unit
              </label>
              <select
                id="single-org"
                disabled={isAnalyzing}
                value={singleOrgUnitId}
                onChange={(event) => setSingleOrgUnitId(event.target.value)}
                className="field py-2 text-[14px]"
              >
                <option value="">
                  {defaultOrgUnitId ? `Use default (${defaultOrgUnitId})` : 'Select committee…'}
                </option>
                {orgUnitOptions.map((unit) => (
                  <option key={unit.code} value={unit.code}>
                    {unit.code} — {unit.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="single-status" className="field-label text-[12px]">
                Status
              </label>
              <select
                id="single-status"
                disabled={isAnalyzing}
                value={singleStatus}
                onChange={(event) => setSingleStatus(event.target.value as MembershipStatus)}
                className="field py-2 text-[14px]"
              >
                {MEMBERSHIP_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="single-aliases" className="field-label text-[12px]">
                Aliases (optional, separate with / or ;)
              </label>
              <input
                id="single-aliases"
                type="text"
                dir="auto"
                disabled={isAnalyzing}
                value={singleAliases}
                onChange={(event) => setSingleAliases(event.target.value)}
                placeholder="سارة أحمد ; Sarah Ahmed"
                className="field py-2 text-[14px]"
              />
            </div>
          </div>

          {singleError && (
            <p role="alert" className="text-[12px] text-red-300">
              {singleError}
            </p>
          )}

          <div className="flex flex-wrap justify-between gap-2">
            <span />
            <Button
              size="sm"
              disabled={isAnalyzing || singleName.trim().length === 0}
              onClick={handleSubmitSingle}
            >
              <Sparkles className="h-4 w-4" />
              {isAnalyzing ? 'Analyzing…' : 'Analyze Member'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
