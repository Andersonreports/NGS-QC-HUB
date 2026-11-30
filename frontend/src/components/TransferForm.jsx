import { useRef, useState } from "react";
import { api } from "../api";
import { Alert, Icon, Spinner, formatBytes } from "./ui";
import { StandardALPanel } from "./ConsolidatedBuilder";

function StepHeading({ n, title, hint }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full bg-brand-700 text-white text-xs font-bold grid place-items-center">{n}</span>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
      </div>
    </div>
  );
}

/** A selectable card for one of the two ways of handing the Standard AL Excel over. */
function Choice({ selected, onSelect, icon, title, text, children }) {
  return (
    <div
      className={`rounded-xl border-2 transition ${selected ? "border-brand-600 bg-brand-50/50" : "border-slate-200 bg-white hover:border-slate-300"}`}
    >
      <button type="button" onClick={onSelect} className="w-full text-left flex items-start gap-3 p-3.5" aria-pressed={selected}>
        <span className={`mt-0.5 w-4 h-4 shrink-0 rounded-full border-2 grid place-items-center ${selected ? "border-brand-700" : "border-slate-300"}`}>
          {selected && <span className="w-2 h-2 rounded-full bg-brand-700" />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Icon name={icon} size={15} className="text-brand-700" /> {title}
          </span>
          <span className="block text-xs text-slate-500 mt-0.5">{text}</span>
        </span>
      </button>
      {selected && children && <div className="px-3.5 pb-3.5 pl-[2.6rem]">{children}</div>}
    </div>
  );
}

/** Step 1–2: Wet Lab records that a run's raw data has been transferred to the common drive,
 * and (optionally) sends the Standard AL Excel to the Primary Team through the website. */
export default function TransferForm({ onCreated }) {
  const [runNumber, setRunNumber] = useState("");
  const [method, setMethod] = useState("drive"); // drive | upload
  const [alFile, setAlFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);
  const [alRun, setAlRun] = useState("");
  const fileRef = useRef(null);

  const needsFile = method === "upload" && !alFile;
  const canSubmit = runNumber.trim() && !needsFile && !busy;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(null);
    try {
      const run = await api.createRun(runNumber.trim());
      let alSent = false;
      if (method === "upload" && alFile) {
        try {
          await api.uploadStandardAl(run.run_number, alFile);
          alSent = true;
        } catch (err) {
          setError(
            `Run ${run.run_number} was marked as Transferred, but the Standard AL Excel could not be sent: ${err.message} ` +
              `You can send it again from "Already transferred?" below.`
          );
        }
      }
      setCreated({ run: run.run_number, alSent });
      setRunNumber("");
      setAlFile(null);
      setMethod("drive");
      onCreated?.(run);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5 border-l-4 border-l-wetlab">
      <header className="mb-4">
        <h2 className="text-base font-bold">New run transfer</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Tell the Primary Team a run is ready. They are notified as soon as you confirm.
        </p>
      </header>

      {error && (
        <div className="mb-4">
          <Alert kind="error" onDismiss={() => setError(null)}>{error}</Alert>
        </div>
      )}
      {created && (
        <div className="mb-4">
          <Alert kind="success" onDismiss={() => setCreated(null)}>
            Run <span className="font-mono font-bold">{created.run}</span> marked as Transferred.
            {created.alSent
              ? " The Standard AL Excel was sent and the Primary Team has been notified."
              : " The Primary Team has been notified."}
          </Alert>
        </div>
      )}

      <form onSubmit={submit} className="space-y-5">
        <div className="space-y-2">
          <StepHeading n="1" title="Run number" hint="Enter it once the raw FASTQ / CSV / Excel / Md5sum files are on the common drive." />
          <input
            id="new-run"
            className="field font-mono"
            placeholder="e.g. RUN-045"
            value={runNumber}
            onChange={(e) => setRunNumber(e.target.value)}
            autoComplete="off"
            required
          />
        </div>

        <div className="space-y-2.5">
          <StepHeading n="2" title="How are you sending the Standard AL Excel?" />
          <div className="space-y-2">
            <Choice
              selected={method === "drive"}
              onSelect={() => setMethod("drive")}
              icon="layers"
              title="Saved in the external drive"
              text="The usual way — save the file on the drive, then the Primary Team picks it up from there."
            />
            <Choice
              selected={method === "upload"}
              onSelect={() => setMethod("upload")}
              icon="upload"
              title="Upload it here"
              text="Send the Standard AL Excel through the website so the Primary Team can build the consolidated Excel from it."
            >
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xlsm"
                className="hidden"
                onChange={(e) => setAlFile(e.target.files?.[0] || null)}
              />
              {alFile ? (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                  <Icon name="file" size={15} className="text-brand-700 shrink-0" />
                  <span className="flex-1 min-w-0 truncate font-medium">{alFile.name}</span>
                  <span className="text-xs text-slate-500 shrink-0">{formatBytes(alFile.size)}</span>
                  <button
                    type="button"
                    className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                    aria-label="Remove file"
                    onClick={() => { setAlFile(null); if (fileRef.current) fileRef.current.value = ""; }}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full rounded-lg border-2 border-dashed border-slate-300 bg-white hover:border-brand-500 hover:bg-brand-50/40 transition py-5 flex flex-col items-center gap-1 text-sm text-slate-600"
                >
                  <Icon name="upload" size={20} className="text-brand-700" />
                  <span className="font-semibold">Choose the Standard AL Excel</span>
                  <span className="text-xs text-slate-400">.xlsx — the original file, not the consolidated one</span>
                </button>
              )}
            </Choice>
          </div>
        </div>

        <div className="pt-1">
          <button type="submit" className="btn-primary w-full py-3" disabled={!canSubmit}>
            {busy ? <Spinner /> : <Icon name="check" size={16} strokeWidth={2.4} />}
            {busy ? "Saving…" : "Mark as Transferred"}
          </button>
          {needsFile && (
            <p className="text-xs text-slate-500 mt-1.5 text-center">Choose the Standard AL Excel, or switch to “Saved in the external drive”.</p>
          )}
        </div>
      </form>

      <details className="mt-5 border-t border-slate-200 pt-3 group">
        <summary className="text-sm font-semibold text-slate-700 cursor-pointer select-none">
          Already transferred? Send or replace the Standard AL Excel
        </summary>
        <div className="mt-3 space-y-3">
          <div>
            <label className="label" htmlFor="al-run">Run number</label>
            <input id="al-run" className="field font-mono" placeholder="e.g. RUN-045" value={alRun} onChange={(e) => setAlRun(e.target.value)} autoComplete="off" />
          </div>
          {alRun.trim() && <StandardALPanel key={alRun.trim()} runNumber={alRun.trim()} role="wetlab" />}
        </div>
      </details>
    </section>
  );
}
