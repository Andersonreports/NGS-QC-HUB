import { useEffect, useState } from "react";
import { useFileDrop } from "../dropFiles";
import { api } from "../api";
import { ROLES, STAGE_BY_ID, UPLOAD_SLOTS, UPLOAD_ANY_OF, isAwaiting, wetlabCanReview, stageRoles } from "../workflow";
import AttachmentList from "./AttachmentList";
import FileRow from "./FileRow";
import FilePreview from "./FilePreview";
import { PrimaryExcelStep, RawStep } from "./ConsolidatedBuilder";
import { Alert, Icon, Spinner, formatBytes } from "./ui";
import { openReportMail } from "./ReportMail";
import AutoPdfPanel from "./AutoPdfPanel";

/** Picks the right action for whatever step a run is sitting on. `inlinePreview`
 * lets the file(s) up for review be previewed right here — used from the compact
 * "Action Required" list so reviewing doesn't require opening the full run page.
 * `compact` is for the run page's own top action bar, where a full-size preview
 * already sits right below — so the form skips repeating the file and trims down
 * to just what's needed to act. */
export default function RunActionForm({ run, user, onDone, inlinePreview = false, compact = false, initialMode, initialFile }) {
  const stage = STAGE_BY_ID[run.current_stage];

  if (run.status === "completed") {
    return (
      <div className="space-y-2">
        <Alert kind="success">
          This run is fully approved. The final status has been delivered to the Primary Team.
        </Alert>
        {(user.role === "primary_head" || user.role === "bioinfo_head") && (
          <button type="button" className="btn-ghost py-1.5 px-3 text-sm" onClick={() => openReportMail(run.run_number)}>
            <Icon name="mail" size={14} /> Report email
          </button>
        )}
      </div>
    );
  }

  // Wet Lab's review is optional and non-blocking — the run is never "awaiting" them,
  // so it's offered here, separately from the isAwaiting gate below.
  if (user.role === "wetlab" && wetlabCanReview(run)) {
    return (
      <WetlabReviewForm run={run} stage={stage} user={user} onDone={onDone} inlinePreview={inlinePreview} hideFiles={compact} compact={compact} />
    );
  }

  // Step 8-9: the Consolidated PDF can be generated from the FastQC folders by the
  // Primary Team or either head; the Primary Team can still upload one by hand.
  if (stage.id === "pdf_uploaded" && run.status === "in_progress" &&
      ["primary_team", "primary_head", "bioinfo_head"].includes(user.role)) {
    return (
      <div className="space-y-4">
        <AutoPdfPanel run={run} onDone={onDone} />
        {user.role === "primary_team" && (
          <details className="group rounded-xl border border-slate-200 bg-white">
            <summary className="cursor-pointer select-none px-3 py-2 text-sm font-semibold text-slate-600">
              Or upload a PDF manually
            </summary>
            <div className="p-3 pt-1"><UploadForm run={run} stage={stage} onDone={onDone} /></div>
          </details>
        )}
      </div>
    );
  }

  if (!isAwaiting(run, user.role)) {
    const ownerLabel =
      stageRoles(run.current_stage).map((r) => ROLES[r]?.label).filter(Boolean).join(" or ") || "another team";
    return (
      <Alert kind="info">
        <span className="font-semibold">{stage.title}</span> is with{" "}
        <span className="font-semibold">{ownerLabel}</span>.
        You'll be notified when it reaches your team.
      </Alert>
    );
  }

  if (stage.review) {
    return <ReviewForm run={run} stage={stage} user={user} onDone={onDone} inlinePreview={inlinePreview} hideFiles={compact} compact={compact} />;
  }

  // Primary Team can build the consolidated Excel in the website instead of uploading a
  // finished one. Both routes end in the same upload step; the existing form is unchanged.
  if (user.role === "primary_team" && stage.id === "excel_uploaded") {
    return <PrimaryExcelStep run={run} initialMode={initialMode} uploadForm={<UploadForm run={run} stage={stage} onDone={onDone} initialFile={initialFile} />} />;
  }
  if (user.role === "primary_team" && stage.id === "drive_checked") {
    return <RawStep run={run} onDone={onDone} uploadForm={<UploadForm run={run} stage={stage} onDone={onDone} />} />;
  }
  return <UploadForm run={run} stage={stage} onDone={onDone} />;
}

