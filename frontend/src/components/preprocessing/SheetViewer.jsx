import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
import { Icon } from "../ui";

/** Parse a csv/tsv/xlsx/xls File into [{ name, rows: string[][] }]. */
export async function readSheets(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  const wb = /^(tsv|txt|md5)$/.test(ext)
    ? XLSX.read(await file.text(), { type: "string", FS: "\t", raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  return wb.SheetNames.map((name) => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: false, blankrows: true });
    return { name, rows: rows.map((r) => r.map((c) => (c == null ? "" : String(c)))) };
  });
}

/** Turn sheets back into a file: delimited text for tsv/csv/txt/md5, otherwise an .xlsx workbook. */
export function sheetsToFile(name, sheets) {
  const ext = name.split(".").pop().toLowerCase();
  const first = XLSX.utils.aoa_to_sheet(sheets[0]?.rows || []);
  if (/^(tsv|txt|md5)$/.test(ext)) return { name, blob: new Blob([XLSX.utils.sheet_to_csv(first, { FS: "	" })], { type: "text/tab-separated-values" }) };
  if (ext === "csv") return { name, blob: new Blob([XLSX.utils.sheet_to_csv(first)], { type: "text/csv" }) };
  const wb = XLSX.utils.book_new();
  sheets.forEach((sh, i) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sh.rows), (sh.name || `Sheet${i + 1}`).slice(0, 31)));
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  return { name: name.replace(/\.xls$/i, "") + (/\.xlsx$/i.test(name) ? "" : ".xlsx"), blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) };
}

const btn = "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors";
const colName = (i) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** Spreadsheet-style viewer for an uploaded file with edit, full screen and clear-data actions.
 * `sheets` is the file's current (possibly edited) data; `onChange(sheets)` persists edits.
 * `columns(headerRow, width)` optionally picks which column indexes to show (edits still go to the full rows).
 * `cellTone(header, value)` optionally returns extra classes for a data cell (e.g. status colours).
 * `onDownload(sheets)` replaces the built-in (unstyled) download.
 * `cellOptions(header)` optionally returns the allowed values of a column, edited with a dropdown. */
