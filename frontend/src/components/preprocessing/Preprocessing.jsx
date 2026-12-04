import { useEffect, useMemo, useRef, useState } from "react";
import { STAGE_BY_ID } from "../../workflow";
import { Icon, timeAgo } from "../ui";
import { api } from "../../api";
import { loadSaved } from "./persist";
import WetLabInput from "./WetLabInput";
import Md5Verification from "./Md5Verification";

/** Registry: add a pre-processing workflow by appending one entry here. */
export const PREPROCESSING_WORKFLOWS = [
  { id: "wetlab-input", label: "Wet Lab Input", icon: "flask", Component: WetLabInput },
  { id: "md5-verification", label: "Index Verification – MD5sum", icon: "shield", Component: Md5Verification },
];


const PAGE_SIZE = 25;

/** Completion of the two workflows, from what is saved on the server. */
function CompletionStatus({ counts }) {
  const done = PREPROCESSING_WORKFLOWS.map((w) => ({ w, ok: (counts?.[w.id] || 0) > 0 }));
  const chip = (ok, text) => (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`} />
      {text}
    </span>
  );
  if (done.every((d) => d.ok)) return chip(true, "All Completed");
  if (done.every((d) => !d.ok)) return chip(false, "Pending");
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {done.map((d) => (
        <span key={d.w.id}>{chip(d.ok, `${d.w.label.split(" – ")[0]} – ${d.ok ? "Completed" : "Pending"}`)}</span>
      ))}
    </span>
  );
}

/** Run list in the same card/row style as the Dashboard: search, then click a run to open it. */
function RunList({ runs, status, onOpen }) {
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  useEffect(() => setLimit(PAGE_SIZE), [q]);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return runs.filter((r) => !t || String(r.run_number).toLowerCase().includes(t));
  }, [runs, q]);

  return (
    <section className="card overflow-hidden flex flex-col">
      <header className="p-4 sm:p-5 flex flex-wrap items-center gap-3 border-b border-slate-200">
        <div className="flex-1 min-w-[10rem]">
          <h2 className="text-base font-bold">Select a run</h2>
          <p className="text-xs text-slate-500">Each run has its own Wet Lab input and MD5 verification.</p>
        </div>
        <div className="relative w-full sm:w-60">
          <Icon name="search" size={15} className="absolute left-3 top-3 text-slate-400" />
          <input className="field pl-9" placeholder="Search run number…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </header>
      {runs.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">No runs yet — a run is created when Wet Lab starts one.</p>
      ) : matches.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">No runs match that.</p>
      ) : (
        <>
          <ul className="divide-y divide-slate-200 max-h-[70vh] overflow-auto">
            {matches.slice(0, limit).map((r) => {
              return (
                <li key={r.id ?? r.run_number}>
                  <button onClick={() => onOpen(r.run_number)} className="w-full text-left px-4 sm:px-5 py-3.5 min-h-[48px] hover:bg-brand-50/50 focus:bg-brand-50/50 focus:outline-none transition-colors flex items-center gap-3">
                    <span className="font-mono font-bold text-sm w-24 shrink-0 truncate">{r.run_number}</span>
                    <span className="text-sm text-slate-600 truncate flex-1">{STAGE_BY_ID[r.current_stage]?.label || ""}</span>
                    <CompletionStatus counts={status[r.run_number]} />
                    <span className="text-xs text-slate-400 hidden sm:block w-20 text-right">{timeAgo(r.updated_at)}</span>
                    <Icon name="chevronRight" size={15} className="text-slate-300 shrink-0" />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="px-4 sm:px-5 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>Showing {Math.min(limit, matches.length)} of {matches.length}</span>
            {matches.length > limit && (
              <button className="font-semibold text-brand-700 hover:text-brand-900" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                Show {Math.min(PAGE_SIZE, matches.length - limit)} more
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Pre-processing is done per run: pick a run, then work through its workflows. Each
 * workflow's files are kept per run (in memory) so switching run or workflow loses nothing. */
export default function Preprocessing({ runs = [] }) {
  const [runNumber, setRunNumber] = useState("");
  const [activeId, setActiveId] = useState(PREPROCESSING_WORKFLOWS[0].id);
  const [store, setStore] = useState({}); // { [run]: { [workflowId]: files[] } }

  // Opening a run first loads what is saved for it; the workflow cards render only once that is
  // done, so an empty upload area never flashes before the saved files appear. Loaded once per run.
  const [ready, setReady] = useState({}); // { [run]: true }
  const loadedRuns = useRef(new Set());
  useEffect(() => {
    if (!runNumber) return;
    if (loadedRuns.current.has(runNumber)) return setReady((r) => (r[runNumber] ? r : { ...r, [runNumber]: true }));
    loadedRuns.current.add(runNumber);
    const run = runNumber;
    Promise.all(PREPROCESSING_WORKFLOWS.map((w) => loadSaved(run, w.id).catch(() => [])))
      .then((all) =>
        setStore((cur) => {
          const next = { ...cur, [run]: { ...cur[run] } };
          PREPROCESSING_WORKFLOWS.forEach((w, i) => {
            const have = next[run][w.id] || [];
            next[run][w.id] = [...all[i].filter((s) => !have.some((h) => h.name === s.name)), ...have];
          });
          return next;
        }),
      )
      .finally(() => setReady((r) => ({ ...r, [run]: true })));
  }, [runNumber]);

  // Completion comes from the backend; refetched on mount and whenever a save/remove changes
  // the number of saved files, so it can never drift from what is actually stored.
  const [status, setStatus] = useState({});
  const savedSig = JSON.stringify(
    Object.entries(store).map(([run, wfs]) => [run, Object.entries(wfs).map(([wf, fs]) => [wf, fs.filter((f) => f.persisted).length])]),
  );
  useEffect(() => {
    api.ppStatus().then(setStatus).catch(() => {});
  }, [savedSig, runNumber]);

  const active = PREPROCESSING_WORKFLOWS.find((w) => w.id === activeId) || PREPROCESSING_WORKFLOWS[0];
  const { Component } = active;
  const filesFor = (run, wf) => store[run]?.[wf] || [];
  const setFilesFor = (run, wf) => (updater) =>
    setStore((cur) => {
      const prev = cur[run]?.[wf] || [];
      return { ...cur, [run]: { ...cur[run], [wf]: typeof updater === "function" ? updater(prev) : updater } };
    });

  return (
    <div className="space-y-5">
      {!runNumber ? (
        <>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Pre-processing</h1>
            <p className="text-sm text-slate-500">Preparation workflows that run per run, before the primary workflow.</p>
          </div>
          <RunList runs={runs} status={status} onOpen={setRunNumber} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-ghost py-1.5 px-3 text-xs" onClick={() => setRunNumber("")}>
              <Icon name="arrowLeft" size={14} /> All runs
            </button>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                Pre-processing · <span className="font-mono">{runNumber}</span>
              </h1>
              <p className="text-sm text-slate-500">Wet Lab input and MD5 verification for this run.</p>
            </div>
            <CompletionStatus counts={status[runNumber]} />
          </div>
          <div role="tablist" aria-label="Pre-processing workflows" className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
            {PREPROCESSING_WORKFLOWS.map((w) => (
              <button
                key={w.id}
                role="tab"
                aria-selected={w.id === active.id}
                onClick={() => setActiveId(w.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                  w.id === active.id ? "bg-white text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon name={w.icon} size={16} />
                {w.label}
              </button>
            ))}
          </div>
          {ready[runNumber] ? (
            <Component
              key={`${runNumber}:${active.id}`}
              runNumber={runNumber}
              files={filesFor(runNumber, active.id)}
              setFiles={setFilesFor(runNumber, active.id)}
            />
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6 space-y-3 animate-pulse" aria-busy="true" aria-label="Loading saved files">
              <div className="h-5 w-48 rounded bg-slate-200" />
              <div className="h-3 w-72 rounded bg-slate-100" />
              <div className="h-48 rounded-xl bg-slate-100" />
            </div>
          )}
        </>
      )}
    </div>
  );
}
