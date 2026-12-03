import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, downloadGeneratedConsolidated, downloadStageExcel, downloadStandardAl } from "../api";
import { Alert, Icon, Spinner, formatDateTime } from "./ui";
import { BuildNavContext } from "../buildNav";
import { useFileDrop } from "../dropFiles";

/* ---------------------------------------------------------------------------------
 * Workflow 2 — create the consolidated Excel inside the website, stage by stage.
 *  <StandardALPanel>  Wet Lab / Primary Team: upload (or see) the RAW Excel workbook.
 *  <RawStep> / <PrimaryExcelStep> Primary Team: the raw-file and consolidated-upload steps.
 *  <ConsolidatedBuilder> the four-stage dialog + preview / download / submit.
 * ------------------------------------------------------------------------------- */

const STATUS_STYLE = {
  pending: "bg-slate-100 text-slate-600",
  in_progress: "bg-amber-50 text-amber-700",
  completed: "bg-emerald-50 text-emerald-700",
};
const STATUS_LABEL = { pending: "Pending", in_progress: "In progress", completed: "Completed" };

export function StatusPill({ status }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function PickFile({ label, accept, multiple, busy, onFiles, hint }) {
  const { over, dropProps, rejected } = useFileDrop({ accept, multiple, disabled: busy, onFiles });
  return (
    <label
      {...dropProps}
      className={`btn-ghost cursor-pointer ${busy ? "opacity-60 pointer-events-none" : ""} ${over ? "ring-2 ring-brand-500 bg-brand-50" : ""}`}
      title={rejected || hint}
    >
      {busy ? <Spinner /> : <Icon name="upload" size={15} />}
      {busy ? "Uploading…" : label}
      <input
        type="file"
        className="hidden"
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

function ErrorList({ title, items, kind = "error" }) {
  if (!items?.length) return null;
  return (
    <Alert kind={kind}>
      <p className="font-semibold">{title}</p>
      <ul className="mt-1 list-disc pl-5 space-y-0.5 max-h-40 overflow-auto">
        {items.slice(0, 40).map((e, i) => <li key={i}>{e}</li>)}
        {items.length > 40 && <li>… and {items.length - 40} more</li>}
      </ul>
    </Alert>
  );
}

/* ------------------------------------------------------------- RAW Excel upload */

/** Upload (or replace) the original RAW Excel workbook for a run. Wet Lab sees this as
 * the "send through the website" option; Primary Team as the manual fallback for a file
 * that arrived through the external drive. */
export function StandardALPanel({ runNumber, role, onChanged }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [details, setDetails] = useState([]);

  const load = useCallback(() => {
    if (!runNumber) return;
    api.standardAlStatus(runNumber).then(setStatus).catch(() => setStatus(null));
  }, [runNumber]);
  useEffect(load, [load]);

  async function pick(files) {
    setBusy(true); setError(null); setDetails([]);
    try {
      await api.uploadStandardAl(runNumber, files[0]);
      load();
      onChanged?.();
    } catch (e) {
      setError(e.message); setDetails(e.details || []);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2.5">
      {error && <Alert kind="error" onDismiss={() => setError(null)}>{error}</Alert>}
      <ErrorList title="Problems found" items={details} />
      {status?.uploaded ? (
        <p className="text-sm text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Icon name="file" size={14} />
          <button className="font-semibold text-brand-800 hover:underline" onClick={() => downloadStandardAl(runNumber, status.filename)}>
            {status.filename}
          </button>
          <span className="text-slate-500">
            · {status.sample_count} samples · uploaded by {status.uploaded_by} ({status.source === "wetlab" ? "Wet Lab" : "Primary Team"})
            · {formatDateTime(status.uploaded_at)}
          </span>
        </p>
      ) : (
        <p className="text-sm text-slate-500">
          {role === "wetlab"
            ? "No RAW Excel uploaded yet."
            : "No RAW Excel yet. If it was received through the external drive, upload it here."}
        </p>
      )}
      <PickFile
        label={status?.uploaded ? "Replace RAW Excel" : "Upload RAW Excel"}
        accept=".xlsx,.xlsm"
        busy={busy}
        onFiles={pick}
        hint="The original RAW Excel workbook — not a completed consolidated Excel"
      />
    </div>
  );
}

/* ------------------------------------------------------------- Primary Team entry card */

/** Shown on the run's upload step: upload the RAW Excel if it isn't here yet, then one
 * button that opens the Build Excel tab on this run. */
function BuildPanel({ run }) {
  const goBuild = useContext(BuildNavContext);
  const [status, setStatus] = useState(undefined);
  const refresh = useCallback(() => {
    api.standardAlStatus(run.run_number).then(setStatus).catch(() => setStatus(null));
  }, [run.run_number]);
  useEffect(refresh, [refresh]);

  if (status === undefined) return <div className="py-3"><Spinner /></div>;
  if (!status?.uploaded) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-600">First upload the RAW Excel, then you can build the consolidated Excel from it.</p>
        <StandardALPanel runNumber={run.run_number} role="primary_team" onChanged={refresh} />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-700 flex flex-wrap items-center gap-x-2">
        <Icon name="circleCheck" size={16} className="text-emerald-600" />
        <span className="font-semibold">RAW Excel received</span>
        <span className="text-slate-500">· {status.filename} · {status.sample_count} samples</span>
      </p>
      <button className="btn-primary w-full sm:w-auto" onClick={() => goBuild(run.run_number)}>
        <Icon name="layers" size={15} /> Build consolidated Excel
      </button>
    </div>
  );
}

function OptionCard({ selected, onSelect, icon, title, text, badge }) {
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected}
      className={`text-left rounded-xl border-2 p-3.5 transition ${selected ? "border-brand-600 bg-brand-50/50" : "border-slate-200 bg-white hover:border-slate-300"}`}>
      <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Icon name={icon} size={15} className="text-brand-700" /> {title}
        {badge && <span className="ml-auto chip bg-emerald-50 text-emerald-700">{badge}</span>}
      </span>
      <span className="block text-xs text-slate-500 mt-1">{text}</span>
    </button>
  );
}

/** The "Consolidated Excel upload" step for Primary Team: two clearly separate ways to
 * reach the same place. `uploadForm` is the existing upload form, unchanged. */
export function PrimaryExcelStep({ run, uploadForm, initialMode }) {
  const [status, setStatus] = useState(undefined);
  const [mode, setMode] = useState(initialMode || null);
  useEffect(() => {
    api.standardAlStatus(run.run_number).then(setStatus).catch(() => setStatus(null));
  }, [run.run_number]);
  const current = mode || (status?.uploaded ? "build" : "upload");

  // Opened from "Upload file instead" (the card already has "Build in website"): show
  // just the upload form, not the build-or-upload chooser again.
  if (initialMode === "upload") return uploadForm;

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-2.5">
        <OptionCard selected={current === "upload"} onSelect={() => setMode("upload")} icon="upload"
          title="Upload completed XLSX" text="You already prepared the consolidated Excel outside the website." />
        <OptionCard selected={current === "build"} onSelect={() => setMode("build")} icon="layers"
          title="Create it here, stage by stage"
          text="Build it in the website from the RAW Excel in four saved stages."
          badge={status?.uploaded ? "RAW Excel received" : null} />
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        {current === "upload" ? uploadForm : <BuildPanel run={run} />}
      </div>
    </div>
  );
}

