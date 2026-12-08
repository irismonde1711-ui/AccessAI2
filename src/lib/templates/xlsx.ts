// The same idea as docx.ts, for spreadsheets.
//
// Excel keeps most cell text in a single shared-strings table and has the
// sheets point into it, so a template's blanks nearly always live in
// xl/sharedStrings.xml. Older or simpler files inline the text in the sheet
// instead, so both are searched and only the parts that actually change are
// rewritten. Formulas, formats, column widths, data validation and the
// dropdown lists these matrices rely on are never touched.

import { readEntryText, readZip, writeZip, type ZipEntry } from "./zip";

const SHARED_STRINGS = "xl/sharedStrings.xml";

export type Blank = {
  id: number;
  placeholder: string;
  context: string;
};

const PLACEHOLDER = /<[^<>\n]{2,80}>|\[[^[\]\n]{2,80}\]|_{3,}/g;

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function encodeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

type TextNode = { start: number; end: number; text: string };

/** Every <t> node — the element both shared strings and inline strings use. */
function textNodes(xml: string): TextNode[] {
  const nodes: TextNode[] = [];
  const pattern = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    nodes.push({ start: match.index, end: match.index + match[0].length, text: match[1] });
  }
  return nodes;
}

type Occurrence = {
  placeholder: string;
  context: string;
  part: string;
  nodeStart: number;
  from: number;
  to: number;
  /** Which <t> node this was, counted through the part, so the cell can be found. */
  nodeIndex: number;
};

function findOccurrences(parts: Array<{ name: string; xml: string }>): Occurrence[] {
  const occurrences: Occurrence[] = [];
  for (const part of parts) {
    const nodes = textNodes(part.xml);
    for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex++) {
      const node = nodes[nodeIndex];
      const decoded = decodeXml(node.text);
      PLACEHOLDER.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = PLACEHOLDER.exec(decoded)) !== null) {
        occurrences.push({
          placeholder: match[0],
          context: decoded.trim().slice(0, 200),
          part: part.name,
          nodeStart: node.start,
          from: match.index,
          to: match.index + match[0].length,
          nodeIndex,
        });
      }
    }
  }
  return occurrences;
}

// In a spreadsheet the question is almost never in the same cell as the
// blank - it is the label beside it. "Assessor" sits in A5 and the row of
// underscores in B5, so a blank on its own means nothing until the cell to
// its left (or the heading above it) is read as well.

type Grid = {
  /** Cell reference -> the text that cell shows. */
  text: Map<string, string>;
  /** Shared-string index -> the first cell that uses it. */
  cellOfSharedString: Map<number, string>;
};

function splitRef(ref: string): { column: string; row: number } | null {
  const match = /^([A-Z]+)(\d+)$/.exec(ref);
  return match ? { column: match[1], row: Number(match[2]) } : null;
}

function columnBefore(column: string): string | null {
  // Walks the base-26 column names backwards: B -> A, AA -> Z.
  const letters = column.split("");
  for (let i = letters.length - 1; i >= 0; i--) {
    if (letters[i] !== "A") {
      letters[i] = String.fromCharCode(letters[i].charCodeAt(0) - 1);
      return letters.join("");
    }
    letters[i] = "Z";
    if (i === 0) return letters.join("").slice(1) || null;
  }
  return null;
}

function buildGrid(
  sharedStrings: string[],
  sheets: Array<{ name: string; xml: string }>,
): Grid {
  const text = new Map<string, string>();
  const cellOfSharedString = new Map<number, string>();
  const cellPattern = /<c\s[^>]*r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g;

  for (const sheet of sheets) {
    let match: RegExpExecArray | null;
    while ((match = cellPattern.exec(sheet.xml)) !== null) {
      const [, ref, attributes, body] = match;
      const type = /(?:^|\s)t="([^"]+)"/.exec(attributes)?.[1];
      if (type === "s") {
        const index = Number(/<v>(\d+)<\/v>/.exec(body)?.[1]);
        if (!Number.isNaN(index)) {
          text.set(ref, sharedStrings[index] ?? "");
          if (!cellOfSharedString.has(index)) cellOfSharedString.set(index, ref);
        }
      } else if (type === "inlineStr") {
        text.set(ref, decodeXml(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? ""));
      } else {
        const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (value !== undefined) text.set(ref, decodeXml(value));
      }
    }
  }
  return { text, cellOfSharedString };
}

