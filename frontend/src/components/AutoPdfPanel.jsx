import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Alert, Icon, Spinner } from "./ui";

/** Step 8-9: builds the Consolidated PDF from the FastQC folders on the share
 * (Before-Fastp / After-Fastp) and the approved Excel, and submits it in one click.
 * Samples without FastQC output are left out; quality pages go to randomly picked samples. */
export default function AutoPdfPanel({ run, onDone }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // "preview" | "submit"
  const [note, setNote] = useState("");
  const [showLeftOut, setShowLeftOut] = useState(false);

  const analyse = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setInfo(await api.autoPdfAnalyse(run.run_number));
    } catch (e) {
      setInfo(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [run.run_number]);

  useEffect(() => { analyse(); }, [analyse]);

  async function preview() {
    const win = window.open("", "_blank");
    setBusy("preview");
    setError(null);
    try {
      const blob = await api.autoPdfPreview(run.run_number, info.seed);
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (e) {
      win?.close();
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    setBusy("submit");
    setError(null);
    try {
      onDone(await api.autoPdfSubmit(run.run_number, info.seed, note));
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50/80 via-white to-white p-4 shadow-sm space-y-4">
      <header className="flex items-start gap-3">
        <span className="w-10 h-10 shrink-0 rounded-xl bg-brand-600 text-white grid place-items-center shadow-sm">
          <Icon name="file" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-slate-800">Generate PDF automatically</h3>
          <p className="text-xs text-slate-500 break-all">
            FastQC from <span className="font-mono">{info?.share || "the share"}</span> · Before-Fastp / After-Fastp, tables from the approved Excel
          </p>
        </div>
        <button type="button" className="btn-ghost py-1 px-2 text-xs shrink-0" onClick={analyse} disabled={loading || busy}>
          <Icon name="refresh" size={13} /> Re-scan
        </button>
      </header>

      {error && <Alert kind="error">{error}</Alert>}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-slate-500 py-3">
          <Spinner /> Reading the FastQC folders and checking them against the Excel…
        </div>
      )}

      {!loading && info && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="In the PDF" value={info.included.length} tone="brand" />
            <Stat label="Left out" value={info.left_out.length} tone={info.left_out.length ? "amber" : "slate"} />
            <Stat label="Warnings" value={info.warnings.length} tone={info.warnings.length ? "rose" : "slate"} />
          </div>

          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-700">Title:</span> {info.title}
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              Before / After quality pages (random)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {info.quality_samples.map((s) => (
                <span key={s} className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-mono text-slate-700">{s}</span>
              ))}
              <button type="button" className="text-xs text-brand-700 hover:underline px-1" onClick={analyse} disabled={busy}>
                pick others
              </button>
            </div>
          </div>

          {info.warnings.length > 0 && (
            <ul className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 space-y-1 text-xs text-rose-900 max-h-40 overflow-auto">
              {info.warnings.map((w, i) => <li key={i}>• {w}</li>)}
            </ul>
          )}

          {info.left_out.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 text-xs text-amber-900">
              <button type="button" className="w-full flex items-center justify-between px-2.5 py-2 font-semibold"
                      onClick={() => setShowLeftOut((v) => !v)}>
                <span>{info.left_out.length} sample(s) without FastQC files — not in the PDF</span>
                <span>{showLeftOut ? "Hide" : "Show"}</span>
              </button>
              {showLeftOut && (
                <ul className="px-2.5 pb-2 space-y-0.5 max-h-48 overflow-auto">
                  {info.left_out.map((s) => (
                    <li key={s.sample_id}><span className="font-mono">{s.sample_id}</span> · {s.gen_id || "—"} · {s.reason}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <input className="field py-1.5 text-sm" placeholder="Note for the reviewer (optional)"
                 value={note} onChange={(e) => setNote(e.target.value)} />

          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" onClick={preview} disabled={busy !== null}>
              {busy === "preview" ? <Spinner /> : <Icon name="search" size={15} />} Preview PDF
            </button>
            <button type="button" className="btn-primary flex-1 justify-center" onClick={submit} disabled={busy !== null}>
              {busy === "submit" ? <Spinner /> : <Icon name="upload" size={15} />}
              {busy === "submit" ? "Generating & submitting…" : "Generate & submit PDF"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function Stat({ label, value, tone }) {
  const tones = {
    brand: "bg-brand-600 text-white border-brand-600",
    amber: "bg-amber-50 text-amber-800 border-amber-200",
    rose: "bg-rose-50 text-rose-800 border-rose-200",
    slate: "bg-white text-slate-700 border-slate-200",
  };
  return (
    <div className={`rounded-xl border px-3 py-2 ${tones[tone]}`}>
      <div className="text-xl font-bold leading-tight tabular-nums">{value}</div>
      <div className="text-[11px] font-medium opacity-80">{label}</div>
    </div>
  );
}
