// Filling a Word template without rebuilding it.
//
// The previous approach read a document, turned it into markdown and wrote a
// fresh file from that: the words survived, the document did not. Here only
// the placeholder text inside word/document.xml changes, so the file that
// comes back is the author's own — their styles, their table borders, their
// headers and footers, their numbering.
//
// The awkward part is that Word splits a run of text wherever it likes. A
// single "<insert agency name>" is routinely stored as four separate <w:t>
// nodes, so placeholders have to be found in the joined text of a paragraph
// and then written back across whichever nodes they happened to span.

import { readEntryText, readZip, writeZip, type ZipEntry } from "./zip";

const DOCUMENT_PART = "word/document.xml";

export type Blank = {
  id: number;
  /** The placeholder exactly as the template writes it. */
  placeholder: string;
  /** The sentence it sits in, so the question can be asked in context. */
  context: string;
};

// Angle and square brackets are how these templates mark a blank; a run of
// underscores is how a printed form does. Kept tight so a cross-reference
// like [2018] or an arrow in prose is not mistaken for a field to fill.
const PLACEHOLDER = /<[^<>\n]{2,80}>|\[[^[\]\n]{2,80}\]|_{3,}/g;

type TextNode = { start: number; end: number; text: string };

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function encodeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Every <w:t> node in the part, in document order, with its span in the XML. */
function textNodes(xml: string): TextNode[] {
  const nodes: TextNode[] = [];
  const pattern = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    nodes.push({ start: match.index, end: match.index + match[0].length, text: match[1] ?? "" });
  }
  return nodes;
}

/** Paragraph boundaries, so a placeholder is never matched across two of them. */
function paragraphRanges(xml: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const pattern = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:p(?:\s[^>]*)?\/>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

type Occurrence = {
  placeholder: string;
  context: string;
  /** Which <w:t> nodes it covers, and the slice of each one it takes. */
  spans: Array<{ node: TextNode; from: number; to: number }>;
};

function findOccurrences(xml: string): Occurrence[] {
  const nodes = textNodes(xml);
  const occurrences: Occurrence[] = [];

  for (const [paragraphStart, paragraphEnd] of paragraphRanges(xml)) {
    const inParagraph = nodes.filter((n) => n.start >= paragraphStart && n.end <= paragraphEnd);
    if (inParagraph.length === 0) continue;

    // Joined text, plus where each node begins within it.
    let joined = "";
    const offsets: number[] = [];
    for (const node of inParagraph) {
      offsets.push(joined.length);
      joined += decodeXml(node.text);
    }

    PLACEHOLDER.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PLACEHOLDER.exec(joined)) !== null) {
      const from = match.index;
      const to = from + match[0].length;
      const spans: Occurrence["spans"] = [];
      for (let i = 0; i < inParagraph.length; i++) {
        const nodeStart = offsets[i];
        const nodeEnd = nodeStart + decodeXml(inParagraph[i].text).length;
        if (nodeEnd <= from || nodeStart >= to) continue;
        spans.push({
          node: inParagraph[i],
          from: Math.max(0, from - nodeStart),
          to: Math.min(nodeEnd - nodeStart, to - nodeStart),
        });
      }
      if (spans.length === 0) continue;
      occurrences.push({
        placeholder: match[0],
        context: joined.trim().slice(0, 200),
        spans,
      });
    }
  }
  return occurrences;
}

async function documentPart(file: Blob): Promise<{ entries: ZipEntry[]; xml: string }> {
  const entries = readZip(new Uint8Array(await file.arrayBuffer()));
  const entry = entries.find((e) => e.name === DOCUMENT_PART);
  if (!entry) throw new Error("That doesn't look like a Word document.");
  return { entries, xml: await readEntryText(entry) };
}

/** The blanks a Word template contains, numbered in the order they appear. */
export async function readDocxBlanks(file: Blob): Promise<Blank[]> {
  const { xml } = await documentPart(file);
  return findOccurrences(xml).map((o, index) => ({
    id: index + 1,
    placeholder: o.placeholder,
    context: o.context,
  }));
}

/**
 * Writes the answers into the template and returns the same file with the
 * blanks filled. Blanks with no answer are left exactly as they were.
 */
export async function fillDocx(file: Blob, values: Record<number, string>): Promise<Blob> {
  const { entries, xml } = await documentPart(file);
  const occurrences = findOccurrences(xml);

  // Each node's replacement text is built up first, because one node can hold
  // more than one placeholder and the edits must not move each other. Keyed by
  // the node's offset in the XML rather than the object, since the nodes are
  // re-scanned below and would not be the same objects.
  const edits = new Map<number, Array<{ from: number; to: number; text: string }>>();
  occurrences.forEach((occurrence, index) => {
    const value = values[index + 1];
    if (value === undefined || value === "") return;
    occurrence.spans.forEach((span, spanIndex) => {
      const list = edits.get(span.node.start) ?? [];
      // The whole answer goes in the first node the placeholder touched, so it
      // keeps that run's formatting; the rest of the span is removed.
      list.push({ from: span.from, to: span.to, text: spanIndex === 0 ? value : "" });
      edits.set(span.node.start, list);
    });
  });

  if (edits.size === 0) return file;

  let out = "";
  let cursor = 0;
  for (const node of textNodes(xml)) {
    const list = edits.get(node.start);
    if (!list) continue;

    const decoded = decodeXml(node.text);
    let text = "";
    let at = 0;
    for (const edit of list.sort((a, b) => a.from - b.from)) {
      text += decoded.slice(at, edit.from) + edit.text;
      at = edit.to;
    }
    text += decoded.slice(at);

    // Answers often start or end with a space once a placeholder is gone, and
    // Word drops those unless the node says to keep them.
    out += xml.slice(cursor, node.start) + `<w:t xml:space="preserve">${encodeXml(text)}</w:t>`;
    cursor = node.end;
  }
  out += xml.slice(cursor);

  const patched = writeZip(entries, { [DOCUMENT_PART]: out });
  return new Blob([patched], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}