/** The "Raw CSV & Excel upload" step. The RAW Excel Wet Lab sent through the website
 * is the raw file, so when it is there this step is one confirmation instead of an upload.
 * `uploadForm` (the usual upload) stays available for files that came another way. */
export function RawStep({ run, onDone, uploadForm }) {
  const [status, setStatus] = useState(undefined);
  useEffect(() => {
    api.standardAlStatus(run.run_number).then(setStatus).catch(() => setStatus(null));
  }, [run.run_number]);

  const goBuild = useContext(BuildNavContext);
  const received = status?.uploaded;
  // Raw Excel already received: no confirmation step, go straight to the builder
  // (it is recorded as the raw backup automatically when the consolidated Excel is submitted).
  useEffect(() => { if (received) goBuild(run.run_number); }, [received, goBuild, run.run_number]);

  if (status === undefined || received) return <div className="py-3 flex justify-center"><Spinner /></div>;
  return uploadForm;
}

/* ------------------------------------------------------------- Builder dialog */

const STEPS = [
  { id: "sample_info", n: 1, label: "Sample Info" },
  { id: "fastp", n: 2, label: "Primary QC (Fastp)" },
  { id: "checklist", n: 3, label: "Gender Checklist" },
  { id: "hs_metrics", n: 4, label: "HS Metrics" },
  { id: "review", n: 5, label: "Review & submit" },
];

/** Step bar: white frosted track in the site palette; active tab is a brand-to-sky gradient with a soft glow, done tabs are emerald. */
function Stepper({ state, step, onStep }) {
  const doneOf = (s) => (s.id === "review" ? state.all_complete : state.stages[s.id].status === "completed");
  const cur = STEPS.find((s) => s.id === step);
  const doneCount = STEPS.filter(doneOf).length;
  return (
    <nav aria-label="Steps" className="flex items-center gap-3 shrink-0 max-w-full">
      <div className="relative">
        <ol className="inline-flex items-center gap-1 p-1 rounded-2xl bg-white ring-1 ring-slate-200 shadow-[0_4px_14px_-4px_rgba(15,23,42,0.15)]">
          {STEPS.map((s) => {
            const done = doneOf(s);
            const active = step === s.id;
            return (
              <li key={s.id}>
                <button type="button" onClick={() => onStep(s.id)} aria-current={active ? "step" : undefined} title={`${s.n}. ${s.label}`}
                  className={`w-8 h-8 rounded-xl text-[13px] font-extrabold grid place-items-center transition-all duration-300
                    ${active ? "bg-gradient-to-br from-brand-600 to-sky-500 text-white shadow-lg shadow-brand-500/40 scale-105"
                      : done ? "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200 hover:bg-emerald-100"
                      : "text-slate-400 hover:text-brand-700 hover:bg-brand-50"}`}>
                  {done ? (
                    <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5l4 4 8-9" /></svg>
                  ) : s.n}
                </button>
              </li>
            );
          })}
        </ol>
        {/* overall progress hairline */}
        <span className="absolute left-3 right-3 -bottom-1.5 h-[3px] rounded-full bg-slate-200/80 overflow-hidden" aria-hidden="true">
          <span className="block h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-500 transition-all duration-500" style={{ width: `${(doneCount / STEPS.length) * 100}%` }} />
        </span>
      </div>
      {/* fixed width so changing step names never shifts the bar or the toolbar next to it */}
      <span className="leading-tight whitespace-nowrap w-[10.5rem] border-l-2 border-brand-500/70 pl-3">
        <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-brand-600">Step {cur?.n} <span className="text-slate-300">/</span> {STEPS.length}</span>
        <span className="block text-[13.5px] font-bold text-slate-900 truncate" title={cur?.label}>{cur?.label}</span>
      </span>
    </nav>
  );
}

