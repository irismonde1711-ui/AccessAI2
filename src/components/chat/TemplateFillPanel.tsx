"use client";

import { useState } from "react";
import { triggerDownload } from "@/lib/export/documents";
import { fillDocx, type Blank } from "@/lib/templates/docx";
import { fillXlsx } from "@/lib/templates/xlsx";
import { CloseIcon } from "@/components/ui/Icons";

// Filling a Word or Excel template is shown as a form rather than a
// conversation, because the blanks are already known: they were read out of
// the file itself. That makes the step honest about what it will change, puts
// nothing through the model that does not need to go there, and keeps working
// on a day when the model is slow or down.

export type TemplateKind = "docx" | "xlsx";

/** "<insert agency name>" reads as a question once it loses its brackets. */
function labelFor(blank: Blank): string {
  const bare = blank.placeholder.replace(/^[<[]|[>\]]$/g, "").replace(/_{3,}/, "").trim();
  if (bare) {
    const words = bare.replace(/^insert\s+/i, "").trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  // A row of underscores says nothing on its own, so the line it sits on has
  // to: "Date of report: ________" is asking for the date of the report.
  const before = blank.context.split(blank.placeholder)[0].replace(/[:\-–—\s]+$/, "").trim();
  const tail = before.split(/[.;•]|\s{2,}/).pop()?.trim();
  if (tail) return tail.charAt(0).toUpperCase() + tail.slice(1);
  return "This blank";
}

export function TemplateFillPanel({
  file,
  kind,
  blanks,
  onClose,
}: {
  file: File;
  kind: TemplateKind;
  blanks: Blank[];
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answered = blanks.filter((b) => (values[b.id] ?? "").trim() !== "").length;

  async function handleDownload() {
    setBusy(true);
    setError(null);
    try {
      const trimmed: Record<number, string> = {};
      for (const [id, value] of Object.entries(values)) {
        if (value.trim() !== "") trimmed[Number(id)] = value.trim();
      }
      const filled = kind === "docx" ? await fillDocx(file, trimmed) : await fillXlsx(file, trimmed);
      const dot = file.name.lastIndexOf(".");
      const base = dot > 0 ? file.name.slice(0, dot) : file.name;
      triggerDownload(filled, `${base} (filled)${dot > 0 ? file.name.slice(dot) : ""}`);
    } catch (err) {
      console.error("[template fill] failed:", err);
      setError("That didn't work. The file may be protected or in an unusual format.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-3 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-navy-deeper">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-navy-deeper dark:text-white">
            {blanks.length} blank{blanks.length === 1 ? "" : "s"} in {file.name}
          </h3>
          <p className="mt-0.5 text-xs text-muted-grey dark:text-white/50">
            Fill in what you have. The file keeps its own layout — only these change.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the template form"
          className="shrink-0 text-muted-grey hover:text-navy-deeper dark:text-white/50 dark:hover:text-white"
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <div className="mt-3 max-h-80 space-y-3 overflow-y-auto pr-1">
        {blanks.map((blank) => (
          <div key={blank.id}>
            <label
              htmlFor={`blank-${blank.id}`}
              className="block text-xs font-medium text-navy-deeper dark:text-white/80"
            >
              {labelFor(blank)}
            </label>
            {blank.context !== blank.placeholder && (
              <p className="mt-0.5 truncate text-[11px] text-muted-grey dark:text-white/40" title={blank.context}>
                {blank.context}
              </p>
            )}
            <input
              id={`blank-${blank.id}`}
              value={values[blank.id] ?? ""}
              onChange={(e) => setValues((current) => ({ ...current, [blank.id]: e.target.value }))}
              placeholder={blank.placeholder}
              className="mt-1 w-full rounded-lg border border-black/10 bg-panel-grey px-3 py-1.5 text-sm text-navy-deeper outline-none focus:border-teal dark:border-white/10 dark:bg-white/5 dark:text-white"
            />
          </div>
        ))}
      </div>

      {error && <p className="mt-3 text-xs text-red-500">{error}</p>}

      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={handleDownload}
          disabled={busy || answered === 0}
          className="rounded-full bg-teal px-4 py-1.5 text-xs font-medium text-white transition hover:bg-teal/90 disabled:opacity-50"
        >
          {busy ? "Filling…" : "Download the filled file"}
        </button>
        <span className="text-xs text-muted-grey dark:text-white/40">
          {answered} of {blanks.length} filled
          {answered < blanks.length && " — the rest stay as they are"}
        </span>
      </div>
    </div>
  );
}
