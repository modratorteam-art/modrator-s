import bidiFactory from "bidi-js";

const bidi = bidiFactory();

export interface BidiRun {
  text: string;
  isRtl: boolean;
}

export function sanitizePdfText(text: string): string {
  return Array.from(text)
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (
        codePoint >= 0x20 &&
        codePoint !== 0x7f &&
        !(codePoint >= 0x80 && codePoint <= 0x9f) &&
        !(codePoint >= 0x1f300 && codePoint <= 0x1faff)
      );
    })
    .join("");
}

/**
 * Splits a logical string into visual-order (left-to-right) runs with raw Unicode text
 * so @pdf-lib/fontkit shapes Arabic natively once without double-reversing or .notdef glyphs.
 */
export function splitVisualBidiRuns(
  text: string,
  baseDirection: "rtl" | "ltr" = "rtl",
): BidiRun[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [];
  if (baseDirection === "ltr") {
    return [{ text: clean, isRtl: false }];
  }

  const levels = bidi.getEmbeddingLevels(clean, baseDirection);
  const segments: Array<{ start: number; end: number; level: number }> = [];
  let start = 0;
  for (let i = 1; i <= clean.length; i += 1) {
    if (i === clean.length || levels.levels[i] !== levels.levels[start]) {
      segments.push({ start, end: i, level: levels.levels[start] ?? 0 });
      start = i;
    }
  }

  const reordered = bidi.getReorderedIndices(clean, levels);
  const seen = new Set<number>();
  const visualRuns: BidiRun[] = [];
  for (const index of reordered) {
    const segIndex = segments.findIndex((seg) => index >= seg.start && index < seg.end);
    if (segIndex === -1 || seen.has(segIndex)) continue;
    seen.add(segIndex);
    const seg = segments[segIndex]!;
    visualRuns.push({
      text: clean.slice(seg.start, seg.end),
      isRtl: seg.level % 2 === 1,
    });
  }
  return visualRuns;
}

function fits(text: string, maxWidthPt: number, measureWidth: (value: string) => number): boolean {
  return measureWidth(text) <= maxWidthPt;
}

function clampToWidth(
  text: string,
  maxWidthPt: number,
  measureWidth: (value: string) => number,
): string {
  let candidate = text;
  while (candidate.length > 0 && !fits(`${candidate}...`, maxWidthPt, measureWidth)) {
    candidate = candidate.slice(0, -1);
  }
  return `${candidate.trimEnd()}...`;
}

/** Returns logical lines; callers draw each line through splitVisualBidiRuns. */
export function wrapAndClampText(
  text: string,
  maxWidthPt: number,
  maxLines: number,
  measureWidth: (value: string) => number,
): string[] {
  if (maxLines < 1 || maxWidthPt <= 0) return [];
  const words = sanitizePdfText(text).trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = "";
  let wordIndex = 0;
  while (wordIndex < words.length) {
    const word = words[wordIndex] ?? "";
    const next = line ? `${line} ${word}` : word;
    if (fits(next, maxWidthPt, measureWidth)) {
      line = next;
      wordIndex += 1;
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
      if (lines.length === maxLines) break;
      continue;
    }
    lines.push(clampToWidth(word, maxWidthPt, measureWidth));
    wordIndex += 1;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (wordIndex < words.length && lines.length > 0) {
    const lastIndex = lines.length - 1;
    lines[lastIndex] = clampToWidth(
      (lines[lastIndex] ?? "").replace(/\.\.\.$/u, ""),
      maxWidthPt,
      measureWidth,
    );
  }
  return lines.slice(0, maxLines);
}