export function ConsolidatedBuilder({ runNumber, onClose, onSubmitted, fs = false, fsToolbar = null }) {
  const [state, setState] = useState(null);
  const [step, setStep] = useState("sample_info");
  const [loadError, setLoadError] = useState(null);
  const [working, setWorking] = useState(false);
  // The active stage puts its "save, check and finish this stage" routine here.
  const continueRef = useRef(null);

  useEffect(() => {
    api.consolidated.get(runNumber).then((st) => {
      setState(st);
      // Resume at the first stage that still needs work.
      const next = ["sample_info", "fastp", "checklist", "hs_metrics"].find((id) => st.stages[id].status !== "completed");
      setStep(next || "review");
    }).catch((e) => setLoadError(e.message));
  }, [runNumber]);

  const idx = STEPS.findIndex((s) => s.id === step);
  const goTo = (id) => { setStep(id); window.scrollTo({ top: 0 }); };

  async function saveAndContinue() {
    setWorking(true);
    try {
      const ok = (await continueRef.current?.()) !== false;
      if (ok) goTo(STEPS[idx + 1].id);
      else window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setWorking(false);
    }
  }

  const stageProps = { state, setState, runNumber, continueRef };

  return (
    <div data-fs={fs ? "" : undefined} className={fs ? "h-full flex flex-col pb-[4.5rem]" : "card overflow-hidden"}>
      <header className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-4 sm:px-8 py-4 ${fs ? "shrink-0 bg-white border-b border-slate-200" : "border-b border-slate-200 bg-slate-50/70"}`}>
        <button className="btn-ghost py-1.5 px-3 text-xs" onClick={onClose}>← All runs</button>
        <div className="flex-1 min-w-0">
          <h2 className={`text-lg font-bold text-slate-900`}>Build consolidated Excel <span className={`font-mono text-brand-700`}>· {runNumber}</span></h2>
          {state && <p className={`text-xs truncate text-slate-500`}>{state.standard_al.filename} · {state.standard_al.sample_count} samples · progress is saved automatically</p>}
        </div>
        {state && <Stepper state={state} step={step} onStep={goTo} fs={fs} />}
        {fsToolbar && <div className="shrink-0">{fsToolbar}</div>}
      </header>

      <div className={fs ? "flex-1 min-h-0 flex flex-col p-4 sm:p-6" : ""}>
      {loadError && <div className="p-4"><Alert kind="error">{loadError}</Alert></div>}
      {!state && !loadError && <div className="p-10 flex justify-center"><Spinner /></div>}

      {state && (
        <>
          <div className={fs ? "flex-1 min-h-0 flex flex-col" : "lg:flex lg:items-stretch lg:min-h-[calc(100vh-15rem)]"}>
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">
              <div className={`flex-1 ${fs ? "min-h-0 overflow-auto" : "p-4 sm:p-6 xl:p-8 bg-white"}`}>
                {!state.editable && (
                  <div className="mb-4"><ReopenBanner runNumber={runNumber} setState={setState} setStep={setStep} /></div>
                )}
                {step === "sample_info" && <SampleInfoStage {...stageProps} />}
                {step === "fastp" && <FastpStage {...stageProps} />}
                {step === "checklist" && <ChecklistStage {...stageProps} />}
                {step === "hs_metrics" && <HsStage {...stageProps} />}
                {step === "review" && <ReviewStage state={state} runNumber={runNumber} onSubmitted={onSubmitted} />}
              </div>
            </div>
          </div>

          {step !== "review" && (
            <footer className={`sticky bottom-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-8 py-3.5 ${fs ? "!fixed inset-x-0 bottom-0 bg-white border-t border-slate-200" : "border-t border-slate-200 bg-white/95 backdrop-blur shadow-[0_-4px_12px_rgba(15,23,42,0.05)]"}`}>
              <button className="btn-ghost" disabled={idx === 0 || working} onClick={() => goTo(STEPS[idx - 1].id)}>← Back</button>
              <span className="text-sm font-semibold text-brand-700 hidden sm:inline">Step {idx + 1} of {STEPS.length}</span>
              <button className="btn-primary min-w-[11rem]" disabled={working} onClick={saveAndContinue}>
                {working ? <Spinner /> : null}
                {working ? "Checking…" : state.editable ? (idx === 3 ? "Save & review" : "Save & continue") : "Next"}
                {!working && <span aria-hidden="true">→</span>}
              </button>
            </footer>
          )}
        </>
      )}
      </div>
    </div>
  );
}

/** Shown when the consolidated Excel was already submitted: edit it again and re-submit. */
function ReopenBanner({ runNumber, setState, setStep }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function reopen() {
    if (!window.confirm(
      "Edit this consolidated Excel again?\n\nThe run goes back to the 'Consolidated Excel upload' step, and the heads and Wet Lab are told " +
      "that any earlier approval no longer holds until you re-submit.")) return;
    setBusy(true); setError(null);
    try {
      setState(await api.consolidated.reopenRun(runNumber));
      setStep("sample_info");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      {error && <Alert kind="error" onDismiss={() => setError(null)}>{error}</Alert>}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3">
        <p className="text-sm text-slate-700 flex-1 min-w-[14rem]">
          This consolidated Excel has been <span className="font-semibold">submitted</span>, so it is locked. You can still edit it and submit it again.
        </p>
        <button className="btn-primary" onClick={reopen} disabled={busy}>
          {busy ? <Spinner /> : <Icon name="notepadPen" size={15} />} Edit &amp; re-submit
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- shared stage chrome */

function useStage(state, setState, runNumber, stage) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [details, setDetails] = useState([]);
  const [notes, setNotes] = useState([]);
  const st = state.stages[stage];

  /** Runs `fn`; returns true when it succeeded, false when it failed (error shown). */
  const run = useCallback(async (key, fn) => {
    setBusy(key); setError(null); setDetails([]);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e.message); setDetails(e.details || []);
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const complete = () => run("complete", async () => setState(await api.consolidated.complete(runNumber, stage)));
  const upload = (files) => run("upload", async () => {
    const r = await api.consolidated.upload(runNumber, stage, files);
    setState(r.state);
    const notes = [`${r.matched} sample${r.matched === 1 ? "" : "s"} matched.`, ...r.notes];
    // Auto-save: mark the stage complete right after the upload. If something is still missing, leave it open for fixing.
    try {
      setState(await api.consolidated.complete(runNumber, stage));
      notes.push("Saved automatically.");
    } catch (e) {
      notes.push(`Not saved yet: ${e.message}`);
    }
    setNotes(notes);
  });
  const clear = () => {
    if (!window.confirm("Remove everything uploaded or entered in this stage, so you can start again?")) return;
    return run("clear", async () => setState(await api.consolidated.clear(runNumber, stage)));
  };
  const download = (withPrevious) => run("download", () => downloadStageExcel(runNumber, stage, withPrevious));
  return { st, stage, busy, error, details, notes, setNotes, run, complete, upload, clear, download, setError };
}

/** Registers "what Save & continue does" for the current stage. */
function useContinue(continueRef, ctl, state, { dirty, save }) {
  continueRef.current = async () => {
    if (!state.editable) return true;
    if (dirty) {
      if (!(await save())) return false;
    } else if (ctl.st.status === "completed") {
      return true;
    }
    return ctl.complete();
  };
}

function DropZone({ title, hint, accept, multiple, busy, onFiles, disabled, badge, compact }) {
  const ref = useRef(null);
  const take = (list) => { const f = [...(list || [])]; if (f.length) onFiles(f); };
  const { over, dropProps, rejected } = useFileDrop({ accept, multiple, disabled: busy || disabled, onFiles });
  return (
    <div
      {...dropProps}
      className={`rounded-xl border-2 border-dashed text-center px-6 ${compact ? "py-8" : "py-14"} transition ${disabled ? "border-slate-200 bg-slate-50 opacity-60" : over ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-white hover:border-brand-400 hover:bg-brand-50/30"}`}
    >
      <input ref={ref} type="file" className="hidden" accept={accept} multiple={multiple}
        onChange={(e) => { take(e.target.files); e.target.value = ""; }} />
      {busy ? <div className="flex flex-col items-center gap-2 text-sm text-slate-600"><Spinner />Reading files…</div> : (
        <>
          <span className="mx-auto w-14 h-14 rounded-full bg-brand-50 text-brand-700 grid place-items-center"><Icon name="upload" size={26} /></span>
          <p className="mt-3 text-lg font-semibold text-slate-800">{title}</p>
          {badge && <span className="chip bg-slate-100 text-slate-600 mt-1">{badge}</span>}
          {hint && <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">{hint}</p>}
          <button type="button" className="btn-primary mt-4" disabled={disabled} onClick={() => ref.current?.click()}>Choose {multiple ? "files" : "file"}</button>
          {!disabled && <p className="text-xs text-slate-400 mt-2">or drag and drop here</p>}
          {rejected && <p className="text-xs text-rose-600 mt-2" role="alert">{rejected}</p>}
        </>
      )}
    </div>
  );
}

/** "42 of 48 ready" bar with optional actions on the right. */
const SummarySlotContext = createContext(null);

function Summary({ ready, total, label, children }) {
  const slot = useContext(SummarySlotContext);
  const all = ready === total && total > 0;
  // Rendered into the stage heading row (right side) so it doesn't take a row of its own.
  if (!slot) return null;
  return createPortal(
    <div className="summary-bar flex flex-wrap items-center justify-end gap-x-2.5 gap-y-1">
      <span className={`text-xs font-semibold whitespace-nowrap ${all ? "text-emerald-700" : "text-slate-700"}`}>
        {all ? "✓ " : ""}{ready} of {total} samples {label}
      </span>
      <div className="h-1.5 w-20 rounded-full bg-slate-200/80 overflow-hidden hidden sm:block">
        <div className={`h-full ${all ? "bg-emerald-500" : "bg-brand-600"}`} style={{ width: `${total ? (ready / total) * 100 : 0}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>,
    slot
  );
}

/** "Download" dropdown: this stage on its own, or this stage plus every earlier one, as .xlsx. */
function StageDownload({ ctl }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const first = ctl.stage === "sample_info";
  const empty = ctl.st.status === "pending";
  const pick = (withPrev) => { setOpen(false); ctl.download(withPrev); };
  const item = "w-full text-left px-3 py-2 rounded-lg hover:bg-brand-50 flex flex-col";
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="btn-ghost !px-2.5 !py-1 !text-xs" disabled={empty || ctl.busy === "download"}
        title={empty ? "Nothing to download yet" : "Download as Excel"} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {ctl.busy === "download" ? <Spinner /> : <Icon name="download" size={13} />} Download
        <svg viewBox="0 0 20 20" className="w-3 h-3 ml-0.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-1.5 w-60 p-1 rounded-xl bg-white ring-1 ring-slate-200 shadow-xl text-sm">
          <button role="menuitem" className={item} onClick={() => pick(false)}>
            <span className="font-semibold text-slate-900">This stage only</span>
            <span className="text-xs text-slate-500">Excel with just this stage's sheet</span>
          </button>
          {!first && (
            <button role="menuitem" className={item} onClick={() => pick(true)}>
              <span className="font-semibold text-slate-900">With previous stages</span>
              <span className="text-xs text-slate-500">This stage plus all earlier stages</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function StageShell({ title, desc, ctl, children }) {
  const [slot, setSlot] = useState(null);
  return (
    <SummarySlotContext.Provider value={slot}>
    <section className="stage-shell space-y-3">
        <div className="border-b border-slate-200 pb-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <div>
            <h3 className="text-lg font-bold text-slate-900 leading-tight">{title}</h3>
            {desc && <p className="text-sm text-slate-500 mt-0.5 max-w-3xl">{desc}</p>}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2.5 gap-y-1">
            <div ref={setSlot} />
            <StageDownload ctl={ctl} />
          </div>
        </div>
      {ctl.error && <Alert kind="error" onDismiss={() => ctl.setError(null)}>{ctl.error}</Alert>}
      <ErrorList title="Fix these before continuing" items={ctl.details} />
      {ctl.notes.length > 0 && (
        <Alert kind="info" onDismiss={() => ctl.setNotes([])}>
          <ul className="space-y-0.5 max-h-28 overflow-auto">{ctl.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </Alert>
      )}
      {children}
    </section>
    </SummarySlotContext.Provider>
  );
}

/** Data stays read-only until the user clicks Edit; "Done" locks it again. */
function EditToggle({ editing, onToggle, disabled }) {
  return editing ? (
    <button className="btn-primary !px-3 !py-1 !text-xs" onClick={onToggle} disabled={disabled}>Done</button>
  ) : (
    <button className="btn-ghost !px-3 !py-1 !text-xs" onClick={onToggle} disabled={disabled} title="Edit these values">
      <Icon name="notepadPen" size={14} /> Edit
    </button>
  );
}

const TH = "px-2 py-2 font-semibold text-left whitespace-nowrap";
const TD = "px-2 py-1 align-middle";
function Cell({ value, onChange, disabled, wide, invalid, mono, onPaste, onBlur }) {
  return (
    <input
      className={`field !py-1 !px-2 text-xs ${wide ? "min-w-[11rem]" : "min-w-[6rem]"} ${mono ? "font-mono" : ""} ${invalid ? "!border-red-400 bg-red-50" : ""}`}
      value={value ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur ? (e) => onBlur(e.target.value) : undefined}
      onPaste={onPaste ? (e) => {
        const t = e.clipboardData.getData("text");
        // A block copied from Excel (several cells) fills the grid starting here.
        if (t.includes("\t") || /\r?\n./.test(t.trim() === t ? t : t.replace(/\s+$/, ""))) { e.preventDefault(); onPaste(t); }
      } : undefined} />
  );
}

/** "a\tb\nc\td" -> [["a","b"],["c","d"]] (Excel / Sheets clipboard text). */
function parseClipboard(text) {
  return text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t").map((v) => v.trim()));
}

// Friendly typing for fastp cells: "103.797322" -> "103.797322 M", "150" -> "150bp", "96.63" -> "(96.630000%)".
function normFastp(field, v) {
  const t = String(v ?? "").trim();
  if (!t) return t;
  if (field === "reads") {
    const m = /^(\d+)(?:\.(\d{0,6}))?\s*M?$/i.exec(t);
    return m ? `${m[1]}.${(m[2] || "").padEnd(6, "0")} M` : t;
  }
  if (field === "size") {
    const m = /^(\d+)\s*(?:bp)?$/i.exec(t);
    return m ? `${m[1]}bp` : t;
  }
  if (field === "q30") {
    const m = /^\(?\s*(\d+(?:\.\d+)?)\s*%?\s*\)?$/.exec(t);
    return m ? `(${Number(m[1]).toFixed(6)}%)` : t;
  }
  return t;
}
function Table({ head, children }) {
  return (
    <div className="table-scroll border border-slate-200 rounded-lg overflow-auto max-h-[calc(100vh-22rem)] min-h-[16rem]">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>{head.map((h) => <th key={h} className={TH}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------- Stage 1 */

function SampleInfoStage({ state, setState, runNumber, continueRef }) {
  const ctl = useStage(state, setState, runNumber, "sample_info");
  const [edits, setEdits] = useState({});
  const [manual, setManual] = useState(false);
  const [editing, setEditing] = useState(false);
  const canEdit = state.editable;
  const locked = !canEdit || !editing;
  // Stage 1 shows only these Sample-Info columns (the rest are filled in later stages / by the backend).
  const SHOWN_FIELDS = ["gen_id", "test", "client", "gender_trf"];
  const fields = state.sample_info_fields.filter((f) => SHOWN_FIELDS.includes(f.key));
  const byId = useMemo(() => Object.fromEntries(state.sample_info.map((r) => [r.sample_id, r])), [state.sample_info]);
  const dirty = Object.keys(edits).length > 0;
  const val = (sid, k) => (edits[sid]?.[k] !== undefined ? edits[sid][k] : byId[sid]?.[k]);
  const missing = (sid, f) => f.required && !String(val(sid, f.key) ?? "").trim();
  const hasData = state.sample_info.some((r) => fields.some((f) => r[f.key]));
  const ready = state.samples.filter((s) => !fields.some((f) => missing(s.sample_id, f))).length;

  const set = (sid, k, v) => setEdits((e) => ({ ...e, [sid]: { ...e[sid], [k]: v } }));
  const save = () => ctl.run("save", async () => {
    const rows = Object.entries(edits).map(([sample_id, v]) => ({ sample_id, ...v }));
    setState(await api.consolidated.save(runNumber, "sample_info", rows));
    setEdits({});
  });
  useContinue(continueRef, ctl, state, { dirty, save });

  // Paste a block copied from Excel: rows go down the samples, columns across the fields.
  const pasteBlock = (r0, c0, text) => {
    parseClipboard(text).forEach((cells, dr) => {
      const smp = state.samples[r0 + dr];
      if (!smp) return;
      cells.forEach((v, dc) => { const f = fields[c0 + dc]; if (f) set(smp.sample_id, f.key, v); });
    });
  };

  // Overview: total samples, count per Test value, and POC / AF / CUS counts (from sample name / Anderson ID).
  const testCounts = {};
  state.samples.forEach((s) => {
    const t = String(val(s.sample_id, "test") ?? "").trim();
    if (t) testCounts[t] = (testCounts[t] || 0) + 1;
  });
  const typeCount = (tag) => state.samples.filter((s) =>
    new RegExp(`(^|[^a-z])${tag}([^a-z]|$)`, "i").test(`${s.sample_name ?? ""} ${s.anderson_id ?? ""}`)).length;
  const total = state.samples.length;
  const testList = Object.entries(testCounts).sort((a, b) => b[1] - a[1]);
  const TYPE_TILES = [
    { tag: "poc", label: "POC", bar: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50 border-emerald-100" },
    { tag: "af", label: "AF", bar: "bg-amber-500", text: "text-amber-700", bg: "bg-amber-50 border-amber-100" },
    { tag: "cus", label: "CUS", bar: "bg-violet-500", text: "text-violet-700", bg: "bg-violet-50 border-violet-100" },
  ];

  return (
    <StageShell ctl={ctl} title="1. Sample Info">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span className="text-sm text-slate-900"><b className="text-base tabular-nums">{total}</b> samples</span>
        <span className="h-4 w-px bg-slate-300" />
        {TYPE_TILES.map((t) => (
          <span key={t.tag} className="inline-flex items-center gap-1.5">
            <i className={`h-2 w-2 rounded-full ${t.bar}`} />{t.label} <b className="text-slate-900 tabular-nums">{typeCount(t.tag)}</b>
          </span>
        ))}
        <span className="h-4 w-px bg-slate-300" />
        {testList.length
          ? testList.map(([t, n]) => <span key={t}>{t} <b className="text-slate-900 tabular-nums">{n}</b></span>)
          : <span className="text-slate-400">Test counts appear once details are filled in</span>}
      </div>
      {!hasData && !manual && !dirty ? (
        <>
          <DropZone title="Upload the sample details file" accept=".xlsx,.xlsm,.csv" busy={ctl.busy === "upload"}
            onFiles={(f) => ctl.upload(f[0])} />
          <p className="text-center text-sm text-slate-500">
            No file? <button className="font-semibold text-brand-800 hover:underline" onClick={() => { setManual(true); setEditing(true); }}>Type the details in manually</button>
          </p>
        </>
      ) : (
        <>
          <Summary ready={ready} total={state.samples.length} label="complete">
            {canEdit && <EditToggle editing={editing} onToggle={() => setEditing((v) => !v)} />}
            {!locked && hasData && <button className="btn-ghost !px-2 !py-1 !text-xs" title="Remove uploaded data" onClick={ctl.clear} disabled={!!ctl.busy}><Icon name="x" size={13} /> Remove data</button>}
          </Summary>
          <Table head={["#", "Sample_ID", "Sample name", "Anderson ID", ...fields.map((f) => f.label + (f.required ? " *" : ""))]}>
            {state.samples.map((s, i) => (
              <tr key={s.sample_id} className="hover:bg-slate-50">
                <td className={`${TD} text-slate-400 tabular-nums`}>{i + 1}</td>
                <td className={`${TD} font-mono text-xs whitespace-nowrap`}>{s.sample_id}</td>
                <td className={`${TD} text-xs min-w-[14rem]`}>{s.sample_name}</td>
                <td className={`${TD} font-mono text-xs`}>{s.anderson_id}</td>
                {fields.map((f) => (
                  <td key={f.key} className={TD}>
                    <Cell value={val(s.sample_id, f.key)} disabled={locked} wide={["gen_id", "test", "client", "repeat_results", "repeat_invalid"].includes(f.key)}
                      invalid={missing(s.sample_id, f)} onChange={(v) => set(s.sample_id, f.key, v)}
                      onPaste={(t) => pasteBlock(i, fields.findIndex((x) => x.key === f.key), t)} />
                  </td>
                ))}
              </tr>
            ))}
          </Table>
        </>
      )}
    </StageShell>
  );
}

/* ------------------------------------------------------------- Stage 2 */

// Same formula as the Fastp sheet: ROUND(reads x size / 1e9, 2) — shown for review only.
function totalGb(reads, size) {
  try {
    const r = BigInt(String(reads).replace(" M", "").replace(".", ""));
    const s = BigInt(String(size).replace("bp", ""));
    const cents = (r * s * 100n + 500_000_000n) / 1_000_000_000n; // half-up
    return `${Number(cents) / 100} GB`;
  } catch {
    return "";
  }
}

function FastpStage({ state, setState, runNumber, continueRef }) {
  const ctl = useStage(state, setState, runNumber, "fastp");
  const [edits, setEdits] = useState({});
  const [manual, setManual] = useState(false);
  const [editing, setEditing] = useState(false);
  const canEdit = state.editable;
  const locked = !canEdit || !editing;
  const dirty = Object.keys(edits).length > 0;
  const val = (row, part, f) => edits[row.sample_id]?.[part]?.[f] ?? row[part][f];
  const set = (sid, part, f, v) =>
    setEdits((e) => ({ ...e, [sid]: { ...e[sid], [part]: { ...e[sid]?.[part], [f]: v } } }));
  const save = () => ctl.run("save", async () => {
    const rows = Object.entries(edits).map(([sample_id, v]) => ({ sample_id, ...v }));
    setState(await api.consolidated.save(runNumber, "fastp", rows));
    setEdits({});
  });
  useContinue(continueRef, ctl, state, { dirty, save });

  // Paste a block from Excel: rows = samples, columns = before reads/size/Q30, after reads/size/Q30.
  const FP_COLS = [["before", "reads"], ["before", "size"], ["before", "q30"], ["after", "reads"], ["after", "size"], ["after", "q30"]];
  const pasteBlock = (r0, c0, text) => {
    parseClipboard(text).forEach((cells, dr) => {
      const row = state.fastp[r0 + dr];
      if (!row) return;
      cells.forEach((v, dc) => { const col = FP_COLS[c0 + dc]; if (col) set(row.sample_id, col[0], col[1], normFastp(col[1], v)); });
    });
  };

  const noGen = state.sample_info.every((r) => !r.gen_id);
  const hasData = state.fastp.some((r) => ["before", "after"].some((p) => ["reads", "size", "q30"].some((f) => r[p][f])));
  const rowReady = (r) => ["before", "after"].every((p) => ["reads", "size", "q30"].every((f) => val(r, p, f)));
  const ready = state.fastp.filter(rowReady).length;

  return (
    <StageShell ctl={ctl} title="2. Primary QC (Fastp)">
      {noGen && <Alert kind="warn">Go back to step 1 and add the Gen_IDs first — fastp files are matched to samples by Gen_ID.</Alert>}
      {!hasData && !manual && !dirty ? (
        <>
          <div className="max-w-xl mx-auto">
            <DropZone compact title="Upload fastp file" hint="Accepted format: Excel (.xlsx, .xlsm)" accept=".xlsx,.xlsm" busy={ctl.busy === "upload"} onFiles={(f) => ctl.upload(f[0])} />
          </div>
          <p className="text-center text-sm text-slate-500">
            No file? <button className="font-semibold text-brand-800 hover:underline" onClick={() => { setManual(true); setEditing(true); }}>Type the values in manually</button>
          </p>
        </>
      ) : (
        <>
          <Summary ready={ready} total={state.fastp.length} label="have all fastp values">
            {canEdit && <EditToggle editing={editing} onToggle={() => setEditing((v) => !v)} />}
            {!locked && hasData && <button className="btn-ghost" onClick={ctl.clear} disabled={!!ctl.busy}><Icon name="x" size={15} /> Remove uploaded data</button>}
          </Summary>
          <div className="table-scroll border border-slate-200 rounded-lg overflow-auto max-h-[calc(100vh-22rem)] min-h-[16rem]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className={TH} rowSpan={2}>#</th><th className={TH} rowSpan={2}>Sample_ID</th><th className={TH} rowSpan={2}>Gen_ID</th>
                  <th className={`${TH} text-center border-l`} colSpan={4}>Before fastp</th>
                  <th className={`${TH} text-center border-l`} colSpan={4}>After fastp</th>
                </tr>
                <tr>
                  {["Reads", "Size", "Q30", "Total"].map((h) => <th key={"b" + h} className={`${TH} ${h === "Reads" ? "border-l" : ""}`}>{h}</th>)}
                  {["Reads", "Size", "Q30", "Total"].map((h) => <th key={"a" + h} className={`${TH} ${h === "Reads" ? "border-l" : ""}`}>{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.fastp.map((row, i) => {
                  const bTotal = totalGb(val(row, "before", "reads"), val(row, "before", "size"));
                  const aTotal = totalGb(val(row, "after", "reads"), val(row, "before", "size"));
                  return (
                    <tr key={row.sample_id} className="hover:bg-slate-50">
                      <td className={`${TD} text-slate-400`}>{i + 1}</td>
                      <td className={`${TD} font-mono text-xs whitespace-nowrap`}>{row.sample_id}</td>
                      <td className={`${TD} font-mono text-xs whitespace-nowrap`}>{row.gen_id}</td>
                      {["before", "after"].map((part) => (
                        ["reads", "size", "q30"].map((f, k) => (
                          <td key={part + f} className={`${TD} ${k === 0 ? "border-l" : ""}`}>
                            <Cell value={val(row, part, f)} disabled={locked} mono
                              invalid={!val(row, part, f)} onChange={(v) => set(row.sample_id, part, f, v)}
                              onBlur={(v) => { const n = normFastp(f, v); if (n !== v) set(row.sample_id, part, f, n); }}
                              onPaste={(t) => pasteBlock(i, (part === "before" ? 0 : 3) + k, t)} />
                          </td>
                        )).concat(<td key={part + "t"} className={`${TD} text-xs tabular-nums whitespace-nowrap`}>{part === "before" ? bTotal : aTotal}</td>)
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </StageShell>
  );
}

/* ------------------------------------------------------------- Stage 3 */

function ChecklistStage({ state, setState, runNumber, continueRef }) {
  const ctl = useStage(state, setState, runNumber, "checklist");
  const [edits, setEdits] = useState({});
  const [editing, setEditing] = useState(false);
  const canEdit = state.editable;
  const locked = !canEdit || !editing;
  const dirty = Object.keys(edits).length > 0;
  const cols = state.checklist_columns;
  const REVIEW = cols.indexOf("Review");
  const STATUS = cols.indexOf("Status");
  const SHOW = ["S.No", "Anderson_ID", "Sample_Name", "Test", "Gen_ID", "Gender_TRF", "Gender_IGV", "Status", "Review"]
    .map((c) => cols.indexOf(c)).filter((i) => i >= 0);
  const save = () => ctl.run("save", async () => {
    setState(await api.consolidated.save(runNumber, "checklist", Object.entries(edits).map(([sample_id, review]) => ({ sample_id, review }))));
    setEdits({});
  });
  useContinue(continueRef, ctl, state, { dirty, save });

  const blocked = ["sample_info", "fastp"].filter((id) => state.stages[id].status !== "completed");
  const hasGender = state.sample_info.some((r) => r.gender_igv);
  // The two upload boxes come first; the table shows once a file is uploaded, "continue without" is
  // chosen, or the stage was already completed. (Gender_IGV may already hold values from Sample Info.)
  const [skip, setSkip] = useState(state.stages.checklist.status === "completed");
  const uploadGender = (f) => ctl.run("upload", async () => {
    const r = await api.consolidated.uploadGender(runNumber, f[0]);
    setState(r.state);
    setSkip(true);
    ctl.setNotes([...r.notes]);
  });
  const genderBox = (
    <DropZone compact title="Upload gender file" hint="Accepted formats: TSV (.tsv, .txt) or Excel (.xlsx, .xlsm)"
      accept=".tsv,.txt,.xlsx,.xlsm" busy={ctl.busy === "upload"} onFiles={uploadGender} />
  );

  return (
    <StageShell ctl={ctl} title="3. Gender Checklist">
      {blocked.length > 0 && (
        <Alert kind="warn">
          Finish {blocked.map((id) => state.stages[id].title).join(" and ")} first — the checklist is built from {blocked.length > 1 ? "them" : "it"}.
        </Alert>
      )}
      {!skip && canEdit ? (
        <>
          <div className="max-w-xl mx-auto">{genderBox}</div>
          <p className="text-center text-sm text-slate-500">
            No file? <button className="font-semibold text-brand-800 hover:underline" onClick={() => setSkip(true)}>Continue without gender</button>
          </p>
        </>
      ) : blocked.length > 0 ? null : (
      <>
      {blocked.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-gradient-to-r from-slate-50 to-white px-4 py-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-brand-800"><Icon name="upload" size={16} /></span>
            <div className="mr-2 leading-tight">
              <div className="text-sm font-semibold text-slate-800">{hasGender ? "Gender file loaded" : "No gender file"}</div>
              <div className="text-xs text-slate-500">{state.checklist.length} samples</div>
            </div>
            {[["Match", "bg-emerald-100 text-emerald-800"], ["Mismatch", "bg-red-100 text-red-800"], ["Pending", "bg-slate-100 text-slate-600"]].map(([k, cls]) => (
              <span key={k} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>
                {state.checklist.filter((r) => r.values[STATUS] === k).length} {k}
              </span>
            ))}
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              {hasGender && (
                <button className="btn-ghost !text-red-700 hover:!bg-red-50" disabled={!!ctl.busy} onClick={() => {
                  if (!window.confirm("Remove all Gender_IGV values?")) return;
                  ctl.run("clear", async () => { setState(await api.consolidated.clearGender(runNumber)); ctl.setNotes([]); setSkip(false); });
                }}><Icon name="x" size={15} /> Remove uploaded gender</button>
              )}
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
              <EditToggle editing={editing} onToggle={() => setEditing((v) => !v)} />
            </div>
          )}
        </div>
      )}
      <Table head={cols.filter((_, i) => SHOW.includes(i))}>
        {state.checklist.map((r) => (
          <tr key={r.sample_id} className="hover:bg-slate-50">
            {r.values.map((v, i) => !SHOW.includes(i) ? null : i === REVIEW ? (
              <td key={i} className={TD}>
                <Cell value={edits[r.sample_id] ?? v} disabled={locked} onChange={(x) => setEdits((e) => ({ ...e, [r.sample_id]: x }))} />
              </td>
            ) : i === STATUS ? (
              <td key={i} className={TD}>
                <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  v === "Match" ? "bg-emerald-100 text-emerald-800" : v === "Mismatch" ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-600"}`}>{v}</span>
              </td>
            ) : (
              <td key={i} className={`${TD} text-xs whitespace-nowrap ${i === 2 ? "min-w-[14rem] whitespace-normal" : ""}`}>
                {v === null || v === undefined ? "" : String(v)}
              </td>
            ))}
          </tr>
        ))}
      </Table>
      </>
      )}
    </StageShell>
  );
}

