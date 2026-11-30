import { useContext, useEffect, useState } from "react";
import { api, downloadStandardAl } from "../api";
import { STAGE_BY_ID, isAwaiting, wasSentBack, wetlabCanReview } from "../workflow";
import RunActionForm from "./RunActionForm";
import { BuildNavContext } from "../buildNav";
import { Alert, Icon, Spinner, daysSince, formatDateTime, timeAgo } from "./ui";

const REMINDER_AFTER_DAYS = 5;

/** Past the 5-day mark with the consolidated Excel still not uploaded. */
function needsConsolidatedReminder(run) {
  return run.current_stage === "excel_uploaded" && daysSince(run.created_at) >= REMINDER_AFTER_DAYS;
}

/**
 * Runs sitting on the signed-in user's team, each expanding into its own action.
 * Renders nothing at all when there's nothing pending — no "no work" message.
 * New intakes and overdue consolidated-Excel uploads are called out and sorted first,
 * since those are the two things Primary Team most needs to notice immediately.
 */
export default function PendingRuns({ runs, user, onChanged, onViewRun, title }) {
  // Wet Lab's optional, non-blocking reviews appear here too — the run isn't waiting on
  // them, but it's where they'd go to look at the document awaiting head approval.
  const canReview = (r) => user.role === "wetlab" && !isAwaiting(r, user.role) && wetlabCanReview(r);
  const mine = [...runs.filter((r) => isAwaiting(r, user.role) || canReview(r))].sort((a, b) => {
    const score = (r) => (r.awaiting_reupload ? 3 : needsConsolidatedReminder(r) ? 2 : r.current_stage === "drive_checked" ? 1 : 0);
    return score(b) - score(a) || new Date(b.updated_at) - new Date(a.updated_at);
  });
  const [openRun, setOpenRun] = useState(null);
  const goBuild = useContext(BuildNavContext);

  if (mine.length === 0) return null;

  return (
    <section className="card border border-slate-200 border-l-4 border-l-brand-600 overflow-hidden flex flex-col lg:h-full">
      <header className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-200 shrink-0">
        <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
          <Icon name="info" size={16} strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-slate-900 truncate">{title}</h2>
          <p className="text-xs text-slate-500 truncate">What needs your attention right now</p>
        </div>
        <span className="chip border border-brand-300 text-brand-800 bg-white ml-auto font-semibold shrink-0 whitespace-nowrap">
          {mine.length} {mine.length === 1 ? "item" : "items"}
        </span>
      </header>

      <ul className="space-y-3 p-4 max-h-[32rem] overflow-y-auto lg:max-h-none lg:flex-1 lg:min-h-0">
        {mine.map((run) => {
          const stage = STAGE_BY_ID[run.current_stage];
          const isOpen = openRun === run.run_number;
          const overdue = needsConsolidatedReminder(run);
          const rejected = run.awaiting_reupload;
          const optional = canReview(run);
          const age = daysSince(run.created_at);
          const info = describe(run, user, stage, { rejected, overdue, optional, age });
          const tone = rejected || overdue ? "accent" : optional ? "slate" : "brand";
          const border = { accent: "border-accent-400 bg-accent-200/40", slate: "border-slate-200 bg-white", brand: "border-brand-200 bg-white" }[tone];
          const badge = { accent: "bg-accent-800 text-white", slate: "bg-slate-100 text-slate-600", brand: "bg-brand-50 text-brand-700" }[tone];
          // Primary Team can build the consolidated Excel right from the list when Wet Lab
          // already sent the Standard AL Excel.
          const canBuild = user.role === "primary_team" && run.current_stage === "excel_uploaded" && run.standard_al_received;

          return (
            <li key={run.id} className={`rounded-xl border-2 p-3.5 ${border}`}>
              <div className="flex items-start gap-3">
                <span className={`w-9 h-9 shrink-0 rounded-lg grid place-items-center ${badge}`}>
                  <Icon name={info.icon} size={17} strokeWidth={2} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button onClick={() => onViewRun(run.run_number)}
                      className="font-mono font-bold text-sm text-slate-900 hover:text-brand-800 hover:underline">
                      {run.run_number}
                    </button>
                    {info.chips.map((c) => (
                      <span key={c.text} className={`chip ${c.cls}`}>{c.text}</span>
                    ))}
                    <span className="text-xs text-slate-400 ml-auto">{timeAgo(run.updated_at)}</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-800 mt-0.5">{info.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{info.hint}</p>
                </div>
              </div>

              {rejected && <ReviewerFeedback run={run} />}

              <div className="mt-3 flex flex-wrap gap-2 pl-12">
                {stage.review ? (
                  // A review needs the full preview, which only fits on the run's own page.
                  <button className="btn-primary py-1.5 px-3.5 text-xs" onClick={() => onViewRun(run.run_number)}>Review</button>
                ) : (
                  <>
                    {user.role === "primary_team" && run.standard_al_received && (
                      <button className="btn-ghost py-1.5 px-3 text-xs" onClick={() => downloadStandardAl(run.run_number, `${run.run_number}-Standard-AL.xlsx`)}>
                        <Icon name="download" size={13} /> Download Wet Lab Excel
                      </button>
                    )}
                    {canBuild && !isOpen && (
                      <button className="btn-primary py-1.5 px-3.5 text-xs" onClick={() => goBuild(run.run_number)}>
                        <Icon name="layers" size={13} /> {rejected ? "Rebuild in website" : "Build in website"}
                      </button>
                    )}
                    <button
                      className={`${isOpen ? "btn-ghost" : canBuild ? "btn-ghost" : overdue ? "btn-danger" : "btn-primary"} py-1.5 px-3.5 text-xs`}
                      onClick={() => setOpenRun(isOpen ? null : run.run_number)}
                    >
                      {isOpen ? "Close" : info.action}
                    </button>
                  </>
                )}
              </div>

              {isOpen && (
                <div className="mt-3 fade-up">
                  <InlineAction
                    runNumber={run.run_number}
                    user={user}
                    initialMode={canBuild ? "upload" : undefined}
                    onDone={() => {
                      setOpenRun(null);
                      onChanged?.();
                    }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Plain-language summary of what this run needs from the signed-in user right now. */
function describe(run, user, stage, { rejected, overdue, optional, age }) {
  const chips = [];
  if (rejected) chips.push({ text: "Changes requested", cls: "bg-accent-800 text-white" });
  if (overdue) chips.push({ text: `${age} days`, cls: "bg-accent-800 text-white" });
  if (optional) chips.push({ text: "Optional", cls: "bg-slate-100 text-slate-600" });
  if (run.current_stage === "drive_checked" && !rejected) chips.push({ text: "New", cls: "bg-brand-700 text-white" });
  if (run.standard_al_received && user.role === "primary_team" && !stage.review) {
    chips.push({ text: "Standard AL received", cls: "bg-emerald-50 text-emerald-700" });
  }

  if (stage.review) {
    return { icon: "circleCheck", chips, title: optional ? "Optional review" : "Review and approve", action: "Review",
      hint: optional ? "A document is waiting for head approval. You may add a review note." : "Open the run to check the data, then approve or request changes." };
  }
  if (run.current_stage === "drive_checked") {
    return run.standard_al_received
      ? { icon: "file", chips, title: "Confirm the raw file", action: "Confirm",
          hint: "Wet Lab sent the Standard AL Excel through the website. Confirm it as the raw file." }
      : { icon: "upload", chips, title: "Upload the raw files", action: "Upload",
          hint: "New transfer. Upload the raw CSV and/or Excel from the common drive as backup." };
  }
  if (run.current_stage === "excel_uploaded") {
    if (rejected) {
      return { icon: "upload", chips, title: "Fix and re-submit the consolidated Excel", action: "Re-upload",
        hint: "A reviewer asked for changes. See the feedback below." };
    }
    return run.standard_al_received && user.role === "primary_team"
      ? { icon: "layers", chips, title: "Create the consolidated Excel", action: "Upload file instead",
          hint: overdue ? `${age} days since transfer and still outstanding. Build it here from the Standard AL Excel.`
                        : "Build it here from the Standard AL Excel, or upload a finished file." }
      : { icon: "upload", chips, title: "Upload the consolidated Excel", action: "Upload",
          hint: overdue ? `${age} days since the raw data was transferred and it is still outstanding.` : stage.desc };
  }
  return { icon: "upload", chips, title: stage.title, action: rejected ? "Re-upload" : "Upload", hint: stage.desc };
}

/** Show the reviewer feedback beside the re-upload action, so Primary Team does
 * not need to open the spreadsheet before understanding what must be corrected. */
function ReviewerFeedback({ run }) {
  const [annotations, setAnnotations] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .getSheet(run.run_number)
      .then((sheet) => {
        if (!alive) return;
        setAnnotations(sheet.annotations.filter((item) => item.author_role === "primary_head"));
      })
      .catch(() => alive && setAnnotations([]));
    return () => {
      alive = false;
    };
  }, [run.run_number, run.updated_at]);

  return (
    <div className="mt-3 rounded-lg border border-accent-400 bg-white/80 px-3 py-2.5 text-xs">
      <div className="font-bold text-accent-900 flex items-center gap-1.5">
        <Icon name="x" size={13} strokeWidth={2.5} /> Reviewer feedback: correct before re-uploading
      </div>
      {run.last_rejection_note && (
        <p className="mt-1.5 text-accent-900">
          <span className="font-semibold">{run.last_rejection_by || "Reviewer"}:</span> “{run.last_rejection_note}”
        </p>
      )}
      {annotations === null ? (
        <div className="mt-2 text-slate-400 flex items-center gap-1"><Spinner /> Loading sheet flags…</div>
      ) : annotations.length > 0 ? (
        <ul className="mt-2 space-y-1.5 border-t border-accent-300 pt-2">
          {annotations.map((annotation) => (
            <li key={annotation.id} className="flex items-start gap-1.5 text-accent-900">
              <span className="font-bold text-accent-900 leading-4">⚑</span>
              <span>
                <span className="font-semibold">{annotationLocation(annotation)}:</span> {annotation.text}
                <span className="text-accent-900/70"> · {annotation.author_name} · <span className="font-bold text-black">{formatDateTime(annotation.created_at)}</span></span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function annotationLocation(annotation) {
  if (annotation.scope === "column") return `Column ${annotation.column}`;
  if (annotation.scope === "row") return `Row ${(annotation.row_index ?? 0) + 1}`;
  return `Row ${(annotation.row_index ?? 0) + 1} · ${annotation.column}`;
}

/** Fetches the run's full detail (history + attachments) so the action form has what it needs. */
function InlineAction({ runNumber, user, onDone, initialMode }) {
  const [run, setRun] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .getRun(runNumber)
      .then((data) => alive && setRun(data))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [runNumber]);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!run)
    return (
      <div className="flex justify-center py-6 text-brand-700">
        <Spinner />
      </div>
    );

  const sentBackNote = wasSentBack(run) ? run.history[run.history.length - 1] : null;

  return (
    <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3">
      {sentBackNote?.note && (
        <Alert kind="warn">
          <span className="font-semibold">Sent back by {sentBackNote.actor_name}:</span> “{sentBackNote.note}”
        </Alert>
      )}
      <RunActionForm run={run} user={user} onDone={onDone} inlinePreview initialMode={initialMode} />
    </div>
  );
}
