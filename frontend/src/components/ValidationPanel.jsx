import { useEffect, useState } from "react";
import { api } from "../api";
import { Icon, Spinner } from "./ui";

// Overall + per-stage QC result of the submitted consolidated Excel. It is calculated on the server from
// the submitted file with the existing stage rules, so every approver sees the identical result.
const OVERALL = {
  PASS: { label: "PASS", icon: "circleCheck", box: "border-emerald-300 bg-emerald-50", chip: "bg-emerald-600 text-white", text: "text-emerald-800" },
  FAIL: { label: "FAIL", icon: "circleX", box: "border-red-300 bg-red-50", chip: "bg-red-600 text-white", text: "text-red-800" },
  PENDING: { label: "PENDING", icon: "hourglass", box: "border-amber-300 bg-amber-50", chip: "bg-amber-500 text-white", text: "text-amber-800" },
};
const STAGE = {
  pass: ["Pass", "bg-emerald-100 text-emerald-800"],
  fail: ["Fail", "bg-red-100 text-red-800"],
  mismatch: ["Mismatch", "bg-red-100 text-red-800"],
  pending: ["Pending", "bg-amber-100 text-amber-800"],
  not_applicable: ["N/A", "bg-slate-100 text-slate-500"],
};

export default function ValidationPanel({ runNumber, version }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null); // null = auto (open when not PASS)

  useEffect(() => {
    let alive = true;
    setData(null);
    api.runValidation(runNumber).then((d) => alive && setData(d)).catch(() => alive && setData({ available: false }));
    return () => { alive = false; };
  }, [runNumber, version]);

  if (!data) return <div className="card p-3 flex items-center gap-2 text-sm text-slate-500 shrink-0"><Spinner /> Calculating validation status…</div>;
  if (!data.available) return null;

  const o = OVERALL[data.overall] || OVERALL.PENDING;
  // Auto-open only on tall screens; on a short laptop the header already names the failing stages.
  const expanded = open ?? (data.overall !== "PASS" && window.innerHeight >= 900);
  const problem = data.stages.filter((s) => ["fail", "mismatch", "pending"].includes(s.status));

  return (
    <section className={`rounded-2xl border-2 ${o.box} shrink-0 overflow-hidden`}>
      <button onClick={() => setOpen(!expanded)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-3 sm:px-4 py-2 text-left">
        <Icon name={o.icon} size={20} className={o.text} />
        <span className="text-sm font-bold text-slate-700">Overall validation status</span>
        <span className={`rounded-lg px-2.5 py-0.5 text-sm font-extrabold tracking-wide ${o.chip}`}>{o.label}</span>
        {data.failing_stages.length > 0 && (
          <span className={`text-sm font-semibold ${o.text}`}>Failed: {data.failing_stages.join(", ")}</span>
        )}
        {data.overall === "PENDING" && (
          <span className={`text-sm font-semibold ${o.text}`}>
            Incomplete: {problem.filter((s) => s.status === "pending").map((s) => s.title).join(", ")}
          </span>
        )}
        <span className="ml-auto text-xs text-slate-500 inline-flex items-center gap-1">
          {expanded ? "Hide" : "Show"} details <Icon name="chevronDown" size={13} className={expanded ? "rotate-180" : ""} />
        </span>
      </button>

      {expanded && (
        <div className="bg-white/80 border-t border-black/5 px-4 py-3 overflow-auto max-h-[30vh] min-h-[6rem]">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-1 pr-3 w-40 sm:w-52">Stage</th>
                <th className="py-1 pr-3 w-28">Status</th>
                <th className="py-1">Reason / affected samples</th>
              </tr>
            </thead>
            <tbody>
              {data.stages.map((s) => {
                const [text, cls] = STAGE[s.status] || STAGE.pending;
                const bad = s.status === "fail" || s.status === "mismatch";
                return (
                  <tr key={s.id} className={`align-top border-t border-slate-100 ${bad ? "bg-red-50/70" : ""}`}>
                    <td className={`py-2 pr-3 font-bold ${bad ? "text-red-800" : "text-slate-800"}`}>{s.title}</td>
                    <td className="py-2 pr-3"><span className={`chip font-bold ${cls}`}>{text}</span></td>
                    <td className="py-2 text-slate-600">
                      {s.summary && <div className="text-xs text-slate-500 mb-0.5">{s.summary}</div>}
                      {s.reasons.length > 0 && (
                        <ul className="space-y-0.5">
                          {s.reasons.map((r, i) => (
                            <li key={i}>
                              <span className="font-mono font-semibold text-slate-800">{r.sample}</span>
                              <span className="text-slate-400"> — </span>{r.reason}
                            </li>
                          ))}
                          {s.reason_count > s.reasons.length && <li className="text-xs text-slate-500">…and {s.reason_count - s.reasons.length} more</li>}
                        </ul>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