export function UploadForm({ run, stage, onDone, initialFile }) {
  const slots = UPLOAD_SLOTS[stage.id] || [];
  const [files, setFiles] = useState(() => (initialFile && slots[0] ? { [slots[0].key]: initialFile } : {}));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const isReupload =
    run.awaiting_reupload &&
    (stage.id === "excel_uploaded" || stage.id === "pdf_uploaded");

  const anyOf = UPLOAD_ANY_OF.has(stage.id);
  const missing = anyOf
    ? (slots.some((s) => files[s.key]) ? [] : slots)
    : slots.filter((s) => !files[s.key]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const updated = await api.advanceRun(run.run_number, {
        note,
        files: slots.map((s) => files[s.key]).filter(Boolean),
      });
      setFiles({});
      setNote("");
      onDone(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      {isReupload && (
        <Alert kind="warn">
          Upload the corrected file to replace the current {stage.id === "excel_uploaded" ? "Excel" : "PDF"}.
          The original and re-upload timestamps will remain in the history.
        </Alert>
      )}

      {anyOf && slots.length > 1 && (
        <p className="text-xs text-slate-500">Upload at least one of the files below.</p>
      )}
      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
        {slots.map((slot) => (
          <FilePicker
            key={slot.key}
            id={`${run.run_number}-${slot.key}`}
            slot={slot}
            file={files[slot.key]}
            onPick={(file) => setFiles((f) => ({ ...f, [slot.key]: file }))}
          />
        ))}
      </div>

      {stage.id !== "excel_uploaded" && <div>
        <label className="label" htmlFor={`note-${run.run_number}`}>{isReupload ? "Additional comment (optional)" : "Note (optional)"}</label>
        <textarea
          id={`note-${run.run_number}`}
          className="field"
          rows={2}
          placeholder="Anything the next team should know…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>}

      <div className="space-y-2">
        <button type="submit" className="btn-primary w-full justify-center" disabled={busy || missing.length > 0}>
          {busy ? <Spinner /> : <Icon name="upload" size={15} />}
          {busy ? "Uploading…" : isReupload ? `Re-upload ${stage.id === "excel_uploaded" ? "Excel" : "PDF"}` : stage.action || "Submit"}
        </button>
        {missing.length > 0 && (
          <p className="text-xs text-slate-500 text-center">
            Attach {missing.map((m) => m.label.toLowerCase()).join(anyOf ? " or " : " and ")} to continue.
          </p>
        )}
      </div>
    </form>
  );
}

export function FilePicker({ id, slot, file, onPick }) {
  const { over, dropProps, rejected } = useFileDrop({ accept: slot.accept, onFiles: (f) => onPick(f[0] || null) });
  return (
    <div className="min-w-0" {...dropProps}>
      <span className="label">{slot.label}</span>
      <input
        id={id}
        type="file"
        accept={slot.accept}
        onChange={(e) => onPick(e.target.files?.[0] || null)}
        className="sr-only peer"
      />
      <label
        htmlFor={id}
        className={`flex items-center gap-3 rounded-lg border-2 px-3 py-2.5 cursor-pointer transition-colors
                    peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500
                    ${over ? "border-brand-600 bg-brand-50 ring-2 ring-brand-300" : file ? "border-solid border-emerald-300 bg-emerald-50/60" : "border-dashed border-slate-300 bg-white hover:border-brand-400 hover:bg-brand-50/40"}`}
      >
        <span className={`w-8 h-8 shrink-0 rounded-lg grid place-items-center ${file ? "bg-emerald-100 text-emerald-700" : "bg-brand-50 text-brand-700"}`}>
          <Icon name={file ? "check" : "upload"} size={15} strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1">
          {file ? (
            <>
              <span className="block text-sm font-semibold text-slate-800 truncate">{file.name}</span>
              <span className="block text-xs text-slate-500">{formatBytes(file.size)} · click or drop to replace</span>
            </>
          ) : (
            <>
              <span className="block text-sm font-semibold text-slate-700">Choose file</span>
              <span className="block text-xs text-slate-400">{over ? "Drop to select" : "Click to browse or drag and drop"}</span>
            </>
          )}
        </span>
      </label>
      {file && (
        <button type="button" className="mt-1 text-xs text-slate-500 hover:text-rose-600 underline" onClick={() => onPick(null)}>
          Remove file
        </button>
      )}
      {rejected && <p className="text-xs text-rose-600 mt-1" role="alert">{rejected}</p>}
    </div>
  );
}

export function ReviewForm({ run, stage, user, onDone, hideFiles = false, inlinePreview = false, compact = false }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  // The Primary Team Lead flags Excel errors directly in the grid, so a note is
  // optional when they send the Excel back. Every other case (Bioinfo Head, or any
  // head on the PDF) must explain the send-back — mirrors the backend rule.
  const noteRequired = !(user.role === "primary_head" && stage.id === "excel_head_review");

  const latestWithFiles = [...(run.history || [])].reverse().find((h) => h.attachments?.length);

  // Land straight on the file that needs reviewing — no click required — so
  // approving/rejecting from the compact "Action Required" list doesn't force a
  // trip to the full run page just to see what's in it.
  useEffect(() => {
    if (!inlinePreview || !latestWithFiles?.attachments?.length) return;
    const first = latestWithFiles.attachments[0];
    setPreview({
      kind: "remote",
      runNumber: run.run_number,
      attachmentId: first.id,
      filename: first.filename,
      sizeBytes: first.size_bytes,
      stageId: latestWithFiles.stage_id,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlinePreview, latestWithFiles?.id]);

  async function act(action) {
    if (action === "rejected" && noteRequired && !note.trim()) {
      setError("Please add a note explaining what needs to change.");
      return;
    }
    setBusy(action);
    setError(null);
    try {
      const updated = await api.advanceRun(run.run_number, { note, action });
      setNote("");
      onDone(updated);
      // Approval by either head: pop up the report email for review (never auto-sent).
      if (action === "approved") openReportMail(run.run_number);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  if (compact) {
    // Nothing but what's needed to act: the file it's about, a note (optional
    // unless rejecting), Approve/Reject — no heading, no restated instructions.
    // The actual preview already sits right below on this page.
    return (
      <div className="space-y-2">
        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-2.5">
          {latestWithFiles?.attachments?.[0] && (
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 min-w-0 shrink-0 max-w-[16rem]">
              <Icon name="file" size={14} className="text-slate-400 shrink-0" />
              <span className="truncate">{latestWithFiles.attachments[0].filename}</span>
            </div>
          )}
          <input
            className="field flex-1 min-w-[10rem] py-1.5 text-sm"
            placeholder={noteRequired ? "Note (required to send back)" : "Note (optional)"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button className="btn-success py-1.5 px-3 text-sm shrink-0" onClick={() => act("approved")} disabled={busy !== null}>
            {busy === "approved" ? <Spinner /> : <Icon name="check" size={14} strokeWidth={2.4} />}
            Approve
          </button>
          <button className="btn-danger py-1.5 px-3 text-sm shrink-0" onClick={() => act("rejected")} disabled={busy !== null}>
            {busy === "rejected" ? <Spinner /> : <Icon name="x" size={14} strokeWidth={2.4} />}
            Request changes
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}

      {latestWithFiles && !hideFiles && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
            For your review
          </div>
          {inlinePreview ? (
            <div className="space-y-2">
              {latestWithFiles.attachments.length > 1 && (
                <div className="space-y-1.5">
                  {latestWithFiles.attachments.map((file) => (
                    <FileRow
                      key={file.id}
                      file={file}
                      runNumber={run.run_number}
                      stageId={latestWithFiles.stage_id}
                      onPreview={setPreview}
                      active={preview?.attachmentId === file.id}
                    />
                  ))}
                </div>
              )}
              <div className="h-[26rem]">
                <FilePreview source={preview} role={user?.role} onClear={null} />
              </div>
            </div>
          ) : (
            <AttachmentList runNumber={run.run_number} attachments={latestWithFiles.attachments} />
          )}
        </div>
      )}

      <div>
        <label className="label" htmlFor={`review-${run.run_number}`}>
          {noteRequired ? "Note (required to send back)" : "Note (optional; errors are flagged in the Excel)"}
        </label>
        <textarea
          id={`review-${run.run_number}`}
          className="field"
          rows={2}
          placeholder={noteRequired ? "Add your review comments…" : "Add any additional context…"}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap gap-2.5">
        <button className="btn-success" onClick={() => act("approved")} disabled={busy !== null}>
          {busy === "approved" ? <Spinner /> : <Icon name="check" size={15} strokeWidth={2.4} />}
          Approve
        </button>
        <button className="btn-danger" onClick={() => act("rejected")} disabled={busy !== null}>
          {busy === "rejected" ? <Spinner /> : <Icon name="x" size={15} strokeWidth={2.4} />}
          Request changes
        </button>
      </div>
    </div>
  );
}

/** Wet Lab's optional, non-blocking review of the document currently awaiting head
 * approval. It records a note in the run history but never advances or blocks the run —
 * so there's no Approve/Reject, just "Mark reviewed" and a clear "optional" framing. */
export function WetlabReviewForm({ run, stage, user, onDone, hideFiles = false, inlinePreview = false, compact = false }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const docName = run.current_stage === "pdf_head_review" ? "PDF" : "Excel";

  const latestWithFiles = [...(run.history || [])].reverse().find((h) => h.attachments?.length);

  useEffect(() => {
    if (!inlinePreview || !latestWithFiles?.attachments?.length) return;
    const first = latestWithFiles.attachments[0];
    setPreview({
      kind: "remote",
      runNumber: run.run_number,
      attachmentId: first.id,
      filename: first.filename,
      sizeBytes: first.size_bytes,
      stageId: latestWithFiles.stage_id,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlinePreview, latestWithFiles?.id]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.reviewRun(run.run_number, { note });
      setNote("");
      onDone(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <div className="space-y-2">
        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-2.5">
          {latestWithFiles?.attachments?.[0] && (
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 min-w-0 shrink-0 max-w-[16rem]">
              <Icon name="file" size={14} className="text-slate-400 shrink-0" />
              <span className="truncate">{latestWithFiles.attachments[0].filename}</span>
            </div>
          )}
          <input
            className="field flex-1 min-w-[10rem] py-1.5 text-sm"
            placeholder="Review note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button className="btn-primary py-1.5 px-3 text-sm shrink-0" onClick={submit} disabled={busy}>
            {busy ? <Spinner /> : <Icon name="check" size={14} strokeWidth={2.4} />}
            Mark reviewed
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}

      {latestWithFiles && !hideFiles && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
            For your review
          </div>
          {inlinePreview ? (
            <div className="space-y-2">
              {latestWithFiles.attachments.length > 1 && (
                <div className="space-y-1.5">
                  {latestWithFiles.attachments.map((file) => (
                    <FileRow
                      key={file.id}
                      file={file}
                      runNumber={run.run_number}
                      stageId={latestWithFiles.stage_id}
                      onPreview={setPreview}
                      active={preview?.attachmentId === file.id}
                    />
                  ))}
                </div>
              )}
              <div className="h-[26rem]">
                <FilePreview source={preview} role={user?.role} onClear={null} />
              </div>
            </div>
          ) : (
            <AttachmentList runNumber={run.run_number} attachments={latestWithFiles.attachments} />
          )}
        </div>
      )}

      <div>
        <label className="label" htmlFor={`wlreview-${run.run_number}`}>Review note (optional)</label>
        <textarea
          id={`wlreview-${run.run_number}`}
          className="field"
          rows={2}
          placeholder="Add any observations…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap gap-2.5">
        <button className="btn-primary" onClick={submit} disabled={busy}>
          {busy ? <Spinner /> : <Icon name="check" size={15} strokeWidth={2.4} />}
          Mark reviewed
        </button>
      </div>
    </div>
  );
}
