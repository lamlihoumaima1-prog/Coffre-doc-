import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Columns,
  Download,
  Eraser,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Italic,
  List,
  ListOrdered,
  PenTool,
  Plus,
  Rows,
  Save,
  ShieldCheck,
  Trash2,
  Underline,
  Upload,
} from 'lucide-react';
import { VaultDocument, VaultFolder, VaultLanguage } from '../types/vault';
import { getLocalizedFolderName, pickLang } from '../lib/i18n';
import {
  buildMultiPagePdfFromBlocks,
  buildMultiPagePdfFromPagesArray,
  buildPdfFromSpreadsheetGrid,
  extractPagesTextFromPdf,
} from '../lib/offlinePdfTools';
import {
  evaluateSheetCell,
  exportHtmlToDocxBlob,
  exportSpreadsheetToCsvBlob,
  exportSpreadsheetToXlsxBlob,
  htmlToRenderedBlocks,
  importSpreadsheetFile,
  importWordOrTextFile,
  indexToColLabel,
  sanitizeImportedHtml,
} from '../lib/offlineOfficeTools';

type EditorMode = 'word' | 'excel' | 'pdf';

interface DocumentEditorStudioProps {
  folders: VaultFolder[];
  documents: VaultDocument[];
  deviceFingerprint?: string | null;
  initialMode?: EditorMode;
  initialFolderId?: string;
  lang: VaultLanguage;
  onSaveToVault: (doc: VaultDocument) => Promise<void>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const DRAFT_WORD_KEY = 'mydoc-offline-draft-word-v1';
const DRAFT_EXCEL_KEY = 'mydoc-offline-draft-excel-v1';
const DRAFT_PDF_KEY = 'mydoc-offline-draft-pdf-v1';

function createEmptyGrid(rows = 14, cols = 7): string[][] {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => ''));
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const DocumentEditorStudio: React.FC<DocumentEditorStudioProps> = ({
  folders,
  documents,
  deviceFingerprint,
  initialMode,
  initialFolderId,
  lang,
  onSaveToVault,
  onNotify,
}) => {
  const [mode, setMode] = useState<EditorMode>(initialMode ?? 'word');
  const [targetFolderId, setTargetFolderId] = useState<string>(
    initialFolderId || folders[0]?.id || ''
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    if (initialFolderId && folders.some((f) => f.id === initialFolderId)) {
      setTargetFolderId(initialFolderId);
    }
  }, [initialFolderId, folders]);

  useEffect(() => {
    if (!targetFolderId || !folders.some((f) => f.id === targetFolderId)) {
      setTargetFolderId(folders[0]?.id ?? '');
    }
  }, [folders, targetFolderId]);

  // ================== WORD STATE ==================
  const [wordTitle, setWordTitle] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_WORD_KEY);
      if (saved) return JSON.parse(saved).title || '';
    } catch {
      // ignore
    }
    return pickLang(lang, 'مستند نصي جديد', 'Nouveau document Word', 'New Word document');
  });
  const [wordDir, setWordDir] = useState<'rtl' | 'ltr'>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_WORD_KEY);
      if (saved) return JSON.parse(saved).dir || (lang === 'ar' ? 'rtl' : 'ltr');
    } catch {
      // ignore
    }
    return lang === 'ar' ? 'rtl' : 'ltr';
  });
  const [wordHtml, setWordHtml] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_WORD_KEY);
      if (saved) return JSON.parse(saved).html || '<p></p>';
    } catch {
      // ignore
    }
    return pickLang(
      lang,
      '<p>اكتب مستندك هنا أو استورد ملف Word (.docx) أو نص (.txt)...</p>',
      '<p>Rédigez votre document ici ou importez un fichier .docx / .txt...</p>',
      '<p>Write your document here or import a .docx / .txt file...</p>'
    );
  });
  const wordEditorRef = useRef<HTMLDivElement>(null);
  const wordImportRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wordEditorRef.current && wordEditorRef.current.innerHTML !== wordHtml) {
      wordEditorRef.current.innerHTML = wordHtml;
    }
  }, [mode, wordHtml]);

  const saveWordDraft = (silent = false) => {
    const html = wordEditorRef.current?.innerHTML ?? wordHtml;
    setWordHtml(html);
    try {
      localStorage.setItem(
        DRAFT_WORD_KEY,
        JSON.stringify({ title: wordTitle, dir: wordDir, html, updatedAt: Date.now() })
      );
      if (!silent) {
        onNotify(
          'ok',
          pickLang(lang, 'تم حفظ مسودة Word محلياً.', 'Brouillon Word enregistré.', 'Word draft saved locally.')
        );
      }
    } catch {
      // ignore storage quota errors
    }
  };

  // ================== EXCEL STATE ==================
  const [excelTitle, setExcelTitle] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_EXCEL_KEY);
      if (saved) return JSON.parse(saved).title || '';
    } catch {
      // ignore
    }
    return pickLang(lang, 'جدول الحسابات والمبيعات', 'Tableau de calcul', 'Spreadsheet');
  });
  const [grid, setGrid] = useState<string[][]>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_EXCEL_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.grid) && parsed.grid.length > 0) return parsed.grid;
      }
    } catch {
      // ignore
    }
    const g = createEmptyGrid(14, 7);
    g[0][0] = pickLang(lang, 'البند', 'Article', 'Item');
    g[0][1] = pickLang(lang, 'المبلغ', 'Montant', 'Amount');
    g[1][0] = pickLang(lang, 'المجموع', 'Total', 'Total');
    g[1][1] = '=SUM(B2:B10)';
    return g;
  });
  const [selectedCell, setSelectedCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const excelImportRef = useRef<HTMLInputElement>(null);

  const saveExcelDraft = (silent = false) => {
    try {
      localStorage.setItem(
        DRAFT_EXCEL_KEY,
        JSON.stringify({ title: excelTitle, grid, updatedAt: Date.now() })
      );
      if (!silent) {
        onNotify(
          'ok',
          pickLang(lang, 'تم حفظ مسودة Excel محلياً.', 'Brouillon Excel enregistré.', 'Spreadsheet draft saved.')
        );
      }
    } catch {
      // ignore
    }
  };

  // ================== PDF + SIGNATURE STATE ==================
  const [pdfTitle, setPdfTitle] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_PDF_KEY);
      if (saved) return JSON.parse(saved).title || '';
    } catch {
      // ignore
    }
    return pickLang(lang, 'ملف PDF معدّل وموقّع', 'PDF modifié et signé', 'Edited & signed PDF');
  });
  const [pdfPages, setPdfPages] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(DRAFT_PDF_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.pages) && parsed.pages.length > 0) return parsed.pages;
      }
    } catch {
      // ignore
    }
    return [
      pickLang(
        lang,
        'افتح أي ملف PDF لاستخراج نصوصه وتعديلها هنا، ثم أضف توقيعك الرقمي في الأسفل.',
        'Ouvrez un PDF pour en extraire le texte, modifiez-le puis ajoutez votre signature numérique.',
        'Open a PDF to extract and edit its text, then add your digital signature below.'
      ),
    ];
  });
  const [activePdfPageIdx, setActivePdfPageIdx] = useState(0);
  const [pdfDir, setPdfDir] = useState<'rtl' | 'ltr'>(lang === 'ar' ? 'rtl' : 'ltr');
  const [signerName, setSignerName] = useState(
    pickLang(lang, 'المالك المعتمد للخزنة', 'Titulaire du coffre', 'Vault owner')
  );
  const [includeSignature, setIncludeSignature] = useState(true);
  const [sigPenColor, setSigPenColor] = useState('#0F172A');
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [selectedVaultPdfId, setSelectedVaultPdfId] = useState('');

  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingSigRef = useRef(false);
  const pdfImportRef = useRef<HTMLInputElement>(null);

  const vaultPdfDocs = useMemo(
    () => documents.filter((d) => d.mimeType === 'application/pdf'),
    [documents]
  );

  const savePdfDraft = (silent = false) => {
    try {
      localStorage.setItem(
        DRAFT_PDF_KEY,
        JSON.stringify({ title: pdfTitle, pages: pdfPages, updatedAt: Date.now() })
      );
      if (!silent) {
        onNotify(
          'ok',
          pickLang(lang, 'تم حفظ مسودة PDF محلياً.', 'Brouillon PDF enregistré.', 'PDF draft saved locally.')
        );
      }
    } catch {
      // ignore
    }
  };

  // ================== WORD HANDLERS ==================
  const execWordCmd = (cmd: string, value?: string) => {
    wordEditorRef.current?.focus();
    document.execCommand(cmd, false, value);
    if (wordEditorRef.current) {
      setWordHtml(wordEditorRef.current.innerHTML);
    }
  };

  const handleImportWordFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const res = await importWordOrTextFile(file);
      setWordTitle(res.title);
      setWordHtml(res.html);
      if (wordEditorRef.current) {
        wordEditorRef.current.innerHTML = res.html;
      }
      onNotify(
        'ok',
        pickLang(
          lang,
          `تم استيراد "${file.name}" بنجاح للتعديل.`,
          `"${file.name}" importé pour édition.`,
          `"${file.name}" imported for editing.`
        )
      );
    } catch {
      onNotify(
        'err',
        pickLang(lang, 'تعذر قراءة الملف (.docx / .txt).', 'Impossible de lire ce fichier.', 'Could not read file (.docx / .txt).')
      );
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleExportWord = async (format: 'docx' | 'pdf', saveToVault: boolean) => {
    setBusy(true);
    try {
      const currentHtml = sanitizeImportedHtml(
        wordEditorRef.current?.innerHTML ?? wordHtml
      );
      saveWordDraft(true);
      const safeTitle = (wordTitle.trim() || 'document').replace(/[<>:"/\\|?*]/g, '-');
      const blob =
        format === 'docx'
          ? await exportHtmlToDocxBlob(currentHtml, wordTitle, wordDir)
          : await buildMultiPagePdfFromBlocks(htmlToRenderedBlocks(currentHtml), {
              dir: wordDir,
              title: wordTitle.trim() || undefined,
            });

      const ext = format;
      const mime =
        format === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/pdf';

      if (saveToVault && targetFolderId) {
        await onSaveToVault({
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          folderId: targetFolderId,
          title: wordTitle.trim() || safeTitle,
          fileName: `${safeTitle}.${ext}`,
          mimeType: mime,
          size: blob.size,
          blob,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      } else {
        triggerDownload(blob, `${safeTitle}.${ext}`);
        onNotify(
          'ok',
          pickLang(
            lang,
            `تم تصدير ملف ${ext.toUpperCase()} بنجاح.`,
            `Fichier ${ext.toUpperCase()} exporté.`,
            `${ext.toUpperCase()} exported successfully.`
          )
        );
      }
    } catch {
      onNotify('err', pickLang(lang, 'حدث خطأ أثناء التصدير.', 'Erreur d’export.', 'Export failed.'));
    } finally {
      setBusy(false);
    }
  };

  // ================== EXCEL HANDLERS ==================
  const updateCell = (r: number, c: number, value: string) => {
    setGrid((prev) =>
      prev.map((row, ri) =>
        ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row
      )
    );
  };

  const addRow = () => {
    const cols = grid[0]?.length ?? 7;
    setGrid((prev) => [...prev, Array.from({ length: cols }, () => '')]);
  };

  const removeSelectedRow = () => {
    if (grid.length <= 2) return;
    setGrid((prev) => prev.filter((_, ri) => ri !== selectedCell.r));
    setSelectedCell((prev) => ({ ...prev, r: Math.max(0, prev.r - 1) }));
  };

  const addCol = () => {
    setGrid((prev) => prev.map((row) => [...row, '']));
  };

  const removeSelectedCol = () => {
    if ((grid[0]?.length ?? 0) <= 2) return;
    setGrid((prev) => prev.map((row) => row.filter((_, ci) => ci !== selectedCell.c)));
    setSelectedCell((prev) => ({ ...prev, c: Math.max(0, prev.c - 1) }));
  };

  const handleImportSpreadsheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const res = await importSpreadsheetFile(file);
      setGrid(res.grid);
      setExcelTitle(res.title);
      setSelectedCell({ r: 0, c: 0 });
      onNotify(
        'ok',
        pickLang(
          lang,
          `تم استيراد الجدول "${file.name}" بنجاح.`,
          `Tableur "${file.name}" importé.`,
          `Spreadsheet "${file.name}" imported.`
        )
      );
    } catch {
      onNotify('err', pickLang(lang, 'تعذر قراءة ملف الجدول.', 'Impossible de lire le tableur.', 'Failed to read spreadsheet.'));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleExportExcel = async (
    format: 'xlsx' | 'csv' | 'pdf',
    saveToVault: boolean
  ) => {
    setBusy(true);
    try {
      saveExcelDraft(true);
      const safeTitle = (excelTitle.trim() || 'spreadsheet').replace(/[<>:"/\\|?*]/g, '-');
      let blob: Blob;
      let mime = 'application/octet-stream';
      if (format === 'xlsx') {
        blob = exportSpreadsheetToXlsxBlob(grid, excelTitle);
        mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      } else if (format === 'csv') {
        blob = exportSpreadsheetToCsvBlob(grid);
        mime = 'text/csv;charset=utf-8';
      } else {
        blob = await buildPdfFromSpreadsheetGrid(
          grid,
          (raw) => evaluateSheetCell(raw, grid),
          { title: excelTitle.trim() || undefined, dir: lang === 'ar' ? 'rtl' : 'ltr' }
        );
        mime = 'application/pdf';
      }

      if (saveToVault && targetFolderId) {
        await onSaveToVault({
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          folderId: targetFolderId,
          title: excelTitle.trim() || safeTitle,
          fileName: `${safeTitle}.${format}`,
          mimeType: mime,
          size: blob.size,
          blob,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      } else {
        triggerDownload(blob, `${safeTitle}.${format}`);
        onNotify(
          'ok',
          pickLang(
            lang,
            `تم تصدير الجدول بصيغة ${format.toUpperCase()}.`,
            `Tableur exporté en ${format.toUpperCase()}.`,
            `Spreadsheet exported as ${format.toUpperCase()}.`
          )
        );
      }
    } catch {
      onNotify('err', pickLang(lang, 'فشل تصدير الجدول.', 'Échec d’export.', 'Spreadsheet export failed.'));
    } finally {
      setBusy(false);
    }
  };

  // ================== PDF + SIGNATURE HANDLERS ==================
  const loadPdfBlobForEditing = async (blob: Blob, titleName: string) => {
    setBusy(true);
    try {
      const extracted = await extractPagesTextFromPdf(blob);
      if (extracted.length === 0) {
        setPdfPages(['']);
      } else {
        setPdfPages(extracted.map((p) => p.text || ''));
      }
      setActivePdfPageIdx(0);
      setPdfTitle(titleName.replace(/\.pdf$/i, ''));
      onNotify(
        'ok',
        pickLang(
          lang,
          `تم استخراج نصوص ${extracted.length} صفحات من PDF للتعديل.`,
          `${extracted.length} page(s) extraite(s) pour édition.`,
          `Extracted text from ${extracted.length} page(s) for editing.`
        )
      );
    } catch {
      onNotify(
        'err',
        pickLang(
          lang,
          'تعذر قراءة ملف PDF أو أنه محمي بكلمة سر.',
          'Impossible de lire ce PDF.',
          'Unable to read PDF (it may be password-protected).'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleImportPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadPdfBlobForEditing(file, file.name);
    e.target.value = '';
  };

  const handleOpenVaultPdf = async (docId: string) => {
    setSelectedVaultPdfId(docId);
    const found = vaultPdfDocs.find((d) => d.id === docId);
    if (!found) return;
    await loadPdfBlobForEditing(found.blob, found.title || found.fileName);
  };

  // Signature pad drawing
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startSigDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    isDrawingSigRef.current = true;
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = sigPenColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const moveSigDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current || !sigCanvasRef.current) return;
    const ctx = sigCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const endSigDraw = () => {
    if (!isDrawingSigRef.current || !sigCanvasRef.current) return;
    isDrawingSigRef.current = false;
    setSignatureDataUrl(sigCanvasRef.current.toDataURL('image/png'));
  };

  const clearSignature = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureDataUrl(null);
  };

  const handleExportSignedPdf = async (saveToVault: boolean) => {
    setBusy(true);
    try {
      savePdfDraft(true);
      const safeTitle = (pdfTitle.trim() || 'signed-document').replace(/[<>:"/\\|?*]/g, '-');
      const nowStr = new Date().toLocaleDateString(
        lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-US' : 'fr-FR'
      );
      const blob = await buildMultiPagePdfFromPagesArray(pdfPages, {
        dir: pdfDir,
        title: pdfTitle.trim() || undefined,
        signature:
          includeSignature && signatureDataUrl
            ? {
                dataUrl: signatureDataUrl,
                signerName: signerName.trim() || undefined,
                signedAtLabel: nowStr,
                deviceFingerprint,
              }
            : undefined,
      });

      if (saveToVault && targetFolderId) {
        await onSaveToVault({
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          folderId: targetFolderId,
          title: pdfTitle.trim() || safeTitle,
          fileName: `${safeTitle}.pdf`,
          mimeType: 'application/pdf',
          size: blob.size,
          blob,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      } else {
        triggerDownload(blob, `${safeTitle}.pdf`);
        onNotify(
          'ok',
          pickLang(
            lang,
            'تم تصدير ملف PDF متعدد الصفحات بالتوقيع الرقمي.',
            'PDF multi-pages signé exporté.',
            'Multi-page signed PDF exported.'
          )
        );
      }
    } catch {
      onNotify('err', pickLang(lang, 'فشل تصدير PDF.', 'Échec d’export PDF.', 'PDF export failed.'));
    } finally {
      setBusy(false);
    }
  };

  const selectedCellRaw = grid[selectedCell.r]?.[selectedCell.c] ?? '';
  const selectedCellEval = evaluateSheetCell(
    selectedCellRaw,
    grid,
    selectedCell.r,
    selectedCell.c
  );

  return (
    <div className="space-y-5">
      {/* Studio Mode Selector + Target Vault Folder */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="inline-grid w-full grid-cols-3 rounded-2xl border border-slate-200 bg-slate-100 p-1 lg:w-auto dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setMode('word')}
              className={`flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${
                mode === 'word'
                  ? 'bg-white text-sky-800 shadow-xs dark:bg-slate-800 dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>{pickLang(lang, 'Word', 'Word', 'Word')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('excel')}
              className={`flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${
                mode === 'excel'
                  ? 'bg-white text-emerald-800 shadow-xs dark:bg-slate-800 dark:text-emerald-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span>{pickLang(lang, 'Excel', 'Excel', 'Excel')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('pdf')}
              className={`flex min-h-[42px] items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${
                mode === 'pdf'
                  ? 'bg-white text-rose-800 shadow-xs dark:bg-slate-800 dark:text-rose-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <PenTool className="h-4 w-4 shrink-0" />
              <span>{pickLang(lang, 'PDF', 'PDF', 'PDF')}</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span className="whitespace-nowrap">
              {pickLang(lang, 'الحفظ في مجلد:', 'Dossier cible :', 'Save to folder:')}
            </span>
            <select
              value={targetFolderId}
              onChange={(e) => setTargetFolderId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {getLocalizedFolderName(f, lang)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {/* ==================== WORD MODE ==================== */}
      {mode === 'word' && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={wordTitle}
              onChange={(e) => setWordTitle(e.target.value)}
              placeholder={pickLang(lang, 'عنوان المستند...', 'Titre du document...', 'Document title...')}
              className="min-h-[42px] min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <div className="flex flex-wrap gap-2">
              <input
                ref={wordImportRef}
                type="file"
                accept=".docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                onChange={handleImportWordFile}
              />
              <button
                type="button"
                onClick={() => wordImportRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Upload className="h-3.5 w-3.5 text-sky-700 dark:text-sky-400" />
                <span>{pickLang(lang, 'استيراد .docx / .txt', 'Importer .docx / .txt', 'Import .docx / .txt')}</span>
              </button>
              <button
                type="button"
                onClick={() => saveWordDraft(false)}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{pickLang(lang, 'حفظ المسودة', 'Brouillon', 'Save draft')}</span>
              </button>
            </div>
          </div>

          {/* Formatting Toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => execWordCmd('formatBlock', 'H1')}
              className="min-h-[36px] rounded-lg px-2.5 text-xs font-bold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
            >
              H1
            </button>
            <button
              type="button"
              onClick={() => execWordCmd('formatBlock', 'H2')}
              className="min-h-[36px] rounded-lg px-2.5 text-xs font-bold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
            >
              H2
            </button>
            <button
              type="button"
              onClick={() => execWordCmd('formatBlock', 'P')}
              className="min-h-[36px] rounded-lg px-2.5 text-xs font-semibold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {pickLang(lang, 'عادي', 'Normal', 'Normal')}
            </button>
            <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />
            <button
              type="button"
              onClick={() => execWordCmd('bold')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Bold"
            >
              <Bold className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => execWordCmd('italic')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Italic"
            >
              <Italic className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => execWordCmd('underline')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Underline"
            >
              <Underline className="h-4 w-4" />
            </button>
            <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />
            <button
              type="button"
              onClick={() => execWordCmd('insertUnorderedList')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Bullet List"
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => execWordCmd('insertOrderedList')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Numbered List"
            >
              <ListOrdered className="h-4 w-4" />
            </button>
            <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />
            <button
              type="button"
              onClick={() => execWordCmd('justifyRight')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Align Right"
            >
              <AlignRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => execWordCmd('justifyCenter')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Align Center"
            >
              <AlignCenter className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => execWordCmd('justifyLeft')}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              title="Align Left"
            >
              <AlignLeft className="h-4 w-4" />
            </button>
            <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />
            <button
              type="button"
              onClick={() => setWordDir((d) => (d === 'rtl' ? 'ltr' : 'rtl'))}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {wordDir === 'rtl' ? 'RTL (عربي)' : 'LTR (FR/EN)'}
            </button>
          </div>

          {/* Rich ContentEditable Surface */}
          <div
            ref={wordEditorRef}
            contentEditable
            suppressContentEditableWarning
            dir={wordDir}
            onInput={(e) => setWordHtml(e.currentTarget.innerHTML)}
            className="prose prose-sm dark:prose-invert min-h-[320px] max-w-none rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-900 outline-none focus:border-teal-700 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:text-xl [&_h2]:font-bold [&_ol]:list-decimal [&_ol]:ps-5 [&_ul]:list-disc [&_ul]:ps-5 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          {/* Word Exports */}
          <div className="flex flex-wrap gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportWord('docx', false)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl bg-sky-700 px-4 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              <span>{pickLang(lang, 'تصدير .docx حقيقي', 'Exporter .docx', 'Export .docx')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportWord('pdf', false)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Download className="h-4 w-4" />
              <span>{pickLang(lang, 'تصدير PDF', 'Exporter PDF', 'Export PDF')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportWord('docx', true)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{pickLang(lang, 'حفظ .docx في الخزنة', 'Sauver .docx dans coffre', 'Save .docx to vault')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportWord('pdf', true)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl border border-teal-200 bg-teal-50 px-4 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{pickLang(lang, 'حفظ PDF في الخزنة', 'Sauver PDF dans coffre', 'Save PDF to vault')}</span>
            </button>
          </div>
        </section>
      )}

      {/* ==================== EXCEL MODE ==================== */}
      {mode === 'excel' && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={excelTitle}
              onChange={(e) => setExcelTitle(e.target.value)}
              placeholder={pickLang(lang, 'اسم الجدول...', 'Nom du tableau...', 'Spreadsheet name...')}
              className="min-h-[42px] min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <div className="flex flex-wrap gap-2">
              <input
                ref={excelImportRef}
                type="file"
                accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={handleImportSpreadsheet}
              />
              <button
                type="button"
                onClick={() => excelImportRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Upload className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>{pickLang(lang, 'استيراد .xlsx / .csv', 'Importer .xlsx / .csv', 'Import .xlsx / .csv')}</span>
              </button>
              <button
                type="button"
                onClick={() => saveExcelDraft(false)}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{pickLang(lang, 'حفظ المسودة', 'Brouillon', 'Save draft')}</span>
              </button>
            </div>
          </div>

          {/* Row / Column & Formula Bar */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-nums rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white dark:bg-teal-700">
                {indexToColLabel(selectedCell.c)}
                {selectedCell.r + 1}
              </span>
              <input
                type="text"
                dir="ltr"
                value={selectedCellRaw}
                onChange={(e) => updateCell(selectedCell.r, selectedCell.c, e.target.value)}
                placeholder="=SUM(B2:B10)"
                className="font-mono-nums min-h-[38px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <span className="font-mono-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                = {String(selectedCellEval)}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-1.5">
                {['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT'].map((fn) => (
                  <button
                    key={fn}
                    type="button"
                    onClick={() =>
                      updateCell(selectedCell.r, selectedCell.c, `=${fn}(A1:A5)`)
                    }
                    className="font-mono-nums min-h-[32px] rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:border-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    ={fn}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={addRow}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Rows className="h-3.5 w-3.5" />
                  <span>{pickLang(lang, '+ صف', '+ Ligne', '+ Row')}</span>
                </button>
                <button
                  type="button"
                  onClick={removeSelectedRow}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-800"
                >
                  <span>{pickLang(lang, '- صف', '- Ligne', '- Row')}</span>
                </button>
                <button
                  type="button"
                  onClick={addCol}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Columns className="h-3.5 w-3.5" />
                  <span>{pickLang(lang, '+ عمود', '+ Col.', '+ Col')}</span>
                </button>
                <button
                  type="button"
                  onClick={removeSelectedCol}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-800"
                >
                  <span>{pickLang(lang, '- عمود', '- Col.', '- Col')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Spreadsheet Table */}
          <div className="max-h-[420px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800">
                <tr>
                  <th className="w-10 border border-slate-200 p-2 text-center font-mono-nums text-slate-500 dark:border-slate-700">
                    #
                  </th>
                  {(grid[0] ?? []).map((_, ci) => (
                    <th
                      key={ci}
                      className="min-w-[115px] border border-slate-200 p-2 text-center font-mono-nums font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                    >
                      {indexToColLabel(ci)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.map((row, ri) => (
                  <tr key={ri}>
                    <td className="border border-slate-200 bg-slate-50 p-1.5 text-center font-mono-nums font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                      {ri + 1}
                    </td>
                    {row.map((raw, ci) => {
                      const isSel = selectedCell.r === ri && selectedCell.c === ci;
                      const displayVal = isSel
                        ? raw
                        : String(evaluateSheetCell(raw, grid, ri, ci) ?? '');
                      return (
                        <td
                          key={ci}
                          className={`border p-0 ${
                            isSel
                              ? 'border-teal-700 ring-1 ring-teal-700 dark:border-teal-400'
                              : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <input
                            type="text"
                            value={isSel ? raw : displayVal}
                            onFocus={() => setSelectedCell({ r: ri, c: ci })}
                            onChange={(e) => updateCell(ri, ci, e.target.value)}
                            className="font-mono-nums h-9 w-full bg-transparent px-2 text-xs text-slate-900 outline-none dark:text-slate-100"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Excel Exports */}
          <div className="flex flex-wrap gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportExcel('xlsx', false)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              <span>{pickLang(lang, 'تصدير .xlsx', 'Exporter .xlsx', 'Export .xlsx')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportExcel('csv', false)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Download className="h-4 w-4" />
              <span>{pickLang(lang, 'تصدير .csv', 'Exporter .csv', 'Export .csv')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportExcel('pdf', false)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Download className="h-4 w-4" />
              <span>{pickLang(lang, 'تصدير PDF', 'Exporter PDF', 'Export PDF')}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExportExcel('xlsx', true)}
              className="inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{pickLang(lang, 'حفظ .xlsx في الخزنة', 'Sauver .xlsx dans coffre', 'Save .xlsx to vault')}</span>
            </button>
          </div>
        </section>
      )}

      {/* ==================== PDF + SIGNATURE MODE ==================== */}
      {mode === 'pdf' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={pdfTitle}
                onChange={(e) => setPdfTitle(e.target.value)}
                placeholder={pickLang(lang, 'اسم ملف PDF...', 'Nom du PDF...', 'PDF filename...')}
                className="min-h-[42px] min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <div className="flex flex-wrap gap-2">
                <input
                  ref={pdfImportRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={handleImportPdfFile}
                />
                <button
                  type="button"
                  onClick={() => pdfImportRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Upload className="h-3.5 w-3.5 text-rose-700 dark:text-rose-400" />
                  <span>{pickLang(lang, 'فتح PDF من الجهاز', 'Ouvrir un PDF', 'Open PDF')}</span>
                </button>
                {vaultPdfDocs.length > 0 && (
                  <select
                    value={selectedVaultPdfId}
                    onChange={(e) => void handleOpenVaultPdf(e.target.value)}
                    className="min-h-[40px] max-w-[210px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="">
                      {pickLang(lang, 'أو افتح PDF من الخزنة...', 'Ou PDF du coffre...', 'Or open PDF from vault...')}
                    </option>
                    {vaultPdfDocs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => savePdfDraft(false)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{pickLang(lang, 'حفظ المسودة', 'Brouillon', 'Save draft')}</span>
                </button>
              </div>
            </div>

            {/* Page tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1.5">
                {pdfPages.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActivePdfPageIdx(idx)}
                    className={`font-mono-nums min-h-[36px] rounded-lg border px-3 text-xs font-bold transition-colors ${
                      activePdfPageIdx === idx
                        ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {pickLang(lang, `صفحة ${idx + 1}`, `Page ${idx + 1}`, `Page ${idx + 1}`)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPdfPages((prev) => [...prev, '']);
                    setActivePdfPageIdx(pdfPages.length);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-dashed border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{pickLang(lang, 'صفحة جديدة', 'Page', 'Add page')}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPdfDir((d) => (d === 'rtl' ? 'ltr' : 'rtl'))}
                  className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {pdfDir === 'rtl' ? 'RTL' : 'LTR'}
                </button>
                {pdfPages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPdfPages((prev) => prev.filter((_, i) => i !== activePdfPageIdx));
                      setActivePdfPageIdx((prev) => Math.max(0, prev - 1));
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{pickLang(lang, 'حذف الصفحة', 'Suppr.', 'Remove')}</span>
                  </button>
                )}
              </div>
            </div>

            <textarea
              rows={11}
              dir={pdfDir}
              value={pdfPages[activePdfPageIdx] ?? ''}
              onChange={(e) => {
                const nextText = e.target.value;
                setPdfPages((prev) =>
                  prev.map((pg, idx) => (idx === activePdfPageIdx ? nextText : pg))
                );
              }}
              placeholder={pickLang(
                lang,
                'محتوى الصفحة القابل للتعديل...',
                'Contenu de la page modifiable...',
                'Editable page content...'
              )}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </section>

          {/* Digital Signature Pad */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PenTool className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {pickLang(
                    lang,
                    'التوقيع الرقمي والختم على آخر صفحة',
                    'Signature numérique sur la dernière page',
                    'Digital signature on last page'
                  )}
                </h3>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={includeSignature}
                  onChange={(e) => setIncludeSignature(e.target.checked)}
                  className="h-4 w-4 rounded accent-teal-700"
                />
                <span>{pickLang(lang, 'إدراج التوقيع في PDF', 'Inclure signature', 'Include signature')}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span>{pickLang(lang, 'اسم الموقّع', 'Nom du signataire', 'Signer name')}</span>
                <input
                  type="text"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </label>
              <div className="flex items-end justify-between gap-2">
                <div className="flex items-center gap-2">
                  {[
                    { c: '#0F172A', label: pickLang(lang, 'أسود', 'Noir', 'Black') },
                    { c: '#1D4ED8', label: pickLang(lang, 'أزرق', 'Bleu', 'Blue') },
                    { c: '#0F766E', label: pickLang(lang, 'أخضر', 'Vert', 'Green') },
                  ].map((pen) => (
                    <button
                      key={pen.c}
                      type="button"
                      onClick={() => setSigPenColor(pen.c)}
                      className={`h-8 w-8 rounded-full border-2 ${
                        sigPenColor === pen.c ? 'border-amber-500 scale-110' : 'border-slate-300'
                      }`}
                      style={{ backgroundColor: pen.c }}
                      aria-label={pen.label}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={clearSignature}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span>{pickLang(lang, 'مسح التوقيع', 'Effacer', 'Clear')}</span>
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-dashed border-slate-300 bg-white dark:border-slate-700">
              <canvas
                ref={sigCanvasRef}
                width={700}
                height={180}
                onPointerDown={startSigDraw}
                onPointerMove={moveSigDraw}
                onPointerUp={endSigDraw}
                onPointerCancel={endSigDraw}
                className="h-36 w-full touch-none cursor-crosshair bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                {deviceFingerprint
                  ? pickLang(
                      lang,
                      `بصمة الجهاز الموقّعة: ${deviceFingerprint}`,
                      `Empreinte appareil : ${deviceFingerprint}`,
                      `Device fingerprint: ${deviceFingerprint}`
                    )
                  : pickLang(
                      lang,
                      'ارسم توقيعك بالإصبع أو الفأرة في المساحة البيضاء أعلاه.',
                      'Dessinez votre signature ci-dessus.',
                      'Draw your signature in the box above.'
                    )}
              </span>
              {signatureDataUrl && (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  {pickLang(lang, 'التوقيع جاهز', 'Signature prête', 'Signature ready')}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleExportSignedPdf(true)}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <FolderPlus className="h-4 w-4" />
                <span>
                  {pickLang(
                    lang,
                    `حفظ PDF (${pdfPages.length} ص) في الخزنة`,
                    `Enregistrer PDF (${pdfPages.length} p.) dans coffre`,
                    `Save PDF (${pdfPages.length} p.) to vault`
                  )}
                </span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleExportSignedPdf(false)}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-4 w-4" />
                <span>{pickLang(lang, 'تنزيل PDF موقّع', 'Télécharger PDF signé', 'Download signed PDF')}</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
