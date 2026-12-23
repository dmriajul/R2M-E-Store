"use client";

import { useRef, type ChangeEvent, type KeyboardEvent, type UIEvent } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  RemoveFormatting,
  Strikethrough,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  clearFormatting,
  continueList,
  indentList,
  insertLink,
  insertRule,
  normalizeLinkUrl,
  toggleAlignment,
  toggleInline,
  toggleLines,
  toggleQuote,
  type TextState,
} from "@/components/admin/markdown-editing";

interface MarkdownDescriptionEditorProps {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  inputRef: (element: HTMLTextAreaElement | null) => void;
  invalid: boolean;
}

const toolbarButtonClass =
  "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md border border-[#2A2A2A] px-2 text-muted-foreground transition-colors hover:border-blue-500/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-blue-400/40 focus-visible:outline-none";

/** `leading-6` — keep in step with the textarea's classes. */
const LINE_HEIGHT = 24;

/** Settles on a whole line, so the top one is never left cut in half. */
function snapToLine({ currentTarget }: UIEvent<HTMLTextAreaElement>) {
  const { scrollTop, scrollHeight, clientHeight } = currentTarget;
  const atEnd = scrollTop + clientHeight >= scrollHeight - 1;
  if (!atEnd) currentTarget.scrollTop = Math.round(scrollTop / LINE_HEIGHT) * LINE_HEIGHT;
}

function readState({ value, selectionStart, selectionEnd }: HTMLTextAreaElement): TextState {
  return { text: value, start: selectionStart, end: selectionEnd };
}

/**
 * Applies an edit as if it had been typed: only the changed range is replaced,
 * through the browser's own editing command, so the native undo history, the
 * caret and React's `onChange` all stay in step.
 */
function applyEdit(textarea: HTMLTextAreaElement, { text, start, end }: TextState) {
  const current = textarea.value;
  textarea.focus({ preventScroll: true });

  if (text !== current) {
    const shortest = Math.min(text.length, current.length);
    let head = 0;
    while (head < shortest && text[head] === current[head]) head += 1;
    let tail = 0;
    while (
      tail < shortest - head &&
      text[text.length - 1 - tail] === current[current.length - 1 - tail]
    ) {
      tail += 1;
    }
    const inserted = text.slice(head, text.length - tail);
    textarea.setSelectionRange(head, current.length - tail);
    document.execCommand(inserted ? "insertText" : "delete", false, inserted);

    if (textarea.value !== text) {
      // No execCommand support: same result, without the undo step.
      textarea.setRangeText(text, 0, textarea.value.length);
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  textarea.setSelectionRange(start, end);
}

export function MarkdownDescriptionEditor({
  id,
  name,
  value,
  onChange,
  onBlur,
  inputRef,
  invalid,
}: MarkdownDescriptionEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const edit = (transform: (state: TextState) => TextState) => {
    const textarea = textareaRef.current;
    if (textarea) applyEdit(textarea, transform(readState(textarea)));
  };

  const promptForLink = () => {
    const url = normalizeLinkUrl(window.prompt("Enter the link URL", "https://") ?? "");
    edit((state) => (url ? insertLink(state, url) : state));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter/Tab confirm a suggestion while an input method (e.g. Bangla) is composing.
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;

    const state = readState(event.currentTarget);
    let next: TextState | null = null;
    if (event.key === "Tab") next = indentList(state, event.shiftKey);
    else if (event.key === "Enter" && !event.shiftKey) next = continueList(state);
    if (!next) return;

    event.preventDefault();
    applyEdit(event.currentTarget, next);
  };

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    onChange(event.target.value);
  };

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-[#2A2A2A] bg-[#151515] transition-colors duration-200 focus-within:border-blue-500/60 has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-blue-500/25",
        invalid && "border-rose/60 has-[textarea:focus-visible]:ring-rose/20",
      )}
    >
      <div
        role="toolbar"
        aria-label="Description formatting"
        className="flex flex-wrap items-center gap-1 border-b border-[#2A2A2A] p-2"
      >
        <button type="button" className={toolbarButtonClass} aria-label="Bold" title="Bold" onClick={() => edit((state) => toggleInline(state, "bold"))}>
          <Bold aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Italic" title="Italic" onClick={() => edit((state) => toggleInline(state, "italic"))}>
          <Italic aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Strikethrough" title="Strikethrough" onClick={() => edit((state) => toggleInline(state, "strike"))}>
          <Strikethrough aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Heading 2" title="Heading 2" onClick={() => edit((state) => toggleLines(state, "h2"))}>
          <Heading2 aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Heading 3" title="Heading 3" onClick={() => edit((state) => toggleLines(state, "h3"))}>
          <Heading3 aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Bullet list" title="Bullet list" onClick={() => edit((state) => toggleLines(state, "bullet"))}>
          <List aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Numbered list" title="Numbered list" onClick={() => edit((state) => toggleLines(state, "number"))}>
          <ListOrdered aria-hidden className="size-4" />
        </button>
        <span aria-hidden className="mx-1 h-5 w-px bg-[#2A2A2A]" />
        <button type="button" className={toolbarButtonClass} aria-label="Align left" title="Align left" onClick={() => edit((state) => toggleAlignment(state, "left"))}>
          <AlignLeft aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Align center" title="Align center" onClick={() => edit((state) => toggleAlignment(state, "center"))}>
          <AlignCenter aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Align right" title="Align right" onClick={() => edit((state) => toggleAlignment(state, "right"))}>
          <AlignRight aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Insert link" title="Insert link" onClick={promptForLink}>
          <Link2 aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Horizontal divider" title="Horizontal divider" onClick={() => edit(insertRule)}>
          <Minus aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Blockquote" title="Blockquote" onClick={() => edit(toggleQuote)}>
          <Quote aria-hidden className="size-4" />
        </button>
        <button type="button" className={toolbarButtonClass} aria-label="Clear formatting" title="Clear formatting" onClick={() => edit(clearFormatting)}>
          <RemoveFormatting aria-hidden className="size-4" />
        </button>
      </div>
      <textarea
        ref={(element) => {
          textareaRef.current = element;
          inputRef(element);
        }}
        id={id}
        name={name}
        value={value}
        onChange={handleChange}
        onBlur={onBlur}
        onKeyDown={handleKeyDown}
        onScrollEnd={snapToLine}
        rows={8}
        aria-invalid={invalid}
        aria-describedby={`${id}-help`}
        placeholder={"Add product details…\n\n## Fabric & fit\n- Soft, breathable cotton\n- Easy-care finish"}
        /* The transparent border is the vertical spacing: unlike padding it doesn't
           scroll away, so text never slides up against the toolbar. Heights are
           whole 24px lines; the box grows with its content before it scrolls. */
        className="block field-sizing-content max-h-102 min-h-54 w-full resize-y border-y-12 border-transparent bg-transparent px-4 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground"
      />
      <p id={`${id}-help`} className="border-t border-[#2A2A2A] px-4 py-2 text-[10px] text-muted-foreground">
        Markdown: headings, bold, italic, links, lists, quotes, and alignment. Tab indents list lines; Enter continues lists.
      </p>
    </div>
  );
}
