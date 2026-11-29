/**
 * GEDCOM 5.5.1 line lexer: turns raw text into a tree of nodes.
 *
 * Tolerant of what real exports contain: a UTF-8 BOM, CR / LF / CRLF line
 * endings, leading indentation, xrefs with punctuation (Ancestry uses
 * `@S-123456@`), and blank or malformed lines (reported, not fatal).
 * CONC/CONT continuation lines are folded into their parent's value.
 */

export interface GedcomNode {
  level: number;
  tag: string;
  xref?: string;
  value: string;
  children: GedcomNode[];
  line: number;
  /** Set once the parser reads or preserves this node; unused nodes are reported as dropped. */
  used?: boolean;
}

export interface LexResult {
  records: GedcomNode[];
  warnings: string[];
  lineCount: number;
}

// `[\s\S]*` rather than `.*`: Ancestry note text can contain U+2028/U+2029, which `.` does not match.
const LINE_RE = /^[ \t]*(\d{1,2})[ \t]+(?:(@[^@\s][^@]*@)[ \t]+)?([A-Za-z0-9_]+)(?:[ \t]([\s\S]*))?$/;

const MAX_WARNINGS = 200;

export function stripXref(value: string | undefined): string {
  if (!value) return '';
  const trimmed = value.trim();
  return trimmed.startsWith('@') && trimmed.endsWith('@') && trimmed.length > 2
    ? trimmed.slice(1, -1)
    : trimmed;
}

export function isPointer(value: string | undefined): boolean {
  if (!value) return false;
  return /^@[^@\s][^@]*@$/.test(value.trim());
}

export function lexGedcom(content: string): LexResult {
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const rawLines = text.split(/\r\n|\r|\n/);
  const records: GedcomNode[] = [];
  const warnings: string[] = [];
  const stack: GedcomNode[] = [];
  let warningOverflow = 0;

  const warn = (msg: string) => {
    if (warnings.length < MAX_WARNINGS) warnings.push(msg);
    else warningOverflow++;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (!raw.trim()) continue;
    const match = LINE_RE.exec(raw);
    if (!match) {
      warn(`Line ${i + 1}: could not parse "${raw.slice(0, 60)}"`);
      continue;
    }

    const level = Number(match[1]);
    const xref = match[2] ? stripXref(match[2]) : undefined;
    const tag = match[3].toUpperCase();
    const value = match[4] ?? '';

    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }

    if (tag === 'CONC' || tag === 'CONT') {
      const parent = stack[stack.length - 1];
      if (!parent) {
        warn(`Line ${i + 1}: ${tag} without a parent line`);
        continue;
      }
      parent.value += tag === 'CONT' ? `\n${value}` : value;
      continue;
    }

    const node: GedcomNode = { level, tag, xref, value, children: [], line: i + 1 };

    if (level === 0) {
      records.push(node);
    } else {
      const parent = stack[stack.length - 1];
      if (!parent) {
        warn(`Line ${i + 1}: level ${level} line has no level-0 record`);
        continue;
      }
      if (level > parent.level + 1) {
        warn(`Line ${i + 1}: level jumps from ${parent.level} to ${level}`);
      }
      parent.children.push(node);
    }
    stack.push(node);
  }

  if (warningOverflow > 0) {
    warnings.push(`…and ${warningOverflow} more parse warnings`);
  }

  return { records, warnings, lineCount: rawLines.length };
}

export function child(node: GedcomNode, tag: string): GedcomNode | undefined {
  const found = node.children.find((c) => c.tag === tag);
  if (found) found.used = true;
  return found;
}

export function children(node: GedcomNode, tag: string): GedcomNode[] {
  const found = node.children.filter((c) => c.tag === tag);
  for (const c of found) c.used = true;
  return found;
}

export function childValue(node: GedcomNode, tag: string): string {
  return child(node, tag)?.value.trim() ?? '';
}

/** Serialize a node subtree back to GEDCOM lines, splitting long values with CONT/CONC. */
export function serializeNode(node: GedcomNode, baseLevel = node.level): string[] {
  const lines: string[] = [];
  const write = (n: GedcomNode, level: number) => {
    lines.push(...formatLine(level, n.tag, n.value, n.xref));
    for (const c of n.children) write(c, level + 1);
  };
  write(node, baseLevel);
  return lines;
}

const MAX_LINE_VALUE = 200;

/** Format one tag (and its value) as one or more GEDCOM lines. */
export function formatLine(
  level: number,
  tag: string,
  value?: string | null,
  xref?: string
): string[] {
  const prefix = `${level}${xref ? ` @${xref}@` : ''} ${tag}`;
  if (value === undefined || value === null || value === '') return [prefix];

  const segments = value.replace(/\r\n|\r/g, '\n').split('\n');
  const lines: string[] = [];
  segments.forEach((segment, index) => {
    const chunks = chunkValue(segment);
    chunks.forEach((chunk, chunkIndex) => {
      if (index === 0 && chunkIndex === 0) {
        lines.push(chunk ? `${prefix} ${chunk}` : prefix);
      } else if (chunkIndex === 0) {
        lines.push(chunk ? `${level + 1} CONT ${chunk}` : `${level + 1} CONT`);
      } else {
        lines.push(`${level + 1} CONC ${chunk}`);
      }
    });
  });
  return lines;
}

function chunkValue(value: string): string[] {
  if (value.length <= MAX_LINE_VALUE) return [value];
  const chunks: string[] = [];
  let rest = value;
  while (rest.length > MAX_LINE_VALUE) {
    // Never split before or after a space: many readers trim CONC values.
    let cut = MAX_LINE_VALUE;
    while (cut > 1 && (rest[cut] === ' ' || rest[cut - 1] === ' ')) cut--;
    if (cut <= 1) cut = MAX_LINE_VALUE;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  chunks.push(rest);
  return chunks;
}
