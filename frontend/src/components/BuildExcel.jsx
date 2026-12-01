import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { STAGE_BY_ID } from "../workflow";
import { Alert, Icon, Spinner } from "./ui";
import { ConsolidatedBuilder, StandardALPanel } from "./ConsolidatedBuilder";

const STAGE_LABELS = [["sample_info", "Sample Info"], ["fastp", "Fastp"], ["checklist", "Checklist"], ["hs_metrics", "HS Metrics"]];

/** One run as a full-width row: identity | four-stage progress | action. */
function RunRow({ item, onOpen, onChanged }) {
  const al = item.standard_al;
  const started = item.done_count > 0 || (item.stages && Object.values(item.stages).some((v) => v !== "pending"));
  const allDone = item.done_count === 4;

  return (
    <article className="px-5 sm:px-8 py-5 border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60 transition-colors">
      <div className="grid gap-5 items-center lg:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)_auto]">
        <div className="flex items-center gap-4 min-w-0">
          <span className={`w-12 h-12 shrink-0 rounded-full grid place-items-center ${al ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-500"}`}>
            <Icon name="layers" size={20} />
          </span>
          <div className="min-w-0">
            <h3 className="text-lg font-bold font-mono text-slate-900 truncate">{item.run_number}</h3>
            <p className="text-sm text-slate-500">{al ? `${al.sample_count} samples` : "Waiting for the RAW Excel"}</p>
          </div>
        </div>

        {al ? (
          <ol className="flex items-center min-w-0">
            {STAGE_LABELS.map(([key, label], i) => {
              const done = item.stages?.[key] === "completed";
              return (
                <li key={key} className={`flex items-center ${i < STAGE_LABELS.length - 1 ? "flex-1" : ""} min-w-0`}>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className={`w-7 h-7 rounded-full text-xs font-bold grid place-items-center ${done ? "bg-emerald-600 text-white" : "bg-white border-2 border-slate-300 text-slate-400"}`}>
                      {done ? "✓" : i + 1}
                    </span>
                    <span className={`text-sm whitespace-nowrap ${done ? "font-semibold text-emerald-700" : "text-slate-600"}`}>{label}</span>
                  </span>
                  {i < STAGE_LABELS.length - 1 && <span className={`flex-1 h-0.5 mx-3 min-w-[1rem] ${done ? "bg-emerald-300" : "bg-slate-200"}`} />}
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="min-w-0"><StandardALPanel runNumber={item.run_number} role="primary_team" onChanged={onChanged} /></div>
        )}

        {al && (
          <div className="flex items-center gap-3 lg:justify-end">
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">{item.done_count} of 4 done</span>
            <button className="btn-primary whitespace-nowrap" onClick={() => onOpen(item.run_number)}>
              <Icon name={allDone ? "upload" : "layers"} size={15} />
              {allDone ? "Review & submit" : started ? "Continue building" : "Start building"}
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

/** Primary Team's "Build Excel" tab: the runs still waiting for a consolidated Excel, each
 * with one button. Arriving from a run's "Build consolidated Excel" button opens that run's
 * builder straight away. */
export default function BuildExcel({ refreshKey, autoOpenRun, onAutoOpened, onSubmitted }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [openRun, setOpenRun] = useState(autoOpenRun || null);
  const consumed = useRef(false);

  useEffect(() => {
    if (autoOpenRun && !consumed.current) {
      consumed.current = true;
      onAutoOpened?.();
    }
  }, [autoOpenRun, onAutoOpened]);

  const load = useCallback(() => {
    api.consolidatedRuns().then((r) => { setItems(r); setError(null); }).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load, refreshKey]);

  // Picking a run swaps the list for the builder on this same page.
  if (openRun) {
    return (
      <div className="w-full">
        <ConsolidatedBuilder
          runNumber={openRun}
          onClose={() => { setOpenRun(null); load(); }}
          onSubmitted={(updated) => { setOpenRun(null); load(); onSubmitted?.(updated); }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 w-full">
      <header className="card border border-slate-200 px-5 sm:px-8 py-5">
        <h2 className="text-xl font-bold text-slate-900">Build consolidated Excel</h2>
        <p className="text-sm text-slate-500 mt-1">Pick a run to build its consolidated Excel in four stages. Progress is saved automatically.</p>
      </header>

      {error && <Alert kind="error">{error}</Alert>}
      {!items && !error && <div className="py-10 flex justify-center"><Spinner /></div>}
      {items && items.length === 0 && (
        <div className="card p-10 text-center text-sm text-slate-500">No runs are waiting for a consolidated Excel right now.</div>
      )}
      {items?.some((i) => !i.submitted) && (
        <section className="card border border-slate-200 overflow-hidden">
          <h3 className="px-5 sm:px-8 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-200">
            Ready to build · {items.filter((i) => !i.submitted).length}
          </h3>
          {items.filter((i) => !i.submitted).map((item) => (
            <RunRow key={item.run_number} item={item} onOpen={setOpenRun} onChanged={load} />
          ))}
        </section>
      )}

      {items?.some((i) => i.submitted) && (
        <section className="card border border-slate-200 overflow-hidden">
          <h3 className="px-5 sm:px-8 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-200">
            Already submitted · open to edit and re-submit
          </h3>
          {items.filter((i) => i.submitted).map((item) => (
            <article key={item.run_number} className="px-5 sm:px-8 py-4 border-b border-slate-100 last:border-b-0 flex flex-wrap items-center gap-3 hover:bg-slate-50/60">
              <span className="font-mono font-bold text-base text-slate-900">{item.run_number}</span>
              <span className="chip bg-slate-100 text-slate-600">{STAGE_BY_ID[item.current_stage]?.title || item.current_stage}</span>
              <button className="btn-ghost py-1.5 px-3.5 text-sm ml-auto" onClick={() => setOpenRun(item.run_number)}>
                <Icon name="notepadPen" size={14} /> Open
              </button>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