/* ------------------------------------------------------------- Stage 4 */

function HsStage({ state, setState, runNumber, continueRef }) {
  const ctl = useStage(state, setState, runNumber, "hs_metrics");
  const [mode, setMode] = useState(null); // null | "manual"
  const [editing, setEditing] = useState(false);
  const locked = !state.editable;
  useContinue(continueRef, ctl, state, { dirty: false, save: async () => true });
  const have = state.hs.filter((h) => h.present).length;
  const ready = state.hs.filter((h) => h.present && !h.missing?.length).length;

  const saveRows = (rows) => ctl.run("save", async () => setState(await api.consolidated.save(runNumber, "hs_metrics", rows)));

  const manualButtons = !locked && (
    <>
      <button className="btn-ghost" onClick={() => setMode("manual")}><Icon name="notepadPen" size={15} /> Enter manually</button>
    </>
  );

  return (
    <StageShell ctl={ctl} title="4. HS Metrics">
      {mode === "manual" && <HsManual state={state} busy={ctl.busy === "save"} onSave={saveRows} onClose={() => setMode(null)} />}
      {mode === null && (have === 0 ? (
        <>
          <div className="max-w-xl mx-auto">
            <DropZone compact title="Upload HS metrics" hint="Accepted formats: Text (.txt, .metrics), TSV (.tsv) or Excel (.xlsx, .xlsm)"
              accept=".txt,.metrics,.tsv,.xlsx,.xlsm" multiple busy={ctl.busy === "upload"} onFiles={ctl.upload} />
          </div>
          <div className="flex flex-wrap justify-center items-center gap-2 text-sm text-slate-500">
            No files? {manualButtons}
          </div>
        </>
      ) : (
        <>
          <Summary ready={ready} total={state.hs.length} label="have all HS metrics">
            {!locked && <EditToggle editing={editing} onToggle={() => setEditing((v) => !v)} />}
            {!locked && editing && <button className="btn-ghost" onClick={ctl.clear} disabled={!!ctl.busy}><Icon name="x" size={15} /> Remove uploaded data</button>}
          </Summary>
          <HsManual embedded readOnly={locked || !editing} state={state} busy={ctl.busy === "save"} onSave={saveRows} />
        </>
      ))}
    </StageShell>
  );
}