/** The label a person would read as the question for this cell. */
function labelNear(grid: Grid, ref: string): string | null {
  const position = splitRef(ref);
  if (!position) return null;

  const left = columnBefore(position.column);
  if (left) {
    const beside = grid.text.get(`${left}${position.row}`)?.trim();
    if (beside && !/^[_\s]*$/.test(beside)) return beside;
  }
  // Nothing to the left: try the column heading, scanning a few rows up.
  for (let row = position.row - 1; row >= Math.max(1, position.row - 5); row--) {
    const above = grid.text.get(`${position.column}${row}`)?.trim();
    if (above && !/^[_\s]*$/.test(above)) return above;
  }
  return null;
}

async function textParts(file: Blob): Promise<{ entries: ZipEntry[]; parts: Array<{ name: string; xml: string }> }> {
  const entries = readZip(new Uint8Array(await file.arrayBuffer()));
  const wanted = entries.filter(
    (e) => e.name === SHARED_STRINGS || /^xl\/worksheets\/[^/]+\.xml$/.test(e.name),
  );
  if (wanted.length === 0) throw new Error("That doesn't look like an Excel workbook.");
  const parts = [];
  for (const entry of wanted) parts.push({ name: entry.name, xml: await readEntryText(entry) });
  return { entries, parts };
}

export async function readXlsxBlanks(file: Blob): Promise<Blank[]> {
  const { parts } = await textParts(file);
  const occurrences = findOccurrences(parts);

  const sharedPart = parts.find((p) => p.name === SHARED_STRINGS);
  const sheets = parts.filter((p) => p.name !== SHARED_STRINGS);
  const sharedStrings = sharedPart ? textNodes(sharedPart.xml).map((n) => decodeXml(n.text)) : [];
  const grid = buildGrid(sharedStrings, sheets);

  return occurrences.map((occurrence, index) => {
    let context = occurrence.context;
    if (occurrence.part === SHARED_STRINGS) {
      const ref = grid.cellOfSharedString.get(occurrence.nodeIndex);
      const label = ref ? labelNear(grid, ref) : null;
      if (label) context = label;
    }
    return { id: index + 1, placeholder: occurrence.placeholder, context };
  });
}

export async function fillXlsx(file: Blob, values: Record<number, string>): Promise<Blob> {
  const { entries, parts } = await textParts(file);
  const occurrences = findOccurrences(parts);

  // part -> node offset -> the edits inside that node
  const edits = new Map<string, Map<number, Array<{ from: number; to: number; text: string }>>>();
  occurrences.forEach((occurrence, index) => {
    const value = values[index + 1];
    if (value === undefined || value === "") return;
    const byNode = edits.get(occurrence.part) ?? new Map();
    const list = byNode.get(occurrence.nodeStart) ?? [];
    list.push({ from: occurrence.from, to: occurrence.to, text: value });
    byNode.set(occurrence.nodeStart, list);
    edits.set(occurrence.part, byNode);
  });

  if (edits.size === 0) return file;

  const replacements: Record<string, string> = {};
  for (const part of parts) {
    const byNode = edits.get(part.name);
    if (!byNode) continue;

    let out = "";
    let cursor = 0;
    for (const node of textNodes(part.xml)) {
      const list = byNode.get(node.start);
      if (!list) continue;
      const decoded = decodeXml(node.text);
      let text = "";
      let at = 0;
      for (const edit of list.sort((a, b) => a.from - b.from)) {
        text += decoded.slice(at, edit.from) + edit.text;
        at = edit.to;
      }
      text += decoded.slice(at);
      out += part.xml.slice(cursor, node.start) + `<t xml:space="preserve">${encodeXml(text)}</t>`;
      cursor = node.end;
    }
    replacements[part.name] = out + part.xml.slice(cursor);
  }

  const patched = writeZip(entries, replacements);
  return new Blob([patched], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
