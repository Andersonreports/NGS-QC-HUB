import { api } from "../../api";
import { Icon } from "../ui";
import SheetViewer, { readSheets } from "./SheetViewer";
import { fileActions } from "./persist";
import { WorkflowCard, Dropzone, FileItem, StatusPill } from "./shared";

const STEPS = [
  { id: "upload", label: "Upload files" },
  { id: "checksum", label: "Compute MD5" },
  { id: "compare", label: "Compare" },
  { id: "result", label: "Result" },
];

let seq = 0;

// Cached per sheets array so the viewer gets a stable object between renders.
const reordered = new WeakMap();
function notesLast(sheets) {
  if (!reordered.has(sheets)) {
    const out = sheets.map((sh) => {
      const head = sh.rows.find((r) => r.some((c) => String(c).trim())) || [];
      const j = head.findIndex((c) => /^notes?$/i.test(String(c).trim()));
      const width = Math.max(0, ...sh.rows.map((r) => r.length));
      if (j < 0 || j === width - 1) return sh;
      return { ...sh, rows: sh.rows.map((r) => {
        const row = [...Array(width)].map((_, k) => r[k] ?? "");
        return [...row.slice(0, j), ...row.slice(j + 1), row[j]];
      }) };
    });
    // Same array back when nothing moved: the viewer tells "unsaved" by identity.
    reordered.set(sheets, out.every((sh, i) => sh === sheets[i]) ? sheets : out);
  }
  return reordered.get(sheets);
}

// The verification report's columns per step (header names, case/punctuation ignored).
// Identifying columns and notes show in both steps; unknown columns too, so nothing is hidden.
const colKey = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const SHARED = ["file", "sample", "andersonid", "read"];
const OWN = {
  index: ["indexstatus", "indexsheet", "indexfastq", "pctreadswithindex"],
  md5: ["md5status", "md5expected", "md5actual", "size"],
};
const NOTES = ["notes", "note"];
const KNOWN = new Set([...SHARED, ...OWN.index, ...OWN.md5, ...NOTES]);

const pickColumns = (mode) => (head, width) => {
  const keys = Array.from({ length: width }, (_, c) => colKey(head[c]));
  const all = keys.map((_, c) => c);
  if (!keys.some((k) => KNOWN.has(k))) return all; // not a verification report: show it whole
  const at = (names) => names.map((n) => keys.indexOf(n)).filter((c) => c >= 0);
  const unknown = all.filter((c) => !KNOWN.has(keys[c]));
  return [...at(SHARED), ...at(OWN[mode]), ...unknown, ...at(NOTES)];
};

// md5_status / index_status: OK green, any other value (FAIL, MISMATCH, ...) red, blank uncoloured.
const statusTone = (header, value) => {
  if (!["md5status", "indexstatus"].includes(colKey(header))) return "";
  const v = String(value ?? "").trim();
  if (!v) return "";
  return /^ok$/i.test(v) ? "bg-emerald-50 text-emerald-700 font-semibold" : "bg-rose-50 text-rose-700 font-semibold";
};

const STATUS_OPTIONS = ["OK", "FAIL", "MISMATCH"];
const statusOptions = (header) => (["md5status", "indexstatus"].includes(colKey(header)) ? STATUS_OPTIONS : null);

// The server builds the .xlsx so the status colours are kept in the downloaded file.
async function downloadColoured(name, sheets) {
  const url = URL.createObjectURL(await api.ppXlsx(sheets));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/\.(csv|tsv|txt|md5|xls|xlsx)$/i, "") + ".xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const MODES = {
  index: { title: "Index Verification", icon: "search",
    subtitle: (run) => `Upload the verification report for run ${run} once — the MD5sum step shows the same file. Index columns are shown here.` },
  md5: { title: "MD5sum", icon: "shield",
    subtitle: (run) => `Checksum columns of the verification report for run ${run} (uploaded in Index Verification).` },
};

/** Index Verification and MD5sum: two views of one uploaded verification report (`mode` "index" | "md5";
 *  no mode = the whole file). Structure only: verification logic is not implemented yet. */
export default function Md5Verification({ runNumber, files, setFiles, mode }) {
  const m = MODES[mode];
  const canUpload = mode !== "md5";
  const columns = m ? pickColumns(mode) : undefined;
  const actions = fileActions(runNumber, "md5-verification", setFiles);
  const SHEET_EXT = /\.(tsv|csv|txt|md5|xlsx|xls)$/i;
  const add = async (picked) => {
    const items = picked.map((f) => ({ id: ++seq, name: f.name, size: f.size, status: "pending", message: "Waiting for verification" }));
    setFiles((cur) => [...cur, ...items]);
    for (const [i, f] of picked.entries()) {
      if (!SHEET_EXT.test(f.name) || f.size > 20 * 1024 * 1024) continue;
      const sheets = await readSheets(f).catch(() => undefined);
      if (sheets) setFiles((cur) => cur.map((x) => (x.id === items[i].id ? { ...x, sheets } : x)));
    }
  };

  return (
    <WorkflowCard
      icon={m ? m.icon : "shield"}
      tone="violet"
      title={m ? m.title : "Index Verification – MD5sum"}
      subtitle={m ? m.subtitle(runNumber) : `Verify file integrity with MD5 checksums for run ${runNumber}.`}
      status={files.length ? "ready" : "soon"}
      steps={STEPS}
      current={files.length ? 1 : 0}
      hideSteps={files.length > 0}
    >
      {files.length === 0 && canUpload && <Dropzone multiple hint="Any file, or an md5 checksum list · .tsv/.csv/.txt/.xlsx open as a spreadsheet" onFiles={add} />}
      {files.length === 0 && !canUpload && (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          No verification report yet. Upload it in the <b>Index Verification</b> step — it shows here automatically.
        </div>
      )}
      {files.length > 0 && (
        <ul className="space-y-3">
          {files.map((f) => (
            <li key={f.id} className="space-y-2">
              {f.sheets ? (
                <SheetViewer name={f.name} sheets={notesLast(f.sheets)} persisted={f.persisted} saveState={f.saveState} savedAt={f.savedAt} columns={columns} cellTone={statusTone} cellOptions={statusOptions} onDownload={(sh) => downloadColoured(f.name, sh)} onSave={(sh) => actions.save(f, sh)} onRemove={canUpload ? () => actions.remove(f) : undefined} />
              ) : (
                <ul>
                  <FileItem file={f} onRemove={(id) => setFiles((cur) => cur.filter((x) => x.id !== id))} />
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {!files.length && canUpload && <div className="rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-slate-800">Verification results</h3>
          <StatusPill status="soon" />
        </div>
        <div className="grid place-items-center text-center py-6 text-slate-400">
          <Icon name="circleCheck" size={28} />
          <p className="text-sm mt-2">Results will appear here once verification is available.</p>
        </div>
      </div>}

      <button className="btn-primary" disabled title="Verification logic is coming soon">
        <Icon name={m ? m.icon : "shield"} size={15} /> {mode === "index" ? "Verify indexes" : "Verify checksums"}
      </button>
    </WorkflowCard>
  );
}
