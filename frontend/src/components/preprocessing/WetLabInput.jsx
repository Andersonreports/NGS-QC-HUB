import { WorkflowCard, Dropzone, FileItem } from "./shared";

export const WETLAB_ACCEPT = ".csv,.tsv,.xlsx,.xls";
const MAX_BYTES = 50 * 1024 * 1024;
const STEPS = [
  { id: "select", label: "Select files" },
  { id: "validate", label: "Validate" },
  { id: "ready", label: "Ready" },
];

let seq = 0;

/** Client-side checks only for now: type, size, non-empty and (csv/tsv) header + row count. */
async function validate(f) {
  const ext = f.name.split(".").pop().toLowerCase();
  if (f.size === 0) return { status: "invalid", message: "File is empty." };
  if (f.size > MAX_BYTES) return { status: "invalid", message: "File is larger than 50 MB." };
  if (ext === "csv" || ext === "tsv") {
    const text = await f.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return { status: "invalid", message: "Needs a header row and at least one data row." };
    const cols = lines[0].split(ext === "csv" ? "," : "\t").length;
    return { status: "valid", detail: `${lines.length - 1} rows · ${cols} columns` };
  }
  return { status: "valid", detail: "Excel workbook" };
}

/** `files`/`setFiles` are owned per run by the Pre-processing page. */
export default function WetLabInput({ runNumber, files, setFiles }) {

  const add = async (picked) => {
    const items = picked.map((f) => ({ id: ++seq, name: f.name, size: f.size, status: "validating", raw: f }));
    setFiles((cur) => [...cur, ...items]);
    for (const it of items) {
      const res = await validate(it.raw).catch(() => ({ status: "invalid", message: "Could not read this file." }));
      setFiles((cur) => cur.map((x) => (x.id === it.id ? { ...x, ...res } : x)));
    }
  };

  const validating = files.some((f) => f.status === "validating");
  const invalid = files.some((f) => f.status === "invalid");
  const status = !files.length ? "idle" : validating ? "validating" : invalid ? "invalid" : "valid";
  const current = !files.length ? 0 : validating ? 1 : 2;

  return (
    <WorkflowCard
      icon="flask"
      title="Wet Lab Input"
      subtitle={`Wet Lab input sheets for run ${runNumber} (CSV, TSV or Excel).`}
      status={status}
      steps={STEPS}
      current={current}
    >
      <Dropzone accept={WETLAB_ACCEPT} multiple hint="Accepted: .csv, .tsv, .xlsx, .xls · up to 50 MB each" onFiles={add} />
      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((f) => (
            <FileItem key={f.id} file={f} onRemove={(id) => setFiles((cur) => cur.filter((x) => x.id !== id))} />
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">Files are checked in your browser for now. Submitting them to the pipeline will be added later.</p>
    </WorkflowCard>
  );
}
