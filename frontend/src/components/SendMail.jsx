import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Alert, Icon, Spinner } from "./ui";

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const splitAddrs = (s) => s.split(/[,;\s]+/).map((a) => a.trim()).filter(Boolean);

const TEMPLATES = [
  { key: "update", label: "QC update", subject: (r) => `QC update: ${r || "<run>"}`, body: (r) => `Dear Team,\n\nPlease find the QC update for run ${r || "<run>"}.\n\n` },
  { key: "reseq", label: "Re-sequencing", subject: (r) => `Re-sequencing request: ${r || "<run>"}`, body: (r) => `Dear Team,\n\nSome samples in run ${r || "<run>"} did not meet QC and need re-sequencing:\n\n- \n` },
  { key: "delay", label: "Delay notice", subject: (r) => `Delay: ${r || "<run>"}`, body: (r) => `Dear Team,\n\nRun ${r || "<run>"} is delayed because:\n\n` },
];

/** Recipient input that turns addresses into removable chips. */
function Chips({ label, values, setValues, placeholder, suggestion, optional }) {
  const [draft, setDraft] = useState("");
  const ref = useRef(null);

  function commit(raw = draft) {
    const items = splitAddrs(raw);
    if (!items.length) return;
    setValues((v) => [...v, ...items.filter((i) => !v.includes(i))]);
    setDraft("");
  }

  return (
    <div className="flex items-start gap-3 px-5 py-2.5 border-b border-slate-100 focus-within:bg-brand-50/30 transition">
      <span className="w-10 pt-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-400">{label}</span>
      <div className="flex-1 flex flex-wrap items-center gap-1.5 min-h-[2rem] cursor-text" onClick={() => ref.current?.focus()}>
        {values.map((v) => (
          <span
            key={v}
            className={`inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-xs font-semibold border ${
              EMAIL_RE.test(v) ? "bg-brand-50 text-brand-800 border-brand-200" : "bg-accent-50 text-accent-800 border-accent-300"
            }`}
          >
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => setValues((x) => x.filter((i) => i !== v))} className="w-4 h-4 rounded-full hover:bg-black/10 flex items-center justify-center">
              <Icon name="x" size={10} strokeWidth={2.5} />
            </button>
          </span>
        ))}
        <input
          ref={ref}
          value={draft}
          onChange={(e) => (/[,;\s]$/.test(e.target.value) ? commit(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(); }
            else if (e.key === "Backspace" && !draft && values.length) setValues((v) => v.slice(0, -1));
          }}
          onBlur={() => commit()}
          onPaste={(e) => { e.preventDefault(); commit(e.clipboardData.getData("text")); }}
          placeholder={values.length ? "" : placeholder}
          autoComplete="off"
          className="flex-1 min-w-[10rem] bg-transparent py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        {suggestion && !values.length && !draft && (
          <button type="button" onClick={() => setValues([suggestion])} className="text-[11px] font-bold text-brand-700 hover:text-brand-900 px-2 py-0.5 rounded-full border border-dashed border-brand-300">
            + {suggestion}
          </button>
        )}
        {optional && !values.length && !draft && <span className="text-[11px] text-slate-300">optional</span>}
      </div>
    </div>
  );
}

