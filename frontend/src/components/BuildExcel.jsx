import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { STAGE_BY_ID } from "../workflow";
import { Alert, Icon, Spinner } from "./ui";
import { ConsolidatedBuilder, StandardALPanel } from "./ConsolidatedBuilder";

function RunRow({ item, onOpen, onChanged }) {
  const al = item.standard_al;
  const started = item.done_count > 0 || (item.stages && Object.values(item.stages).some((v) => v !== "pending"));
  const allDone = item.done_count === 4;

  return (
    <article className="card p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold font-mono text-slate-900">{item.run_number}</h3>
          <p className="text-sm text-slate-500">
            {al ? `${al.sample_count} samples · ${item.done_count} of 4 stages done` : "Waiting for the Standard AL Excel"}
          </p>
        </div>
        {al && (
          <button className="btn-primary" onClick={() => onOpen(item.run_number)}>
            <Icon name={allDone ? "upload" : "layers"} size={15} />
            {allDone ? "Review & submit" : started ? "Continue" : "Start building"}
          </button>
        )}
      </div>
      {al && (
        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
          <div className="h-full bg-brand-600 transition-all" style={{ width: `${(item.done_count / 4) * 100}%` }} />
        </div>
      )}
      {!al && <StandardALPanel runNumber={item.run_number} role="primary_team" onChanged={onChanged} />}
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
    <div className="space-y-4 max-w-3xl mx-auto">
      <header>
        <h2 className="text-lg font-bold">Build consolidated Excel</h2>
        <p className="text-sm text-slate-500 mt-0.5">Pick a run to build its consolidated Excel in the website, stage by stage.</p>
      </header>

      {error && <Alert kind="error">{error}</Alert>}
      {!items && !error && <div className="py-10 flex justify-center"><Spinner /></div>}
      {items && items.length === 0 && (
        <div className="card p-10 text-center text-sm text-slate-500">No runs are waiting for a consolidated Excel right now.</div>
      )}
      {items?.filter((i) => !i.submitted).map((item) => (
        <RunRow key={item.run_number} item={item} onOpen={setOpenRun} onChanged={load} />
      ))}

      {items?.some((i) => i.submitted) && (
        <section className="space-y-2 pt-2">
          <h3 className="text-sm font-bold text-slate-700">Already submitted — open to edit and re-submit</h3>
          {items.filter((i) => i.submitted).map((item) => (
            <article key={item.run_number} className="card p-3.5 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <span className="font-mono font-bold text-sm text-slate-900">{item.run_number}</span>
                <span className="text-xs text-slate-500 ml-2">{STAGE_BY_ID[item.current_stage]?.title || item.current_stage}</span>
              </div>
              <button className="btn-ghost py-1.5 px-3 text-xs" onClick={() => setOpenRun(item.run_number)}>
                <Icon name="notepadPen" size={13} /> Open
              </button>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
