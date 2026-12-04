import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../ui";
import WetLabInput from "./WetLabInput";
import Md5Verification from "./Md5Verification";

/** Registry: add a pre-processing workflow by appending one entry here. */
export const PREPROCESSING_WORKFLOWS = [
  { id: "wetlab-input", label: "Wet Lab Input", icon: "flask", Component: WetLabInput },
  { id: "md5-verification", label: "Index Verification – MD5sum", icon: "shield", Component: Md5Verification },
];


/** Searchable run picker: type to filter, click to choose. Scales to hundreds of runs. */
function RunPicker({ runs, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef(null);
  useEffect(() => {
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return runs.filter((r) => !t || String(r.run_number).toLowerCase().includes(t));
  }, [runs, q]);
  const pick = (v) => {
    onChange(v);
    setQ("");
    setOpen(false);
  };
  return (
    <div className="relative min-w-[16rem]" ref={box}>
      <span className="block text-xs font-semibold text-slate-500 mb-1">Run</span>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
          <Icon name="search" size={16} />
        </span>
        <input
          className="field w-full pl-9 font-mono"
          placeholder={value || `Search ${runs.length} runs…`}
          value={q}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches[0]) pick(matches[0].run_number);
            if (e.key === "Escape") setOpen(false);
          }}
        />
      </div>
      {open && (
        <ul className="absolute z-20 mt-1 w-full max-h-72 overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg py-1">
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matching runs</li>}
          {matches.map((r) => (
            <li key={r.run_number}>
              <button
                type="button"
                onClick={() => pick(r.run_number)}
                className={`w-full text-left px-3 py-2 text-sm font-mono hover:bg-brand-50 ${String(r.run_number) === String(value) ? "bg-brand-50 text-brand-700 font-semibold" : "text-slate-800"}`}
              >
                {r.run_number}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Pre-processing is done per run: pick a run, then work through its workflows. Each
 * workflow's files are kept per run (in memory) so switching run or workflow loses nothing. */
export default function Preprocessing({ runs = [] }) {
  const [runNumber, setRunNumber] = useState("");
  const [activeId, setActiveId] = useState(PREPROCESSING_WORKFLOWS[0].id);
  const [store, setStore] = useState({}); // { [run]: { [workflowId]: files[] } }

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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pre-processing</h1>
          <p className="text-sm text-slate-500">Preparation workflows that run per run, before the primary workflow.</p>
        </div>
        <RunPicker runs={runs} value={runNumber} onChange={setRunNumber} />
      </div>

      {!runNumber ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white py-16 grid place-items-center text-center text-slate-500">
          <span className="w-12 h-12 rounded-full bg-brand-50 text-brand-600 grid place-items-center mb-3">
            <Icon name="dna" size={22} />
          </span>
          <p className="font-semibold text-slate-800">Select a run to start pre-processing</p>
          <p className="text-sm mt-1">{runs.length ? "Each run has its own Wet Lab input and MD5 verification." : "No runs yet — a run is created when Wet Lab starts one."}</p>
        </div>
      ) : (
        <>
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
          <Component
            key={`${runNumber}:${active.id}`}
            runNumber={runNumber}
            files={filesFor(runNumber, active.id)}
            setFiles={setFilesFor(runNumber, active.id)}
          />
        </>
      )}
    </div>
  );
}
