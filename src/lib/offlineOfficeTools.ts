import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import mammoth from 'mammoth/mammoth.browser';
import * as XLSX from 'xlsx';
import { RenderedPageBlock } from './offlinePdfTools';

const ALLOWED_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'UL',
  'OL',
  'LI',
  'BR',
  'DIV',
  'SPAN',
]);

export function sanitizeImportedHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  const cleanNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent ?? '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT') {
      return null;
    }

    const safeEl = ALLOWED_TAGS.has(tag)
      ? document.createElement(tag.toLowerCase())
      : document.createElement('span');

    const align = el.style?.textAlign;
    if (align === 'left' || align === 'right' || align === 'center') {
      safeEl.style.textAlign = align;
    }
    const dir = el.getAttribute('dir');
    if (dir === 'rtl' || dir === 'ltr') {
      safeEl.setAttribute('dir', dir);
    }

    for (const child of Array.from(el.childNodes)) {
      const cleaned = cleanNode(child);
      if (cleaned) safeEl.appendChild(cleaned);
    }
    return safeEl;
  };

  const wrapper = document.createElement('div');
  for (const child of Array.from(doc.body.childNodes)) {
    const cleaned = cleanNode(child);
    if (cleaned) wrapper.appendChild(cleaned);
  }
  return wrapper.innerHTML || '<p></p>';
}

export async function importWordOrTextFile(file: File): Promise<{
  html: string;
  title: string;
}> {
  const baseTitle = file.name.replace(/\.[^.]+$/, '');
  if (file.name.toLowerCase().endsWith('.docx')) {
    const buf = await file.arrayBuffer();
    const res = await mammoth.convertToHtml({ arrayBuffer: buf });
    return {
      html: sanitizeImportedHtml(res.value),
      title: baseTitle,
    };
  }

  const text = await file.text();
  const paragraphs = text
    .split(/\r?\n/)
    .map((line) => {
      const esc = line
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return `<p>${esc || '<br />'}</p>`;
    })
    .join('');

  return {
    html: paragraphs || '<p></p>',
    title: baseTitle,
  };
}

function collectRuns(
  node: Node,
  inherited: { bold?: boolean; italic?: boolean; underline?: boolean },
  dir: 'rtl' | 'ltr'
): TextRun[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    if (!text) return [];
    return [
      new TextRun({
        text,
        bold: inherited.bold,
        italics: inherited.italic,
        underline: inherited.underline ? {} : undefined,
        rightToLeft: dir === 'rtl',
      }),
    ];
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') {
    return [new TextRun({ break: 1 })];
  }

  const nextStyle = {
    bold: inherited.bold || tag === 'STRONG' || tag === 'B',
    italic: inherited.italic || tag === 'EM' || tag === 'I',
    underline: inherited.underline || tag === 'U',
  };

  const runs: TextRun[] = [];
  for (const child of Array.from(el.childNodes)) {
    runs.push(...collectRuns(child, nextStyle, dir));
  }
  return runs;
}

function mapAlign(align: string | undefined, dir: 'rtl' | 'ltr') {
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'left') return AlignmentType.LEFT;
  if (align === 'right') return AlignmentType.RIGHT;
  return dir === 'rtl' ? AlignmentType.RIGHT : AlignmentType.LEFT;
}

