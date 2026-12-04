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

/** Index Verification (MD5sum). Structure only: verification logic is not implemented yet. */
export default function Md5Verification({ runNumber, files, setFiles }) {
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
      icon="shield"
      tone="violet"
      title="Index Verification – MD5sum"
      subtitle={`Verify file integrity with MD5 checksums for run ${runNumber}.`}
      status={files.length ? "ready" : "soon"}
      steps={STEPS}
      current={files.length ? 1 : 0}
      hideSteps={files.length > 0}
    >
      {files.length === 0 && <Dropzone multiple hint="Any file, or an md5 checksum list · .tsv/.csv/.txt/.xlsx open as a spreadsheet" onFiles={add} />}
      {files.length > 0 && (
        <ul className="space-y-3">
          {files.map((f) => (
            <li key={f.id} className="space-y-2">
              {f.sheets ? (
                <SheetViewer name={f.name} sheets={f.sheets} persisted={f.persisted} saveState={f.saveState} savedAt={f.savedAt} onSave={(sh) => actions.save(f, sh)} onRemove={() => actions.remove(f)} />
              ) : (
                <ul>
                  <FileItem file={f} onRemove={(id) => setFiles((cur) => cur.filter((x) => x.id !== id))} />
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {!files.length && <div className="rounded-xl border border-slate-200 p-4">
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
        <Icon name="shield" size={15} /> Verify checksums
      </button>
    </WorkflowCard>
  );
}
