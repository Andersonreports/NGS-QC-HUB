import { Icon } from "../ui";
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
  const add = (picked) => setFiles((cur) => [...cur, ...picked.map((f) => ({ id: ++seq, name: f.name, size: f.size, status: "pending", message: "Waiting for verification" }))]);

  return (
    <WorkflowCard
      icon="shield"
      tone="violet"
      title="Index Verification – MD5sum"
      subtitle={`Verify file integrity with MD5 checksums for run ${runNumber}.`}
      status={files.length ? "ready" : "soon"}
      steps={STEPS}
      current={files.length ? 1 : 0}
    >
      <Dropzone multiple hint="Any file, or an md5 checksum list" onFiles={add} />
      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((f) => (
            <FileItem key={f.id} file={f} onRemove={(id) => setFiles((cur) => cur.filter((x) => x.id !== id))} />
          ))}
        </ul>
      )}

      <div className="rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-slate-800">Verification results</h3>
          <StatusPill status="soon" />
        </div>
        <div className="grid place-items-center text-center py-6 text-slate-400">
          <Icon name="circleCheck" size={28} />
          <p className="text-sm mt-2">Results will appear here once verification is available.</p>
        </div>
      </div>

      <button className="btn-primary" disabled title="Verification logic is coming soon">
        <Icon name="shield" size={15} /> Verify checksums
      </button>
    </WorkflowCard>
  );
}
