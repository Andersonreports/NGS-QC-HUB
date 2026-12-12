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
  // Set once this exact set of pages (same seed) has been opened in a preview.
  const [previewedSeed, setPreviewedSeed] = useState(null);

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
      setPreviewedSeed(info.seed);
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
          <p className="text-xs text-slate-500 flex items-center gap-1">
            Built from the FastQC results and the approved Excel.
            <span
              className="inline-flex text-slate-400 hover:text-brand-700 cursor-help"
              title={`FastQC from ${info?.share || "the share"} (Before-Fastp / After-Fastp); tables from the approved Excel`}
            >
              <Icon name="info" size={13} />
            </span>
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
          {/* What goes in: three compact chips; "left out" opens its list. */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 text-white px-3 py-1 text-xs font-semibold shadow-sm">
              <Icon name="file" size={13} /> {info.included.length} in the PDF
            </span>
            {info.left_out.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowLeftOut((v) => !v)}
                aria-expanded={showLeftOut}
                title="Samples without FastQC files aren't in the PDF"
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 px-3 py-1 text-xs font-semibold hover:bg-amber-100 transition"
              >
                {info.left_out.length} left out (no FastQC files)
                <Icon name="chevronDown" size={13} className={`transition-transform ${showLeftOut ? "rotate-180" : ""}`} />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-1 text-xs font-semibold">
                <Icon name="check" size={13} /> Every sample included
              </span>
            )}
            {info.warnings.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800 px-3 py-1 text-xs font-semibold">
                <Icon name="alertTriangle" size={13} /> {info.warnings.length} {info.warnings.length === 1 ? "warning" : "warnings"}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-slate-200 text-slate-600 px-3 py-1 text-xs font-semibold">
                <Icon name="check" size={13} className="text-emerald-600" /> No warnings
              </span>
            )}
          </div>

          {showLeftOut && info.left_out.length > 0 && (
            <ul className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 space-y-0.5 text-xs text-amber-900 fade-up">
              {info.left_out.map((s) => (
                <li key={s.sample_id}><span className="font-mono font-semibold">{s.sample_id}</span> · {s.gen_id || "—"} · {s.reason}</li>
              ))}
            </ul>
          )}

          {info.warnings.length > 0 && (
            <ul className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 space-y-1 text-xs text-rose-900">
              {info.warnings.map((w, i) => <li key={i}>• {w}</li>)}
            </ul>
          )}

          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-700">Title:</span> {info.title}
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700 mb-0.5">Before / after quality pages</div>
            <p className="text-xs text-slate-500 mb-1.5">
              A few samples are picked at random to show their quality charts. Shuffle if you'd like different ones.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {info.quality_samples.map((s) => (
                <span key={s} className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-mono text-slate-700">{s}</span>
              ))}
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 border border-transparent hover:border-brand-200 transition"
                onClick={analyse}
                disabled={busy}
              >
                <Icon name="refresh" size={12} /> Shuffle samples
              </button>
            </div>
          </div>

          <input className="field py-1.5 text-sm" placeholder="Note for the reviewer (optional)"
                 value={note} onChange={(e) => setNote(e.target.value)} />

          {/* Step 1: preview. Step 2: submit. Submit isn't locked, just nudged. */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
            <button
              type="button"
              className={`btn-ghost mt-3 ${previewedSeed === info.seed ? "!text-emerald-700 !border-emerald-200 !bg-emerald-50" : ""}`}
              onClick={preview}
              disabled={busy !== null}
            >
              {busy === "preview" ? <Spinner /> : <Icon name={previewedSeed === info.seed ? "check" : "search"} size={15} />}
              {previewedSeed === info.seed ? "Previewed" : "1. Preview PDF"}
            </button>
            <span className="mt-3 text-xs text-slate-400 hidden sm:inline">
              {previewedSeed === info.seed ? "Looks right? Send it on." : "Check the pages first, then submit."}
            </span>
            <button type="button" className="btn-primary mt-3 ml-auto px-5" onClick={submit} disabled={busy !== null}>
              {busy === "submit" ? <Spinner /> : <Icon name="upload" size={15} />}
              {busy === "submit" ? "Generating & submitting…" : "2. Submit for approval"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