/** Bioinformatics Head: compose and send a mail from the Hub. */
export default function SendMail({ user, runs = [] }) {
  const [cfg, setCfg] = useState(null);
  const [to, setTo] = useState([]);
  const [cc, setCc] = useState([]);
  const [run, setRun] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    api.mailConfig().then(setCfg).catch(() => setCfg({ configured: false, default_to: "" }));
  }, []);

  const invalid = [...to, ...cc].filter((a) => !EMAIL_RE.test(a));
  const ready = to.length > 0 && !invalid.length && subject.trim() && body.trim() && !sending;

  function applyTemplate(t) {
    setSubject(t.subject(run));
    setBody(t.body(run));
  }

  async function send(e) {
    e?.preventDefault();
    if (!ready) return;
    setSending(true);
    setResult(null);
    try {
      const r = await api.sendMail({ to, cc, subject, body });
      setResult({ kind: "success", text: `Mail sent to ${r.sent_to.length} recipient${r.sent_to.length === 1 ? "" : "s"}.` });
      setTo([]); setCc([]); setRun(""); setSubject(""); setBody("");
    } catch (err) {
      setResult({ kind: "error", text: err.message });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-6 items-start">
      {/* Composer */}
      <form
        onSubmit={send}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") send(e); }}
        className="rounded-2xl bg-white border border-slate-200 shadow-xl shadow-brand-900/5 overflow-hidden"
      >
        <div className="flex items-center gap-3 px-5 py-3.5 bg-gradient-to-r from-brand-900 via-brand-700 to-brand-500 text-white">
          <span className="w-8 h-8 rounded-lg bg-white/15 ring-1 ring-white/25 flex items-center justify-center">
            <Icon name="mail" size={16} />
          </span>
          <h2 className="text-sm font-black tracking-tight">New message</h2>
          <span className="ml-auto text-[11px] text-brand-100/80">From {user.full_name}</span>
        </div>

        {cfg && !cfg.configured && (
          <div className="px-5 pt-4">
            <Alert kind="error">Mail isn't set up on this server yet (SMTP_HOST is missing), so sending will fail.</Alert>
          </div>
        )}

        <Chips label="To" values={to} setValues={setTo} placeholder="Add recipients…" suggestion={cfg?.default_to} />
        <Chips label="Cc" values={cc} setValues={setCc} placeholder="Add Cc…" optional />

        <div className="flex items-center gap-3 px-5 py-2.5 border-b border-slate-100 focus-within:bg-brand-50/30 transition">
          <span className="w-10 text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-400">Subj</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="Subject" className="flex-1 bg-transparent py-1 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none" />
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 py-3 bg-slate-50/70 border-b border-slate-100">
          <select
            value={run}
            onChange={(e) => setRun(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
          >
            <option value="">Run: none</option>
            {runs.map((r) => (
              <option key={r.id} value={r.run_number}>{r.run_number}</option>
            ))}
          </select>
          <span className="text-[11px] text-slate-400 mx-1">Start from</span>
          {TEMPLATES.map((t) => (
            <button key={t.key} type="button" onClick={() => applyTemplate(t)} className="px-2.5 py-1 rounded-full text-xs font-bold text-brand-700 bg-white border border-brand-200 hover:bg-brand-50 transition">
              {t.label}
            </button>
          ))}
        </div>

        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={20000}
          placeholder="Write your message…"
          className="block w-full min-h-[18rem] resize-y px-5 py-4 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />

        {result && (
          <div className="px-5 pb-3">
            <Alert kind={result.kind} onDismiss={() => setResult(null)}>{result.text}</Alert>
          </div>
        )}

        <div className="flex items-center gap-3 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
          <button
            type="submit"
            disabled={!ready}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-brand-800 via-brand-700 to-brand-500 shadow-lg shadow-brand-700/25 hover:-translate-y-px transition disabled:opacity-40 disabled:hover:translate-y-0 disabled:cursor-not-allowed"
          >
            {sending ? <Spinner /> : <Icon name="mail" size={16} />}
            {sending ? "Sending…" : "Send"}
          </button>
          <span className="text-[11px] text-slate-400 hidden sm:inline">Ctrl + Enter to send</span>
          <span className="ml-auto text-[11px] text-slate-400">
            {invalid.length ? <span className="text-accent-700 font-semibold">Invalid: {invalid.join(", ")}</span> : `${body.length.toLocaleString()} / 20,000`}
          </span>
        </div>
      </form>

      {/* Live preview */}
      <aside className="lg:sticky lg:top-4">
        <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-400">Preview</p>
        <div className="rounded-2xl bg-white border border-slate-200 shadow-lg shadow-brand-900/5 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className={`text-base font-extrabold leading-snug ${subject ? "text-slate-900" : "text-slate-300"}`}>{subject || "No subject"}</h3>
            <div className="mt-3 flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-gradient-to-br from-brand-700 to-brand-500 text-white text-xs font-black flex items-center justify-center">
                {(user.full_name || "?").trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 text-xs">
                <div className="font-bold text-slate-800 truncate">{user.full_name}</div>
                <div className="text-slate-400 truncate">to {to.length ? to.join(", ") : "—"}{cc.length ? ` · cc ${cc.join(", ")}` : ""}</div>
              </div>
            </div>
          </div>
          <div className="px-5 py-4 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap break-words min-h-[8rem]">
            {body || <span className="text-slate-300">Your message will appear here.</span>}
            <div className="mt-5 text-slate-500">
              Regards,<br />
              <span className="font-semibold text-slate-700">{user.full_name}</span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