/** One sample at a time: pick a sample on the left, fill its metrics on the right. */
function HsManual({ state, busy, onSave, onClose, embedded, readOnly }) {
  const first = state.hs.find((h) => !h.present || h.missing?.length)?.sample_id || state.hs[0]?.sample_id;
  const [sid, setSid] = useState(first);
  const [edits, setEdits] = useState({});
  const labels = state.hs_metric_labels;
  const genIds = useMemo(() => Object.fromEntries(state.sample_info.map((r) => [r.sample_id, r.gen_id])), [state.sample_info]);
  const stored = state.hs_values[sid] || {};
  const val = (l) => (edits[l] !== undefined ? edits[l] : stored[l] ?? "");
  const filled = labels.filter((l) => String(val(l)).trim() !== "").length;
  const dirty = Object.keys(edits).length > 0;

  const pick = (id) => {
    if (dirty && !window.confirm("Discard the unsaved values for this sample?")) return;
    setEdits({}); setSid(id);
  };
  async function save(next) {
    await onSave([{ sample_id: sid, metrics: edits }]);
    setEdits({});
    if (next) {
      const idx = state.hs.findIndex((h) => h.sample_id === sid);
      const n = state.hs[idx + 1];
      if (n) setSid(n.sample_id);
    }
  }

  return (
    <div className="space-y-3">
      {!embedded && (
        <div className="flex items-center gap-2">
          <button className="btn-ghost py-1.5 px-3 text-xs" onClick={onClose} disabled={busy}>← Back</button>
          <span className="text-sm text-slate-500">Type each value as it appears in the Picard file. <span className="font-medium">PCT_TARGET_BASES_0X</span> is calculated for you.</span>
        </div>
      )}
      <div className="grid lg:grid-cols-[27rem_1fr] gap-4">
        <ul className="border border-slate-200 rounded-lg overflow-auto max-h-[calc(100vh-24rem)] min-h-[12rem] divide-y divide-slate-100">
          <li className="sticky top-0 z-10 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 grid grid-cols-[0.5rem_minmax(0,1fr)_7rem_5.5rem] items-center gap-2">
            <span /><span>Sample ID</span><span>Gen ID</span><span>Status</span>
          </li>
          {state.hs.map((h) => (
            <li key={h.sample_id}>
              <div role="button" tabIndex={0} onClick={() => { if (!window.getSelection()?.toString()) pick(h.sample_id); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(h.sample_id); } }}
                className={`w-full text-left px-3 py-2 text-xs grid grid-cols-[0.5rem_minmax(0,1fr)_7rem_5.5rem] items-center gap-2 cursor-pointer select-text ${h.sample_id === sid ? "bg-brand-50 font-semibold" : "hover:bg-slate-50"}`}>
                <span className={`w-2 h-2 rounded-full shrink-0 ${!h.present ? "bg-red-400" : h.missing?.length ? "bg-amber-400" : "bg-emerald-500"}`} />
                <span className="font-mono truncate">{h.sample_id}</span>
                <span className="font-mono text-slate-500 truncate" title="Gen ID">
                  {genIds[h.sample_id] || "—"}
                </span>
                {!h.present
                  ? <span className="chip justify-self-start bg-red-50 text-red-700 whitespace-nowrap">No data</span>
                  : h.missing?.length
                    ? <span className="chip justify-self-start bg-amber-50 text-amber-700 whitespace-nowrap" title={h.missing.join(", ")}>{h.missing.length} missing</span>
                    : <span className="chip justify-self-start bg-emerald-50 text-emerald-700 whitespace-nowrap">Complete</span>}
              </div>
            </li>
          ))}
        </ul>
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h4 className="font-mono font-bold text-sm">{sid}</h4>
            <span className="text-xs text-slate-500">{filled} of {labels.length} metrics filled</span>
            {!readOnly && <div className="ml-auto flex gap-2">
              <button className="btn-ghost" onClick={() => save(false)} disabled={!dirty || busy}>Save</button>
              <button className="btn-primary" onClick={() => save(true)} disabled={!dirty || busy}>
                {busy ? <Spinner /> : null} Save &amp; next sample →
              </button>
            </div>}
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-x-4 gap-y-2 max-h-[calc(100vh-30rem)] min-h-[10rem] overflow-auto pr-1">
            {labels.map((l) => (
              <label key={l} className="block">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5 truncate" title={l}>{l}</span>
                <input className={`field !py-1 !px-2 text-xs font-mono ${String(val(l)).trim() === "" ? "!border-red-300 bg-red-50/40" : ""}`}
                  inputMode="decimal" disabled={readOnly} value={val(l)} onChange={(e) => setEdits((x) => ({ ...x, [l]: e.target.value }))} />
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- Review / submit */

function ReviewStage({ state, runNumber, onSubmitted }) {
  const [preview, setPreview] = useState(null);
  const [sheet, setSheet] = useState(0);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const pending = Object.values(state.stages).filter((s) => s.status !== "completed");

  const load = useCallback(async () => {
    setBusy("preview"); setError(null);
    try { setPreview(await api.consolidated.preview(runNumber)); }
    catch (e) { setError(e.message); }
    finally { setBusy(null); }
  }, [runNumber]);
  useEffect(() => { if (state.all_complete) load(); }, [state.all_complete, state.updated_at, load]);

  const gCols = ["S.No", "Anderson_ID", "Sample_Name", "Test", "Gen_ID", "Gender_TRF", "Gender_IGV", "Status", "Review"];
  const gIdx = gCols.map((c) => (state.checklist_columns || []).indexOf(c));
  const genderSheet = {
    name: "Gender", isGender: true,
    rows: [gCols, ...(state.checklist || []).map((r) => gIdx.map((i) => (i >= 0 ? r.values[i] : "")))],
  };
  const sheets = preview ? [...preview.sheets, genderSheet] : [];

  async function download() {
    setBusy("download"); setError(null);
    try { await downloadGeneratedConsolidated(runNumber); } catch (e) { setError(e.message); } finally { setBusy(null); }
  }
  async function submit() {
    // The Submit button is the confirmation; no extra pop-up.
    setBusy("submit"); setError(null);
    try { onSubmitted(await api.consolidated.submit(runNumber)); }
    catch (e) { setError(e.message); setBusy(null); }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold">Review &amp; submit</h3>
        {state.all_complete && (
        <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button className="btn-ghost" onClick={download} disabled={!!busy}>
              {busy === "download" ? <Spinner /> : <Icon name="download" size={15} />} Download XLSX
            </button>
            {state.editable && (
              <button className="btn-primary" onClick={submit} disabled={!!busy || !state.can_submit_now}
               >
                {busy === "submit" ? <Spinner /> : <Icon name="upload" size={15} />} Submit consolidated Excel
              </button>
            )}
          </div>
        )}
      </div>
      {error && <Alert kind="error" onDismiss={() => setError(null)}>{error}</Alert>}
      {!state.all_complete ? (
        <Alert kind="warn">
          Complete these stages first: {pending.map((s) => s.title).join(", ")}.
        </Alert>
      ) : (
        <>
          {busy === "preview" && <Spinner />}
          {preview && (
            <div className="space-y-2">
              <div className="flex gap-1 overflow-x-auto">
                {sheets.map((s, i) => (
                  <button key={s.name} onClick={() => setSheet(i)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-semibold whitespace-nowrap ${i === sheet ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                    {s.name}
                  </button>
                ))}
              </div>
              <div className="border border-slate-200 rounded-lg overflow-auto max-h-[52vh]">
                <table className="text-xs">
                  <tbody>
                    {(sheets[sheet] || sheets[0]).rows.map((row, r) => (
                      <tr key={r} className={r < (sheets[sheet]?.isGender ? 1 : 4) ? "bg-slate-50 font-semibold" : ""}>
                        <td className="px-2 py-1 text-slate-400 border-r sticky left-0 bg-white">{r + 1}</td>
                        {row.map((v, c) => <td key={c} className="px-2 py-1 whitespace-nowrap border-b border-slate-100 max-w-[18rem] overflow-hidden text-ellipsis">{v ?? ""}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-slate-500">Preview of the generated workbook — the same file that is downloaded and submitted.</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

