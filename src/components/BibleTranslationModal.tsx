import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Download,
  FileUp,
  HardDrive,
  Lock,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { BIBLE_CATALOG } from '../data/bibleCanon';
import type { InstalledBibleTranslation } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  translations: InstalledBibleTranslation[];
  activeCode: string;
  busyAction: string | null;
  error: string | null;
  onSelectTranslation: (code: string) => void;
  onInstallBundled: (code: string) => Promise<unknown>;
  onImportLocalFile: (params: {
    file: File;
    code: string;
    name: string;
    licenseNote?: string;
  }) => Promise<{ detectedBooks: number; installed: InstalledBibleTranslation }>;
  onSetDefault: (code: string) => Promise<void>;
  onRemoveTranslation: (code: string) => Promise<void>;
}

export function BibleTranslationModal({
  open,
  onClose,
  translations,
  activeCode,
  busyAction,
  error,
  onSelectTranslation,
  onInstallBundled,
  onImportLocalFile,
  onSetDefault,
  onRemoveTranslation,
}: Props) {
  const [importCode, setImportCode] = useState('');
  const [importName, setImportName] = useState('');
  const [importLicense, setImportLicense] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const installedCodes = new Set(translations.map((t) => t.code.toUpperCase()));
  const availableOpen = BIBLE_CATALOG.filter(
    (c) => c.bundlePath && !installedCodes.has(c.code.toUpperCase()),
  );
  const licensedImportCatalog = BIBLE_CATALOG.filter(
    (c) => c.licenseType === 'licensed-import' && !installedCodes.has(c.code.toUpperCase()),
  );

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalError(null);
    setImportStatus(null);

    const guessedCode =
      importCode.trim() ||
      file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() ||
      'CUSTOM';
    const guessedName =
      importName.trim() || `${guessedCode} Authorized Local Translation`;

    try {
      const res = await onImportLocalFile({
        file,
        code: guessedCode,
        name: guessedName,
        licenseNote: importLicense.trim() || undefined,
      });
      setImportStatus(
        `Installed ${res.installed.code} (${res.installed.verseCount.toLocaleString()} verses across ${res.detectedBooks} books) for offline SQLite FTS5 access.`,
      );
      setImportCode('');
      setImportName('');
      setImportLicense('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to import Bible translation file.');
    }
  };

  const triggerLicensedImport = (code: string, name: string, note: string) => {
    setImportCode(code);
    setImportName(name);
    setImportLicense(note);
    setLocalError(null);
    setImportStatus(null);
    fileInputRef.current?.click();
  };

  const handleCustomSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!importCode.trim() || !importName.trim()) {
      setLocalError('Enter both a short code (e.g. ESV) and translation name before choosing your file.');
      return;
    }
    fileInputRef.current?.click();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bible Translation Manager"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
    >
      <div className="w-full max-w-3xl rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] bg-white dark:bg-[#131316] shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-scale-in">
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E6E6EB] dark:border-[#1F1F24]">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111114] dark:text-[#F4F4F6]">
              Offline Bible Translations & Licensing
            </h2>
            <p className="text-xs text-[#6B6B76] dark:text-[#8B8B94]">
              Stored locally in SQLite with FTS5 full-text indexing · Works completely offline
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close translation manager"
            className="p-2 rounded-lg text-[#6B6B76] hover:text-[#111114] dark:text-[#8B8B94] dark:hover:text-white hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.xml,.osis,.usfx,.txt,.csv,.tsv,.psv"
          className="hidden"
          onChange={handleFilePick}
        />

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-6">
          {(error || localError) && (
            <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
              {localError || error}
            </div>
          )}
          {importStatus && (
            <div className="p-3 rounded-xl border border-[#4D7C0F]/30 dark:border-[#B5E635]/30 bg-[#ECFCCB]/60 dark:bg-[#B5E635]/10 text-xs text-[#3F6212] dark:text-[#B5E635]">
              {importStatus}
            </div>
          )}

          {/* 1. Installed Offline Translations */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#111114] dark:text-[#F4F4F6] flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                Installed Offline ({translations.length})
              </h3>
              <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                Available without internet access
              </span>
            </div>

            <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24] rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] overflow-hidden">
              {translations.map((t) => {
                const isSelected = t.code === activeCode;
                return (
                  <div
                    key={t.code}
                    className="px-4 py-3 bg-[#F7F7FA]/60 dark:bg-[#0F0F12] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono-tabular font-semibold text-[#111114] dark:text-white">
                          {t.code}
                        </span>
                        <span className="font-medium text-[#111114] dark:text-[#F4F4F6] truncate">
                          {t.name}
                        </span>
                        {t.isDefault && (
                          <span className="text-[11px] text-[#4D7C0F] dark:text-[#B5E635] font-medium">
                            · Default
                          </span>
                        )}
                        {isSelected && (
                          <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                            · Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                        {t.verseCount.toLocaleString()} verses · {t.licenseNote}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isSelected && (
                        <button
                          type="button"
                          onClick={() => onSelectTranslation(t.code)}
                          title={`Use ${t.code} now`}
                          aria-label={`Use ${t.code} now`}
                          className="p-1.5 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] hover:opacity-90 inline-flex items-center justify-center shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!t.isDefault && (
                        <button
                          type="button"
                          onClick={() => void onSetDefault(t.code)}
                          disabled={busyAction !== null}
                          title={`Set ${t.code} as default translation`}
                          aria-label={`Set ${t.code} as default translation`}
                          className="p-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#16161A] text-[#111114] dark:text-[#F4F4F6] hover:bg-[#EFEFF4] dark:hover:bg-[#1C1C21] inline-flex items-center justify-center disabled:opacity-40 shrink-0"
                        >
                          <Star className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onRemoveTranslation(t.code)}
                        disabled={translations.length <= 1 || busyAction !== null}
                        aria-label={`Remove ${t.code}`}
                        title={
                          translations.length <= 1
                            ? 'Keep at least one offline translation installed'
                            : `Remove ${t.code} from local SQLite database`
                        }
                        className="p-1.5 rounded-lg text-[#6B6B76] hover:text-rose-500 disabled:opacity-30 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2. Available Open-License Translations (Local Offline Bundles) */}
          {availableOpen.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#111114] dark:text-[#F4F4F6] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B5E635]" />
                  Available Open-License Translations ({availableOpen.length})
                </h3>
                <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                  Free redistribution permitted · Installs into SQLite FTS5
                </span>
              </div>

              <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24] rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] overflow-hidden">
                {availableOpen.map((entry) => {
                  const isInstalling = busyAction === entry.code;
                  return (
                    <div
                      key={entry.code}
                      className="px-4 py-3 bg-white dark:bg-[#131316] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono-tabular font-semibold text-[#111114] dark:text-white">
                            {entry.code}
                          </span>
                          <span className="font-medium text-[#111114] dark:text-[#F4F4F6]">
                            {entry.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                          Not installed yet · {entry.licenseNote}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setLocalError(null);
                          await onInstallBundled(entry.code);
                          setImportStatus(`${entry.code} (${entry.name}) installed for offline reading and search.`);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-[#F7F7FA] dark:bg-[#18181C] hover:bg-[#EFEFF4] dark:hover:bg-[#202026] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {isInstalling ? 'Indexing SQLite...' : 'Install Offline'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Publisher-Copyrighted Translations (Authorized Local Import Only) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#111114] dark:text-[#F4F4F6] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#6B6B76] dark:text-[#8B8B94]" />
                Publisher-Licensed Translations (Authorized Local Import)
              </h3>
              <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                Not redistributed · Import your licensed file
              </span>
            </div>

            {licensedImportCatalog.length > 0 && (
              <div className="divide-y divide-[#E6E6EB] dark:divide-[#1F1F24] rounded-xl border border-[#E6E6EB] dark:border-[#1F1F24] overflow-hidden">
                {licensedImportCatalog.map((entry) => (
                  <div
                    key={entry.code}
                    className="px-4 py-2.5 bg-white dark:bg-[#131316] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono-tabular font-semibold text-[#111114] dark:text-white">
                          {entry.code}
                        </span>
                        <span className="font-medium text-[#111114] dark:text-[#F4F4F6]">
                          {entry.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94]">
                        {entry.licenseNote}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        triggerLicensedImport(entry.code, entry.name, 'Authorized local user license')
                      }
                      className="px-3 py-1.5 rounded-lg border border-[#E6E6EB] dark:border-[#242429] text-xs font-medium text-[#111114] dark:text-[#F4F4F6] hover:bg-[#F7F7FA] dark:hover:bg-[#1C1C21] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      Import {entry.code} File
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Custom File Importer */}
            <form
              onSubmit={handleCustomSubmit}
              className="p-4 rounded-xl border border-dashed border-[#D4D4DD] dark:border-[#2C2C34] bg-[#F7F7FA] dark:bg-[#0F0F12] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#111114] dark:text-[#F4F4F6]">
                  Import Authorized Bible File (.json, .xml OSIS/Zefania/USFX/Beblia, .csv/.tsv, .txt)
                </p>
                <span className="text-[11px] text-[#6B6B76] dark:text-[#8B8B94] inline-flex items-center gap-1">
                  <Check className="w-3 h-3 text-[#4D7C0F] dark:text-[#B5E635]" />
                  Local only
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={importCode}
                  onChange={(e) => setImportCode(e.target.value.toUpperCase())}
                  placeholder="Code (e.g. ESV)"
                  maxLength={12}
                  className="px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-xs text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                />
                <input
                  type="text"
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                  placeholder="Translation Name (e.g. English Standard Version)"
                  className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-xs text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <input
                  type="text"
                  value={importLicense}
                  onChange={(e) => setImportLicense(e.target.value)}
                  placeholder="Optional license / source note (e.g. Authorized Church License)"
                  className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-[#E6E6EB] dark:border-[#242429] bg-white dark:bg-[#131316] text-xs text-[#111114] dark:text-[#F4F4F6] placeholder-[#6B6B76] dark:placeholder-[#787882] focus:outline-none focus:ring-2 focus:ring-[#141417] dark:focus:ring-[#B5E635]"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="px-3.5 py-2 rounded-lg bg-[#141417] dark:bg-[#B5E635] text-white dark:text-[#0B0B0D] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Choose File & Install
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