export async function exportHtmlToDocxBlob(
  html: string,
  title: string,
  dir: 'rtl' | 'ltr'
): Promise<Blob> {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(html, 'text/html');
  const paragraphs: Paragraph[] = [];

  if (title.trim()) {
    paragraphs.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        alignment: dir === 'rtl' ? AlignmentType.RIGHT : AlignmentType.LEFT,
        bidirectional: dir === 'rtl',
        children: [
          new TextRun({
            text: title.trim(),
            bold: true,
            rightToLeft: dir === 'rtl',
          }),
        ],
      })
    );
  }

  const pushElement = (el: HTMLElement) => {
    const tag = el.tagName.toUpperCase();
    const elAlign = el.style?.textAlign;

    if (tag === 'UL' || tag === 'OL') {
      const items = Array.from(el.children).filter(
        (c) => c.tagName.toUpperCase() === 'LI'
      ) as HTMLElement[];
      items.forEach((li, idx) => {
        const runs = collectRuns(li, {}, dir);
        const prefix = tag === 'UL' ? '• ' : `${idx + 1}. `;
        paragraphs.push(
          new Paragraph({
            alignment: mapAlign(li.style?.textAlign || elAlign, dir),
            bidirectional: dir === 'rtl',
            children: [
              new TextRun({ text: prefix, bold: true, rightToLeft: dir === 'rtl' }),
              ...(runs.length > 0
                ? runs
                : [new TextRun({ text: li.textContent ?? '', rightToLeft: dir === 'rtl' })]),
            ],
          })
        );
      });
      return;
    }

    const heading =
      tag === 'H1'
        ? HeadingLevel.HEADING_1
        : tag === 'H2'
          ? HeadingLevel.HEADING_2
          : tag === 'H3' || tag === 'H4'
            ? HeadingLevel.HEADING_3
            : undefined;

    const runs = collectRuns(el, { bold: Boolean(heading) }, dir);
    paragraphs.push(
      new Paragraph({
        heading,
        alignment: mapAlign(elAlign, dir),
        bidirectional: dir === 'rtl',
        children:
          runs.length > 0
            ? runs
            : [new TextRun({ text: el.textContent ?? '', rightToLeft: dir === 'rtl' })],
      })
    );
  };

  for (const node of Array.from(parsed.body.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      paragraphs.push(
        new Paragraph({
          alignment: dir === 'rtl' ? AlignmentType.RIGHT : AlignmentType.LEFT,
          bidirectional: dir === 'rtl',
          children: [new TextRun({ text: node.textContent.trim(), rightToLeft: dir === 'rtl' })],
        })
      );
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      pushElement(node as HTMLElement);
    }
  }

  if (paragraphs.length === 0) {
    paragraphs.push(new Paragraph({ text: '' }));
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: paragraphs,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export function htmlToRenderedBlocks(html: string): RenderedPageBlock[] {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(html, 'text/html');
  const blocks: RenderedPageBlock[] = [];

  for (const node of Array.from(parsed.body.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent?.trim();
      if (txt) blocks.push({ kind: 'body', text: txt });
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    const align =
      el.style?.textAlign === 'center' ||
      el.style?.textAlign === 'left' ||
      el.style?.textAlign === 'right'
        ? (el.style.textAlign as 'center' | 'left' | 'right')
        : undefined;

    if (tag === 'UL' || tag === 'OL') {
      const lis = Array.from(el.children).filter(
        (c) => c.tagName.toUpperCase() === 'LI'
      ) as HTMLElement[];
      lis.forEach((li, idx) => {
        blocks.push({
          kind: tag === 'UL' ? 'bullet' : 'numbered',
          indexNumber: idx + 1,
          text: li.textContent ?? '',
          align,
        });
      });
      continue;
    }

    const kind =
      tag === 'H1'
        ? 'h1'
        : tag === 'H2'
          ? 'h2'
          : tag === 'H3' || tag === 'H4'
            ? 'h3'
            : 'body';
    const hasBold = Boolean(el.querySelector('strong, b'));
    const hasItalic = Boolean(el.querySelector('em, i'));
    const hasUnderline = Boolean(el.querySelector('u'));

    blocks.push({
      kind,
      text: el.textContent ?? '',
      align,
      bold: hasBold,
      italic: hasItalic,
      underline: hasUnderline,
    });
  }

  return blocks;
}

/**
 * Spreadsheet Formula Engine (100% Offline, Safe Recursive-Descent Parser)
 * Supports: SUM, AVERAGE/AVG, MIN, MAX, COUNT, cell references (A1), ranges (A1:C5), + - * / ()
 */
export function colLabelToIndex(label: string): number {
  let idx = 0;
  const upper = label.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function indexToColLabel(index: number): string {
  let label = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  return {
    col: colLabelToIndex(m[1]),
    row: Number(m[2]) - 1,
  };
}

function getNumericRangeValues(
  startRef: string,
  endRef: string,
  grid: string[][],
  visited: Set<string>
): number[] {
  const start = parseCellRef(startRef);
  const end = parseCellRef(endRef);
  if (!start || !end) return [];
  const rMin = Math.max(0, Math.min(start.row, end.row));
  const rMax = Math.min(grid.length - 1, Math.max(start.row, end.row));
  const cMin = Math.max(0, Math.min(start.col, end.col));
  const cMax = Math.max(start.col, end.col);

  const vals: number[] = [];
  for (let r = rMin; r <= rMax; r++) {
    for (let c = cMin; c <= cMax; c++) {
      const raw = grid[r]?.[c] ?? '';
      if (raw === '') continue;
      const evaluated = evaluateCellInternal(raw, grid, visited, `${r}:${c}`);
      const num = typeof evaluated === 'number' ? evaluated : Number(evaluated);
      if (Number.isFinite(num)) {
        vals.push(num);
      }
    }
  }
  return vals;
}

function evaluateArithmetic(expr: string): number {
  let pos = 0;
  const s = expr.replace(/\s+/g, '');

  const parseExpr = (): number => {
    let left = parseTerm();
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
      const op = s[pos++];
      const right = parseFactor();
      if (op === '/' && right === 0) throw new Error('DIV0');
      left = op === '*' ? left * right : left / right;
    }
    return left;
  };

  const parseFactor = (): number => {
    if (s[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (s[pos] === '-') {
      pos++;
      return -parseFactor();
    }
    if (s[pos] === '(') {
      pos++;
      const val = parseExpr();
      if (s[pos] === ')') pos++;
      return val;
    }
    const start = pos;
    while (pos < s.length && /[\d.]/.test(s[pos])) {
      pos++;
    }
    if (start === pos) throw new Error('NaN');
    const num = Number(s.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('NaN');
    return num;
  };

  const res = parseExpr();
  if (pos < s.length) throw new Error('Syntax');
  return res;
}

function evaluateCellInternal(
  raw: string,
  grid: string[][],
  visited: Set<string>,
  selfKey?: string
): string | number {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('=')) {
    const asNum = Number(trimmed);
    return trimmed !== '' && Number.isFinite(asNum) ? asNum : raw;
  }

  if (selfKey) {
    if (visited.has(selfKey)) return '#CYCLE!';
    visited.add(selfKey);
  }

  try {
    let expr = trimmed.slice(1).trim();

    // Resolve Excel functions: SUM, AVERAGE/AVG, MIN, MAX, COUNT
    const fnRegex = /\b(SUM|AVERAGE|AVG|MIN|MAX|COUNT)\s*\(([^()]*)\)/gi;
    let guard = 0;
    while (fnRegex.test(expr) && guard < 12) {
      guard++;
      expr = expr.replace(fnRegex, (_match, fnName: string, argsRaw: string) => {
        const nums: number[] = [];
        for (const token of argsRaw.split(',')) {
          const part = token.trim();
          if (!part) continue;
          if (part.includes(':')) {
            const [a, b] = part.split(':');
            nums.push(...getNumericRangeValues(a, b, grid, new Set(visited)));
          } else {
            const ref = parseCellRef(part);
            if (ref) {
              const cellRaw = grid[ref.row]?.[ref.col] ?? '';
              if (cellRaw !== '') {
                const v = evaluateCellInternal(
                  cellRaw,
                  grid,
                  new Set(visited),
                  `${ref.row}:${ref.col}`
                );
                const n = typeof v === 'number' ? v : Number(v);
                if (Number.isFinite(n)) nums.push(n);
              }
            } else {
              const n = Number(part);
              if (Number.isFinite(n)) nums.push(n);
            }
          }
        }

        const upperFn = fnName.toUpperCase();
        if (upperFn === 'COUNT') return String(nums.length);
        if (nums.length === 0) return '0';
        if (upperFn === 'SUM') return String(nums.reduce((a, b) => a + b, 0));
        if (upperFn === 'AVERAGE' || upperFn === 'AVG')
          return String(nums.reduce((a, b) => a + b, 0) / nums.length);
        if (upperFn === 'MIN') return String(Math.min(...nums));
        if (upperFn === 'MAX') return String(Math.max(...nums));
        return '0';
      });
    }

    // Replace remaining standalone cell references like A1, B2
    expr = expr.replace(/\$?[A-Z]{1,3}\$?\d+/gi, (token) => {
      const ref = parseCellRef(token);
      if (!ref) return '0';
      const cellRaw = grid[ref.row]?.[ref.col] ?? '';
      if (cellRaw === '') return '0';
      const v = evaluateCellInternal(cellRaw, grid, new Set(visited), `${ref.row}:${ref.col}`);
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? String(n) : '0';
    });

    const result = evaluateArithmetic(expr);
    return Number.isInteger(result) ? result : Number(result.toFixed(4));
  } catch (err) {
    if (err instanceof Error && err.message === 'DIV0') return '#DIV/0!';
    return '#ERR!';
  }
}

export function evaluateSheetCell(
  raw: string,
  grid: string[][],
  rowIdx?: number,
  colIdx?: number
): string | number {
  return evaluateCellInternal(
    raw,
    grid,
    new Set(),
    rowIdx !== undefined && colIdx !== undefined ? `${rowIdx}:${colIdx}` : undefined
  );
}

export async function importSpreadsheetFile(file: File): Promise<{
  grid: string[][];
  title: string;
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : { s: { r: 0, c: 0 }, e: { r: 14, c: 7 } };
  const rows = Math.max(12, range.e.r + 1);
  const cols = Math.max(6, range.e.c + 1);

  const grid: string[][] = [];
  for (let r = 0; r < rows; r++) {
    const rowArr: string[] = [];
    for (let c = 0; c < cols; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      if (!cell) {
        rowArr.push('');
      } else if (cell.f) {
        rowArr.push(`=${cell.f}`);
      } else {
        rowArr.push(cell.v !== undefined && cell.v !== null ? String(cell.v) : '');
      }
    }
    grid.push(rowArr);
  }

  return {
    grid,
    title: file.name.replace(/\.[^.]+$/, ''),
  };
}

export function exportSpreadsheetToXlsxBlob(
  grid: string[][],
  sheetTitle = 'Sheet1'
): Blob {
  const aoa: Array<Array<XLSX.CellObject | string | number>> = grid.map((row, r) =>
    row.map((raw, c) => {
      const trimmed = raw.trim();
      if (trimmed.startsWith('=')) {
        const evalVal = evaluateSheetCell(trimmed, grid, r, c);
        return {
          t: typeof evalVal === 'number' ? 'n' : 's',
          f: trimmed.slice(1),
          v: evalVal,
        } as XLSX.CellObject;
      }
      const num = Number(trimmed);
      if (trimmed !== '' && Number.isFinite(num)) {
        return num;
      }
      return raw;
    })
  );

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle.slice(0, 31) || 'Feuille1');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function exportSpreadsheetToCsvBlob(grid: string[][]): Blob {
  const lines = grid.map((row, r) =>
    row
      .map((raw, c) => {
        const val = String(evaluateSheetCell(raw, grid, r, c) ?? '');
        const escaped = val.replace(/"/g, '""');
        return /[",\n\r;]/.test(escaped) ? `"${escaped}"` : escaped;
      })
      .join(',')
  );
  // Prefix UTF-8 BOM for Arabic/French Excel compatibility
  return new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
}