export default function SheetViewer({ name, sheets: saved, persisted, saveState, savedAt, onSave, onRemove, removeMessage, columns, cellTone, onDownload, cellOptions }) {
  const [draft, setDraft] = useState(saved);
  const sheets = draft;
  const edited = draft !== saved;
  const saving = saveState === "saving";
  const dirty = edited || !persisted;
  const [tab, setTab] = useState(0);
  const [editing, setEditing] = useState(false);
  const [full, setFull] = useState(false);
  const fsEl = useRef(null);
  const sheet = sheets[Math.min(tab, sheets.length - 1)];
  const rows = sheet?.rows || [];
  const width = Math.max(1, ...rows.map((r) => r.length));
  const cols = columns ? columns(rows[0] || [], width) : Array.from({ length: width }, (_, c) => c);

  // Full screen = the page's real fullscreen mode (hides browser chrome), with a fixed
  // overlay rendered at <body> as the fallback. Esc exits either way.
  useEffect(() => {
    if (!full) return;
    fsEl.current?.requestFullscreen?.().catch(() => {});
    const onFs = () => !document.fullscreenElement && setFull(false);
    const onKey = (e) => e.key === "Escape" && setFull(false);
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, [full]);

  const update = (fn) => setDraft(sheets.map((s, i) => (i === tab ? { ...s, rows: fn(s.rows) } : s)));
  const setCell = (r, c, v) =>
    update((rs) => rs.map((row, i) => (i === r ? Object.assign([...Array(width)].map((_, k) => row[k] ?? ""), { [c]: v }) : row)));
  const delRow = (r) => update((rs) => rs.filter((_, i) => i !== r));
  const delCol = (c) => update((rs) => rs.map((row) => row.filter((_, i) => i !== c)));
  const addRow = () => update((rs) => [...rs, Array(width).fill("")]);
  const [err, setErr] = useState("");
  const save = async () => {
    setErr("");
    try {
      await onSave(draft);
    } catch (e) {
      setErr(e.message || "Could not save.");
    }
  };
  const discard = () => setDraft(saved);
  const download = () => {
    if (onDownload) return onDownload(sheets).catch((e) => setErr(e.message || "Could not download."));
    const wb = XLSX.utils.book_new();
    sheets.forEach((s) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name.slice(0, 31)));
    XLSX.writeFile(wb, name.replace(/\.(csv|tsv|xls)$/i, "") + (/\.xlsx$/i.test(name) ? "" : ".xlsx"));
  };

  if (!sheet) return <p className="text-xs text-slate-500">No sheet data to show.</p>;

  const view = (
    <div ref={fsEl} className={full ? "fixed inset-0 z-[1000] bg-white flex flex-col p-4 gap-3" : "rounded-xl border border-slate-200 bg-white flex flex-col"}>
      <div className={`flex flex-wrap items-center gap-2 ${full ? "" : "px-3 py-2 border-b border-slate-100 bg-slate-50/70 rounded-t-xl"}`}>
        <span className="text-sm font-semibold text-slate-800 truncate mr-auto">
          {name} <span className="font-normal text-slate-500">· {Math.max(0, rows.length - 1)} rows × {cols.length} cols</span>
        </span>
        <button className={`${btn} ${editing ? "bg-brand-600 border-brand-600 text-white" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`} onClick={() => setEditing((v) => !v)}>
          {editing ? "Done editing" : "Edit"}
        </button>
        {editing && (
          <button className={`${btn} border-slate-300 text-slate-700 hover:bg-slate-100`} onClick={addRow}>
            <Icon name="plus" size={13} /> Row
          </button>
        )}
        {err ? (
          <span className="text-xs font-semibold text-rose-600">{err}</span>
        ) : dirty ? (
          <span className="text-xs font-semibold text-amber-600">{edited ? "Unsaved changes" : "Not saved yet"}</span>
        ) : null}
        {edited && (
          <button className={`${btn} border-slate-300 text-slate-700 hover:bg-slate-100`} onClick={discard} disabled={saving}>Discard</button>
        )}
        <button className={`${btn} ${dirty ? "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700" : "border-slate-200 text-slate-400"}`} onClick={save} disabled={!dirty || saving}>
          <Icon name="check" size={13} /> {saving ? "Saving…" : dirty ? "Save" : "Saved"}
        </button>
        <button className={`${btn} border-slate-300 text-slate-700 hover:bg-slate-100`} onClick={download}>
          <Icon name="download" size={13} /> Download
        </button>
        {onRemove && (
          <button className={`${btn} border-rose-200 text-rose-600 hover:bg-rose-50`} onClick={() => window.confirm(removeMessage || `Remove file "${name}"${persisted ? " from the saved files" : ""}?`) && onRemove().catch((e) => setErr(e.message))}>
            <Icon name="x" size={13} /> Remove file
          </button>
        )}
        <button className={`${btn} border-slate-300 text-slate-700 hover:bg-slate-100`} onClick={() => setFull((v) => !v)}>
          <Icon name={full ? "x" : "expand"} size={13} /> {full ? "Exit full screen" : "Full screen"}
        </button>
      </div>

      <div className={`overflow-auto ${full ? "flex-1 rounded-xl border border-slate-200" : "max-h-80"}`}>
        <table className="border-collapse text-xs">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className="w-10 bg-slate-100 border border-slate-200" />
              {cols.map((c, k) => (
                <th key={c} className="bg-slate-100 border border-slate-200 px-2 py-1 font-semibold text-slate-500 min-w-[7rem]">
                  <span className="inline-flex items-center gap-1">
                    {colName(k)}
                    {editing && !columns && (
                      <button className="text-slate-400 hover:text-rose-600" title="Delete column" onClick={() => delCol(c)}>
                        <Icon name="x" size={11} />
                      </button>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td className="px-3 py-6 text-slate-500" colSpan={cols.length + 1}>This sheet has no data.</td>
              </tr>
            )}
            {rows.map((row, r) => (
              <tr key={r} className={r === 0 ? "bg-brand-50/60 font-semibold" : ""}>
                <td className="bg-slate-100 border border-slate-200 text-center text-slate-500 px-1">
                  {editing ? (
                    <button className="text-slate-400 hover:text-rose-600" title="Delete row" onClick={() => delRow(r)}>
                      <Icon name="x" size={11} />
                    </button>
                  ) : (
                    r + 1
                  )}
                </td>
                {cols.map((c) => {
                  const opts = editing && r > 0 && cellOptions?.(rows[0]?.[c]);
                  const cur = row[c] ?? "";
                  return (
                  <td key={c} className="border border-slate-200 p-0 whitespace-nowrap">
                    {opts ? (
                      <select className={`w-full min-w-[7rem] px-1.5 py-1 outline-none focus:ring-1 focus:ring-brand-400 ${cellTone?.(rows[0]?.[c], cur) || "bg-transparent"}`}
                        value={cur} onChange={(e) => setCell(r, c, e.target.value)}>
                        {["", ...opts, ...(cur && !opts.includes(cur) ? [cur] : [])].map((o) => <option key={o} value={o}>{o || "—"}</option>)}
                      </select>
                    ) : editing ? (
                      <input className="w-full min-w-[7rem] px-2 py-1 bg-transparent outline-none focus:bg-amber-50 focus:ring-1 focus:ring-brand-400" value={row[c] ?? ""} onChange={(e) => setCell(r, c, e.target.value)} />
                    ) : (
                      <span className={`block px-2 py-1 ${(r > 0 && cellTone?.(rows[0]?.[c], row[c])) || ""}`}>{row[c] ?? ""}</span>
                    )}
                  </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sheets.length > 1 && (
        <div className={`flex gap-1 overflow-x-auto ${full ? "" : "px-3 py-2 border-t border-slate-100"}`}>
          {sheets.map((s, i) => (
            <button key={s.name} onClick={() => setTab(i)} className={`rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap ${i === tab ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  return full ? createPortal(view, document.body) : view;
}
