import { INLINE_MARKDOWN } from "@/components/product/ProductDescription";

/**
 * Pure text edits behind the description toolbar and keyboard handling.
 *
 * Every function takes the textarea state and returns the next one (or `null`
 * when the browser default should run). Inline spans are found with the
 * storefront renderer's own pattern, so the toolbar can only produce — and
 * toggle — syntax the product page really renders.
 */
export interface TextState {
  text: string;
  /** Selection offsets; equal for a plain caret. */
  start: number;
  end: number;
}

export type InlineFormat = "bold" | "italic" | "strike";
export type LineFormat = "h2" | "h3" | "bullet" | "number";
export type Alignment = "left" | "center" | "right";

const INLINE: Record<InlineFormat, { marker: string; placeholder: string }> = {
  bold: { marker: "**", placeholder: "bold text" },
  italic: { marker: "*", placeholder: "italic text" },
  strike: { marker: "~~", placeholder: "strikethrough" },
};

const LINE_FORMATS: Record<LineFormat, { prefix: string; active: RegExp }> = {
  h2: { prefix: "## ", active: /^##\s/ },
  h3: { prefix: "### ", active: /^###\s/ },
  bullet: { prefix: "- ", active: /^[-*+]\s/ },
  number: { prefix: "1. ", active: /^\d+\.\s/ },
};

/** Indentation and quote markers in front of a line's own block marker. */
const LEAD = /^\s*(?:>\s?)*\s*/;
const BLOCK_MARKER = /^(?:#{1,6}|[-*+]|\d+\.)\s+/;
const LIST_ITEM = /^(\s*)([-*+]|\d+\.)(\s+)(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const FENCE_OPEN = /^\s*:::align-(?:left|center|right)\s*$/;
const FENCE_CLOSE = /^\s*:::\s*$/;

const isFence = (line: string) => FENCE_OPEN.test(line) || FENCE_CLOSE.test(line);
const isBlank = (line: string) => !line.trim();
const leadOf = (line: string) => line.match(LEAD)?.[0] ?? "";
/** Where a line's own text begins, after quote, list and heading markers. */
const contentStartOf = (line: string) =>
  line.length - line.slice(leadOf(line).length).replace(BLOCK_MARKER, "").length;
const indentOf = (whitespace: string) => whitespace.replace(/\t/g, "  ").length;

/* -------------------------------------------------------------------------- */
/*  Inline spans                                                              */
/* -------------------------------------------------------------------------- */

interface Span {
  type: InlineFormat | "link";
  start: number;
  end: number;
  /** Length of the opening / closing markup. */
  open: number;
  close: number;
}

/** Every inline span in one line, outermost first, offset by `offset`. */
function inlineSpans(text: string, offset: number): Span[] {
  return [...text.matchAll(INLINE_MARKDOWN)].flatMap((match) => {
    const raw = match[0];
    const start = offset + match.index;
    const span: Span = { type: "italic", start, end: start + raw.length, open: 1, close: 1 };
    if (raw.startsWith("[")) {
      span.type = "link";
      span.close = raw.length - raw.indexOf("](");
    } else if (raw.startsWith("~~") || (raw.startsWith("**") && raw.endsWith("**"))) {
      span.type = raw.startsWith("~~") ? "strike" : "bold";
      span.open = span.close = 2;
    }
    const inner = raw.slice(span.open, raw.length - span.close);
    return [span, ...inlineSpans(inner, start + span.open)];
  });
}

interface Segment {
  start: number;
  end: number;
  spans: Span[];
}

/**
 * The formattable part of each selected line: list/heading/quote markers and
 * surrounding spaces stay outside, because inline markup can't cross lines.
 */
function selectedSegments({ text, start, end }: TextState): Segment[] {
  const segments: Segment[] = [];
  let lineStart = 0;
  for (const line of text.split("\n")) {
    const contentStart = lineStart + contentStartOf(line);
    let from = Math.max(start, contentStart);
    let to = Math.min(end, lineStart + line.length);
    if (from < to && !isFence(line) && !RULE.test(line)) {
      while (from < to && /\s/.test(text.charAt(from))) from += 1;
      while (from < to && /\s/.test(text.charAt(to - 1))) to -= 1;
      if (from < to) {
        const spans = inlineSpans(text.slice(contentStart, lineStart + line.length), contentStart);
        // A selection that includes the markers means the text inside them.
        for (const span of spans) {
          if (span.start === from && span.end === to) {
            from += span.open;
            to -= span.close;
          }
        }
        segments.push({ start: from, end: to, spans });
      }
    }
    lineStart += line.length + 1;
  }
  return segments;
}

/** Text between `from` and `to` without the markup of the given spans. */
function withoutMarkup(text: string, from: number, to: number, spans: Span[]): string {
  const cuts = spans
    .flatMap((span) => [
      [span.start, span.start + span.open],
      [span.end - span.close, span.end],
    ])
    .filter(([a = 0, b = 0]) => a >= from && b <= to)
    .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  let result = "";
  let position = from;
  for (const [a = 0, b = 0] of cuts) {
    result += text.slice(position, a);
    position = b;
  }
  return result + text.slice(position, to);
}

/** Rewrites each segment (last to first) and re-selects the affected text. */
function replaceSegments(
  state: TextState,
  segments: Segment[],
  rewrite: (segment: Segment) => { from: number; to: number; before: string; body: string; after: string },
): TextState {
  let text = state.text;
  let start = state.start;
  let distanceFromEnd = text.length - state.end;
  [...segments].reverse().forEach((segment, index) => {
    const { from, to, before, body, after } = rewrite(segment);
    const tail = text.slice(to);
    text = text.slice(0, from) + before + body + after + tail;
    start = from + before.length;
    if (index === 0) distanceFromEnd = after.length + tail.length;
  });
  return { text, start, end: text.length - distanceFromEnd };
}

/** Grows a range so it never cuts through the middle of an existing span. */
function coverOverlaps({ start, end, spans }: Segment): [number, number] {
  let from = start;
  let to = end;
  for (const span of [...spans].reverse()) {
    const overlaps = span.start < to && span.end > from;
    const contains = span.start + span.open <= from && span.end - span.close >= to;
    if (overlaps && !contains) {
      from = Math.min(from, span.start);
      to = Math.max(to, span.end);
    }
  }
  return [from, to];
}

/** Caret moved out of a leading list/heading marker, plus the spans around it. */
function caretContext(state: TextState) {
  const lineStart = lineStartAt(state.text, state.end);
  const line = state.text.slice(lineStart).split("\n", 1)[0] ?? "";
  const contentStart = lineStart + contentStartOf(line);
  const caret = Math.max(state.end, contentStart);
  const spans = inlineSpans(state.text.slice(contentStart, lineStart + line.length), contentStart);
  return {
    caret,
    spans: spans.filter((span) => span.start < caret && span.end > caret),
  };
}

export function toggleInline(state: TextState, format: InlineFormat): TextState {
  const { marker, placeholder } = INLINE[format];
  const { text } = state;
  const segments = selectedSegments(state);

  if (segments.length === 0) {
    const { caret, spans } = caretContext(state);
    const active = spans.find((span) => span.type === format);
    if (active) {
      const body = text.slice(active.start + active.open, active.end - active.close);
      const next = text.slice(0, active.start) + body + text.slice(active.end);
      const position = Math.min(
        active.start + body.length,
        Math.max(active.start, caret - active.open),
      );
      return { text: next, start: position, end: position };
    }
    // An emptied pair (`**|**`) toggles off instead of nesting another one.
    const before = text.slice(0, caret).match(/[*~]*$/)?.[0];
    const after = text.slice(caret).match(/^[*~]*/)?.[0];
    if (before === marker && after === marker) {
      const position = caret - marker.length;
      return {
        text: text.slice(0, position) + text.slice(caret + marker.length),
        start: position,
        end: position,
      };
    }
    const start = caret + marker.length;
    return {
      text: `${text.slice(0, caret)}${marker}${placeholder}${marker}${text.slice(caret)}`,
      start,
      end: start + placeholder.length,
    };
  }

  const activeSpan = (segment: Segment) =>
    segment.spans.find(
      (span) => span.type === format && span.start <= segment.start && span.end >= segment.end,
    );

  if (segments.every(activeSpan)) {
    return replaceSegments(state, segments, (segment) => {
      const span = activeSpan(segment) as Span;
      const body = text.slice(span.start + span.open, span.end - span.close);
      return {
        from: span.start,
        to: span.end,
        before: "",
        // Toggling the untouched placeholder off removes it again.
        body: body === placeholder ? "" : body,
        after: "",
      };
    });
  }

  return replaceSegments(state, segments, (segment) => {
    const span = activeSpan(segment);
    const [from, to] = span ? [span.start, span.end] : coverOverlaps(segment);
    const body = withoutMarkup(
      text,
      from,
      to,
      segment.spans.filter((entry) => entry.type === format),
    );
    // `*` next to other asterisks is ambiguous; `_` renders the same italics.
    const mark = format === "italic" && body.includes("*") && !body.includes("_") ? "_" : marker;
    return { from, to, before: mark, body, after: mark };
  });
}

/** Turns whatever was typed into the prompt into an href the storefront accepts. */
export function normalizeLinkUrl(input: string): string | null {
  const url = input.trim().replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
  if (!url || /^https?:\/*$/i.test(url)) return null;
  if (url.startsWith("//")) return `https:${url}`;
  if (/^(?:[a-z][a-z\d+.-]*:\/\/|mailto:|[/#?])/i.test(url)) return url;
  if (/^[^/@]+@[^/@]+$/.test(url)) return `mailto:${url}`;
  return `https://${url}`;
}

export function insertLink(state: TextState, url: string): TextState {
  const { text } = state;
  const segments = selectedSegments(state);
  const after = `](${url})`;

  if (segments.length === 0) {
    const { caret, spans } = caretContext(state);
    const existing = spans.find((span) => span.type === "link");
    if (existing) {
      const close = existing.end - existing.close;
      const position = Math.min(caret, close);
      return {
        text: text.slice(0, close) + after + text.slice(existing.end),
        start: position,
        end: position,
      };
    }
    const label = "link text";
    return {
      text: `${text.slice(0, caret)}[${label}${after}${text.slice(caret)}`,
      start: caret + 1,
      end: caret + 1 + label.length,
    };
  }

  return replaceSegments(state, segments, (segment) => {
    const links = segment.spans.filter((span) => span.type === "link");
    const existing = links.find(
      (span) => span.start <= segment.start && span.end >= segment.end,
    );
    const [from, to] = existing ? [existing.start, existing.end] : coverOverlaps(segment);
    return { from, to, before: "[", body: withoutMarkup(text, from, to, links), after };
  });
}

/* -------------------------------------------------------------------------- */
/*  Lines                                                                     */
/* -------------------------------------------------------------------------- */

interface Line {
  text: string;
}

function lineStartAt(text: string, offset: number): number {
  // `lastIndexOf` clamps a negative index to 0, so offset 0 needs its own case.
  return offset === 0 ? 0 : text.lastIndexOf("\n", offset - 1) + 1;
}

/**
 * Runs a line edit over the document and keeps the caret/selection on the same
 * characters: positions are remembered as "this line, this far from its end",
 * which survives markers being added or removed in front of the text.
 */
function editLines(
  state: TextState,
  edit: (lines: Line[], first: number, last: number) => Line[],
): TextState {
  const before = state.text.split("\n");
  const lines = before.map((text): Line => ({ text }));
  const locate = (offset: number) => {
    const index = state.text.slice(0, offset).split("\n").length - 1;
    const column = offset - lineStartAt(state.text, offset);
    return { index, fromEnd: (lines[index]?.text.length ?? 0) - column };
  };
  const anchor = locate(state.start);
  const focus = locate(state.end);
  // A selection ending at the very start of a line doesn't include that line.
  const last =
    state.end > state.start && state.text[state.end - 1] === "\n" ? focus.index - 1 : focus.index;
  const original = [...lines];
  const next = edit(lines, anchor.index, last);

  const offsetOf = ({ index, fromEnd }: { index: number; fromEnd: number }) => {
    const survivor =
      original.slice(index).find((line) => next.includes(line)) ?? next[next.length - 1];
    const position = Math.max(0, survivor ? next.indexOf(survivor) : 0);
    const lineOffset = next.slice(0, position).reduce((sum, line) => sum + line.text.length + 1, 0);
    const line = survivor?.text ?? "";
    // Never leave the caret in the middle of a marker that was just written.
    const minimum = line === before[index] ? 0 : contentStartOf(line);
    return lineOffset + Math.max(minimum, line.length - fromEnd);
  };
  const start = offsetOf(anchor);
  return {
    text: next.map((line) => line.text).join("\n"),
    start,
    end: Math.max(start, offsetOf(focus)),
  };
}

/** Renumbers the ordered lists touching `first`–`last` (nested lists restart at 1). */
function renumber(lines: Line[], first: number, last: number): void {
  const blankAt = (index: number) => isBlank(lines[index]?.text ?? "");
  let from = first;
  let to = last;
  while (from > 0 && !blankAt(from - 1)) from -= 1;
  while (to < lines.length - 1 && !blankAt(to + 1)) to += 1;

  const counters = new Map<number, number>();
  for (const line of lines.slice(from, to + 1)) {
    const lead = leadOf(line.text);
    const indent = indentOf(lead);
    const marker = line.text.slice(lead.length).match(/^(?:(\d+)\.|[-*+])\s/);
    for (const level of [...counters.keys()]) {
      if (level > indent || (level === indent && !marker?.[1])) counters.delete(level);
    }
    if (!marker?.[1]) continue;
    const previous = counters.get(indent);
    const number =
      previous !== undefined ? previous + 1 : /^\s+$/.test(lead) ? 1 : Number(marker[1]);
    counters.set(indent, number);
    line.text = `${lead}${number}${line.text.slice(lead.length + marker[1].length)}`;
  }
}

/** Selected lines with content, or the current blank line when there are none. */
function targetLines(lines: Line[], first: number, last: number): Line[] {
  const selected = lines.slice(first, last + 1);
  const isEmpty = ({ text }: Line) => !text.slice(leadOf(text).length);
  const targets = selected.filter(
    (line) => !isEmpty(line) && !isFence(line.text) && !RULE.test(line.text),
  );
  return targets.length > 0 ? targets : selected.filter(isEmpty).slice(0, 1);
}

export function toggleLines(state: TextState, format: LineFormat): TextState {
  const { prefix, active } = LINE_FORMATS[format];
  return editLines(state, (lines, first, last) => {
    const targets = targetLines(lines, first, last);
    const content = ({ text }: Line) => text.slice(leadOf(text).length);
    const remove = targets.every((line) => active.test(content(line)));
    for (const line of targets) {
      const body = content(line).replace(BLOCK_MARKER, "");
      line.text = `${leadOf(line.text)}${remove ? "" : prefix}${body}`;
    }
    renumber(lines, first, last);
    return lines;
  });
}

export function toggleQuote(state: TextState): TextState {
  return editLines(state, (lines, first, last) => {
    const targets = targetLines(lines, first, last);
    const remove = targets.every(({ text }) => /^\s*>/.test(text));
    const from = lines.indexOf(targets[0] as Line);
    const to = lines.indexOf(targets[targets.length - 1] as Line);
    if (from < 0) return lines;
    // Blank lines between quoted paragraphs join in, so it stays one quote.
    for (const line of lines.slice(from, to + 1)) {
      if (isFence(line.text)) continue;
      if (remove) line.text = line.text.replace(/^(\s*)>\s?/, "$1");
      else line.text = `> ${line.text}`;
    }
    return lines;
  });
}

interface AlignmentBlock {
  open: number;
  /** Index of the closing `:::` (one past the last line when it is missing). */
  close: number;
}

/** Alignment blocks, innermost first. */
function alignmentBlocks(lines: Line[]): AlignmentBlock[] {
  const blocks: AlignmentBlock[] = [];
  const open: number[] = [];
  lines.forEach(({ text }, index) => {
    if (FENCE_OPEN.test(text)) open.push(index);
    else if (FENCE_CLOSE.test(text)) {
      const start = open.pop();
      if (start !== undefined) blocks.push({ open: start, close: index });
    }
  });
  for (const start of open.reverse()) blocks.push({ open: start, close: lines.length });
  return blocks;
}

export function toggleAlignment(state: TextState, alignment: Alignment): TextState {
  const fence = `:::align-${alignment}`;
  return editLines(state, (lines, first, last) => {
    const blocks = alignmentBlocks(lines);
    const current = blocks.find((block) => block.open <= first && block.close >= last);
    if (current) {
      const opening = lines[current.open] as Line;
      if (opening.text.trim() === fence) {
        return lines.filter((_, index) => index !== current.open && index !== current.close);
      }
      opening.text = fence;
      return lines;
    }

    // Swallow blocks the selection touches rather than nesting fences.
    let from = first;
    let to = last;
    for (const block of blocks) {
      if (block.open <= to && block.close >= from) {
        from = Math.min(from, block.open);
        to = Math.min(lines.length - 1, Math.max(to, block.close));
      }
    }
    return [
      ...lines.slice(0, from),
      { text: fence },
      ...lines.slice(from, to + 1).filter(({ text }) => !isFence(text)),
      { text: ":::" },
      ...lines.slice(to + 1),
    ];
  });
}

export function insertRule(state: TextState): TextState {
  let ruleIndex = 0;
  const { text } = editLines(state, (lines, _first, last) => {
    const current = lines[last] as Line;
    ruleIndex = last;
    if (isBlank(current.text) || RULE.test(current.text)) {
      current.text = "---";
    } else {
      ruleIndex += 1;
      lines.splice(ruleIndex, 0, { text: "---" });
    }
    // The caret continues below the divider, never on it.
    if (ruleIndex === lines.length - 1) lines.push({ text: "" });
    return lines;
  });
  const caret = text
    .split("\n")
    .slice(0, ruleIndex + 1)
    .reduce((sum, line) => sum + line.length + 1, 0);
  return { text, start: caret, end: caret };
}

/**
 * Clears the selection, or the current line for a plain caret. Block markup
 * goes only from lines that are selected in full, so clearing one word doesn't
 * take its bullet or heading away.
 */
export function clearFormatting(state: TextState): TextState {
  const caretOnly = state.start === state.end;
  let next = state;
  if (caretOnly) {
    const lineEnd = state.text.indexOf("\n", state.end);
    next = {
      ...state,
      start: lineStartAt(state.text, state.start),
      end: lineEnd < 0 ? state.text.length : lineEnd,
    };
  }

  const { text } = next;
  next = replaceSegments(next, selectedSegments(next), (segment) => {
    const touched = segment.spans.filter(
      (span) => span.start < segment.end && span.end > segment.start,
    );
    const from = Math.min(segment.start, ...touched.map((span) => span.start));
    const to = Math.max(segment.end, ...touched.map((span) => span.end));
    return { from, to, before: "", body: withoutMarkup(text, from, to, touched), after: "" };
  });

  // Inline markup is gone, so "selected in full" is now a plain range check.
  let offset = 0;
  const selectedInFull = next.text.split("\n").map((line) => {
    const from = offset + contentStartOf(line);
    const to = offset + line.trimEnd().length;
    offset += line.length + 1;
    return from >= next.start && to <= next.end;
  });

  const cleared = editLines(next, (lines, first, last) => {
    const wholeLines = selectedInFull.slice(first, last + 1).every(Boolean);
    const fences = new Set(
      alignmentBlocks(lines)
        .filter(
          ({ open, close }) =>
            (open >= first && close <= last) || (wholeLines && open <= first && close >= last),
        )
        .flatMap(({ open, close }) => [open, close]),
    );
    lines.slice(first, last + 1).forEach((line, index) => {
      if (!selectedInFull[first + index] || isFence(line.text)) return;
      line.text = RULE.test(line.text) ? "" : line.text.slice(contentStartOf(line.text));
    });
    return lines.filter((_, index) => !fences.has(index));
  });
  return caretOnly ? { ...cleared, start: cleared.end } : cleared;
}

/* -------------------------------------------------------------------------- */
/*  Keyboard                                                                  */
/* -------------------------------------------------------------------------- */

/** Enter inside a list item: continue the list, or leave it from an empty item. */
export function continueList(state: TextState): TextState | null {
  const text = state.text.slice(0, state.start) + state.text.slice(state.end);
  const caret = state.start;
  const lineStart = lineStartAt(text, caret);
  const line = text.slice(lineStart).split("\n", 1)[0] ?? "";
  const match = line.match(LIST_ITEM);
  if (!match || RULE.test(line)) return null;
  const [, indent = "", marker = "", gap = "", content = ""] = match;
  const column = caret - lineStart;
  if (column < indent.length + marker.length + gap.length && content.trim()) return null;

  return editLines({ text, start: caret, end: caret }, (lines, index) => {
    const current = lines[index] as Line;
    if (!content.trim()) {
      // Leave the list one level at a time: nested items join their parent list.
      const parent = lines
        .slice(0, index)
        .reverse()
        .map((entry) => entry.text.match(LIST_ITEM))
        .find((entry) => entry && indentOf(entry[1] ?? "") < indentOf(indent));
      current.text = indent && parent ? `${parent[1]}${parent[2]} ` : "";
      renumber(lines, index, index);
      return lines;
    }
    const after = line.slice(column);
    // `current` keeps the caret, so it becomes the new item below.
    const above: Line = { text: line.slice(0, column) };
    current.text = `${indent}${marker} ${after}`;
    lines.splice(index, 0, above);
    renumber(lines, index, index + 1);
    return lines;
  });
}

/** Tab / Shift+Tab on list items. `null` elsewhere, so Tab can leave the field. */
export function indentList(state: TextState, outdent: boolean): TextState | null {
  let changed = false;
  const next = editLines(state, (lines, first, last) => {
    const selected = lines.slice(first, last + 1).filter(({ text }) => !isBlank(text));
    if (!selected.some(({ text }) => LIST_ITEM.test(text))) return lines;
    for (const line of selected) {
      const updated = outdent ? line.text.replace(/^(?: {1,2}|\t)/, "") : `  ${line.text}`;
      changed ||= updated !== line.text;
      line.text = updated;
    }
    if (changed) renumber(lines, first, last);
    return lines;
  });
  return changed ? next : null;
}
