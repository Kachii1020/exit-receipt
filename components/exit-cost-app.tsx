"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import type { CheckoutAnalysis } from "@/lib/analysis";
import { readSponsorStream } from "@/lib/ndjson";
import { SAMPLE_SPONSOR_ANALYSIS } from "@/lib/sample-data";
import type {
  SponsorCheckoutAnalysis,
  StageStreamEvent,
} from "@/lib/sponsor-types";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const ANALYSIS_STEPS = [
  { stage: "openai_read", label: "OPENAI READ", detail: "Structure the checkout facts" },
  { stage: "qdrant_match", label: "QDRANT MATCH", detail: "Retrieve similar Japanese clauses" },
  { stage: "shisa_verify", label: "SHISA VERIFY", detail: "Check Japanese nuance" },
  { stage: "jst_calculate", label: "JST CALCULATE", detail: "Run deterministic calendar math" },
  { stage: "neo4j_trace", label: "NEO4J TRACE", detail: "Write, read, and delete the reasoning graph" },
] as const;

type Screen =
  | "idle"
  | "preview"
  | "analyzing"
  | "result"
  | "unsupported"
  | "error";

type ExitCostAppProps = {
  liveAnalysisEnabled: boolean;
};

const yen = new Intl.NumberFormat("ja-JP", {
  style: "currency",
  currency: "JPY",
  maximumFractionDigits: 0,
});

const MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function AlertIcon({ kind = "warning" }: { kind?: "warning" | "info" }) {
  return (
    <svg aria-hidden="true" className="alert-icon" viewBox="0 0 24 24" fill="none">
      {kind === "warning" ? (
        <>
          <path d="M12 3 22 21H2L12 3Z" stroke="currentColor" strokeWidth="2" />
          <path d="M12 9v5M12 17.5v.5" stroke="currentColor" strokeWidth="2" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
          <path d="M12 10v7M12 7v.5" stroke="currentColor" strokeWidth="2" />
        </>
      )}
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
      <path d="M4 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function UploadMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" fill="none">
      <rect x="11" y="10" width="42" height="44" stroke="currentColor" strokeWidth="2" />
      <path d="M32 42V20M23 29l9-9 9 9" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function AppHeader({ liveAnalysisEnabled }: { liveAnalysisEnabled: boolean }) {
  return (
    <header className="site-header">
      <a href="#main" className="brand" aria-label="EXIT RECEIPT home">
        <span className="brand-exit">EXIT</span>
        <span>RECEIPT</span>
      </a>
      <div className="header-meta">
        <span className="live-dot" aria-hidden="true" />
        {liveAnalysisEnabled ? "LIVE AI" : "SAMPLE MODE"}
        <span className="header-workflow">
          OPENAI → QDRANT → SHISA → JST → NEO4J
        </span>
      </div>
    </header>
  );
}

function formatDate(dateString: string | null) {
  if (!dateString) return null;
  const datePart = dateString.slice(0, 10);
  const [year, month, day] = datePart.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return {
    year: String(year),
    month: MONTHS[month - 1],
    day: String(day).padStart(2, "0"),
    weekday: WEEKDAYS[date.getUTCDay()],
    time: dateString.includes("T") ? dateString.slice(11, 16) : null,
    iso: datePart,
  };
}

function statusCopy(status: CheckoutAnalysis["deadline"]["status"]) {
  switch (status) {
    case "exact":
      return "Last reachable moment";
    case "date_only":
      return "Contract deadline date";
    case "needs_input":
      return "One fact is still missing";
    case "not_computable":
      return "This is not a calendar rule";
  }
}

function SourcePanel({
  previewUrl,
  fileName,
  analyzing = false,
}: {
  previewUrl: string;
  fileName: string;
  analyzing?: boolean;
}) {
  return (
    <aside className="source-panel" aria-label="Uploaded checkout source">
      <div className="source-heading">
        <div>
          <p className="eyebrow">Final confirmation · before payment</p>
          <p className="source-name">{fileName}</p>
        </div>
        <span className="privacy-stamp">TRANSIENT</span>
      </div>
      <div className={`source-image ${analyzing ? "analyzing" : ""}`}>
        {/* User-selected object URLs and the local sample are rendered directly. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={previewUrl} alt="Japanese checkout selected for analysis" />
        {analyzing && <span className="scan-line" aria-hidden="true" />}
      </div>
    </aside>
  );
}

function ProgressPanel({ events }: { events: StageStreamEvent[] }) {
  return (
    <section className="progress-panel">
      <p className="eyebrow">Visible AI workflow</p>
      <h1>Turning a clause into a moment you can act.</h1>
      <ol className="analysis-steps">
        {ANALYSIS_STEPS.map((item, index) => {
          const event = [...events]
            .reverse()
            .find((candidate) => candidate.stage === item.stage);
          const className = event?.status === "running"
            ? "active"
            : event
              ? event.status === "fallback" || event.status === "failed"
                ? "fallback"
                : "complete"
              : "";
          return <li key={item.stage} className={className}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <span className="analysis-step-copy">
              <strong>{item.label}</strong>
              <small>{event?.summary || item.detail}</small>
            </span>
            {event && event.status !== "running" && (
              <b aria-label={event.status}>
                {event.status === "completed" ? "✓" : "↳"}
              </b>
            )}
          </li>;
        })}
      </ol>
      <p className="progress-boundary">
        Provider outputs are streamed as they finish. Deterministic code performs every date calculation.
      </p>
    </section>
  );
}

function EngineFlow({ analysis }: { analysis: CheckoutAnalysis }) {
  return (
    <section className="engine-flow" aria-labelledby="calculation-title">
      <div className="section-heading compact-heading">
        <div>
          <p className="eyebrow">Deterministic calculation</p>
          <h2 id="calculation-title">How the moment was derived</h2>
        </div>
        <span className="engine-badge">NO AI MATH</span>
      </div>
      {analysis.deadline.steps.length > 0 ? (
        <ol className="calculation-strip">
          {analysis.deadline.steps.map((step, index) => (
            <li key={`${step.label}-${index}`}>
              <span className="step-number">{String(index + 1).padStart(2, "0")}</span>
              <span className="step-label">{step.label}</span>
              {step.evidenceId ? (
                <a href={`#evidence-${step.evidenceId}`}>{step.value}</a>
              ) : (
                <strong>{step.value}</strong>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <div className="missing-calculation">
          <AlertIcon kind="info" />
          <p>
            No exact calendar path can be produced from this screenshot.
          </p>
        </div>
      )}
    </section>
  );
}

function PaymentLadder({ analysis }: { analysis: CheckoutAnalysis }) {
  const rows = analysis.charges.flatMap((charge, chargeIndex) => {
    const prior = analysis.charges
      .slice(0, chargeIndex)
      .reduce((sum, item) => sum + item.occurrences, 0);
    return Array.from({ length: charge.occurrences }, (_, index) => ({
      key: `${charge.evidenceId}-${index}`,
      label: prior + index === 0 ? "Today" : `Delivery ${prior + index + 1}`,
      amount: charge.amountYen,
      evidenceId: charge.evidenceId,
    }));
  });

  return (
    <ol className="payment-ladder">
      {rows.map((row, index) => (
        <li key={row.key}>
          <span>{String(index + 1).padStart(2, "0")}</span>
          <b>{row.label}</b>
          <a href={`#evidence-${row.evidenceId}`}>source</a>
          <strong>{yen.format(row.amount)}</strong>
        </li>
      ))}
    </ol>
  );
}

function EvidenceList({ analysis }: { analysis: CheckoutAnalysis }) {
  return (
    <div className="evidence-list">
      {analysis.evidence.map((item) => (
        <article id={`evidence-${item.id}`} key={item.id}>
          <span>{item.id}</span>
          <blockquote lang="ja">“{item.originalJapanese}”</blockquote>
          <p>{item.explanationEnglish}</p>
        </article>
      ))}
    </div>
  );
}

function WorkflowRibbon({ analysis }: { analysis: SponsorCheckoutAnalysis }) {
  return (
    <div className="workflow-ribbon" aria-label="Sponsor AI workflow summary">
      {ANALYSIS_STEPS.map((item, index) => {
        const run = analysis.workflow.find((candidate) => candidate.stage === item.stage);
        return (
          <span className={`workflow-ribbon-step mode-${run?.mode || "fallback"}`} key={item.stage}>
            <strong>{item.label}</strong>
            <small>{run?.mode === "demo" ? "DEMO" : run?.mode || "—"}</small>
            {index < ANALYSIS_STEPS.length - 1 && <i aria-hidden="true">→</i>}
          </span>
        );
      })}
    </div>
  );
}

function TraceGraph({ analysis }: { analysis: SponsorCheckoutAnalysis }) {
  return (
    <div className="trace-graph-wrap">
      <div className="graph-status">
        <span>{analysis.graphTrace.source.toUpperCase()} GRAPH</span>
        <span>
          {analysis.graphTrace.nodes.length} nodes · {analysis.graphTrace.edges.length} links
          {analysis.graphTrace.transientDeleted ? " · DELETED AFTER READ" : " · NOT PERSISTED"}
        </span>
      </div>
      <div className="trace-graph" aria-label="Clause reasoning graph">
        {analysis.graphTrace.nodes.map((node) => (
          <details className={`graph-node node-${node.type.toLowerCase()}`} key={node.id}>
            <summary>
              <span>{node.type}</span>
              <strong>{node.label}</strong>
            </summary>
            <p>{node.detail || "No additional detail"}</p>
            {node.sourceUrl && (
              <a href={node.sourceUrl} target="_blank" rel="noreferrer">
                Open source ↗
              </a>
            )}
          </details>
        ))}
      </div>
      <div className="graph-edges" aria-label="Graph relationships">
        {analysis.graphTrace.edges.map((edge) => (
          <span key={edge.id}>{edge.from} —{edge.type}→ {edge.to}</span>
        ))}
      </div>
    </div>
  );
}

function SponsorAudit({ analysis }: { analysis: SponsorCheckoutAnalysis }) {
  return (
    <section className="sponsor-audit" aria-labelledby="sponsor-audit-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Inspectable AI workflow</p>
          <h2 id="sponsor-audit-title">Five systems, one auditable deadline</h2>
        </div>
        <span className="trace-note">
          {analysis.pipelineMode === "live" ? "ALL LIVE" : analysis.pipelineMode.toUpperCase()}
        </span>
      </div>

      <ol className="stage-output-grid">
        {analysis.workflow.map((run, index) => (
          <li className={`mode-${run.mode}`} key={run.stage}>
            <span>{String(index + 1).padStart(2, "0")} · {ANALYSIS_STEPS[index].label}</span>
            <strong>{run.summary}</strong>
            <small>{run.mode.toUpperCase()} · {run.durationMs} MS</small>
          </li>
        ))}
      </ol>

      <div className="sponsor-detail-grid">
        <section>
          <p className="eyebrow">Qdrant evidence neighbors</p>
          <h3>Similar clauses, never replacement facts</h3>
          <div className="match-list">
            {analysis.patternMatches.map((match, index) => (
              <article key={match.id}>
                <span>0{index + 1} · {match.merchant}</span>
                <blockquote lang="ja">“{match.originalJapanese}”</blockquote>
                <a href={match.sourceUrl} target="_blank" rel="noreferrer">SOURCE ↗</a>
              </article>
            ))}
            {analysis.patternMatches.length === 0 && <p>No comparable clause found.</p>}
          </div>
        </section>
        <section>
          <p className="eyebrow">Shisa language verification</p>
          <h3>{analysis.shisaVerification.verdict.toUpperCase()}</h3>
          <p>{analysis.shisaVerification.normalizedMeaningEnglish}</p>
          {analysis.shisaVerification.fieldChecks.length > 0 && (
            <ul className="verification-list">
              {analysis.shisaVerification.fieldChecks.map((check) => (
                <li key={`${check.field}-${check.status}`}>
                  <b>{check.field.replaceAll("_", " ")}</b>
                  <span>{check.status} · {check.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <TraceGraph analysis={analysis} />
    </section>
  );
}

function buildCalendarReceipt(analysis: CheckoutAnalysis): string | null {
  const exact = analysis.deadline.reachableDeadlineAt;
  if (!exact) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(exact);
  if (!match) return null;

  const [, year, month, day, hour, minute] = match;
  const trace = analysis.actionTrace[0];
  const description = [
    trace?.action,
    `Contract date: ${analysis.deadline.contractualDeadlineDate || "not found"}`,
    ...analysis.deadline.adjustments,
    ...(trace?.proofToKeep.map((item) => `Keep proof: ${item}`) || []),
  ]
    .filter(Boolean)
    .join("\\n")
    .replace(/,/g, "\\,");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EXIT RECEIPT//Deadline Guard//EN",
    "BEGIN:VEVENT",
    `UID:exit-receipt-${year}${month}${day}${hour}${minute}@local`,
    `DTSTAMP:${stamp}`,
    `DTSTART;TZID=Asia/Tokyo:${year}${month}${day}T${hour}${minute}00`,
    "SUMMARY:EXIT RECEIPT — cancellation safety cutoff",
    `DESCRIPTION:${description}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function AnalysisReport({
  analysis,
  onReset,
}: {
  analysis: SponsorCheckoutAnalysis;
  onReset: () => void;
}) {
  const primaryDate = formatDate(
    analysis.deadline.reachableDeadlineAt ||
      analysis.deadline.contractualDeadlineDate,
  );
  const contractDate = formatDate(analysis.deadline.contractualDeadlineDate);
  const evidenceById = useMemo(
    () => new Map(analysis.evidence.map((item) => [item.id, item])),
    [analysis.evidence],
  );
  const trace = analysis.actionTrace[0];
  const clause = trace?.clauseEvidenceId
    ? evidenceById.get(trace.clauseEvidenceId)
    : null;

  const downloadReceipt = () => {
    const calendar = buildCalendarReceipt(analysis);
    if (!calendar) return;
    const url = URL.createObjectURL(new Blob([calendar], { type: "text/calendar" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "exit-receipt.ics";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="result-column" aria-labelledby="deadline-title">
      <WorkflowRibbon analysis={analysis} />

      {analysis.status === "partial" && (
        <div className="partial-banner" role="status">
          <AlertIcon kind="info" />
          <div>
            <strong>Partial, by design</strong>
            <span>Unknown facts were not guessed.</span>
          </div>
        </div>
      )}

      <section className={`deadline-hero deadline-${analysis.deadline.status}`}>
        <div className="deadline-intro">
          <p className="eyebrow">{statusCopy(analysis.deadline.status)}</p>
          <h1 id="deadline-title">
            {primaryDate ? (
              <>
                <span>{primaryDate.month}</span> {primaryDate.day}
              </>
            ) : (
              "NOT ENOUGH DATA"
            )}
          </h1>
          {primaryDate ? (
            <p className="deadline-time">
              {primaryDate.weekday}
              {primaryDate.time ? ` · ${primaryDate.time} JST` : " · TIME NOT FOUND"}
            </p>
          ) : (
            <p className="deadline-time">NO DEADLINE WAS INVENTED</p>
          )}
        </div>
        <div className="deadline-context">
          <p className="safety-line">Buy if you want. Know when to act.</p>
          <dl>
            <div>
              <dt>Contract date</dt>
              <dd>{contractDate ? `${contractDate.month} ${contractDate.day}` : "Not found"}</dd>
            </div>
            <div>
              <dt>Required action</dt>
              <dd>{trace?.action || "Confirm the missing cancellation path"}</dd>
            </div>
          </dl>
          {analysis.deadline.adjustments.map((adjustment) => (
            <p className="safety-adjustment" key={adjustment}>
              <AlertIcon /> {adjustment}
            </p>
          ))}
          {analysis.deadline.missingInputs.length > 0 && (
            <div className="needed-inputs">
              <b>Needed for more precision</b>
              <ul>
                {analysis.deadline.missingInputs.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          )}
        </div>
      </section>

      <EngineFlow analysis={analysis} />

      <SponsorAudit analysis={analysis} />

      <section className="action-trace" aria-labelledby="trace-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Exit trace</p>
            <h2 id="trace-title">Clause → action → deadline → proof</h2>
          </div>
          <span className="trace-note">
            {analysis.graphTrace.source === "neo4j" ? "NEO4J VERIFIED" : "LOCAL GRAPH"}
          </span>
        </div>
        <div className="trace-grid">
          <article>
            <span>01 · CLAUSE</span>
            {clause ? (
              <blockquote lang="ja">“{clause.originalJapanese}”</blockquote>
            ) : (
              <p>Exact source clause not found.</p>
            )}
          </article>
          <article>
            <span>02 · ACTION</span>
            <p>{trace?.action || "Confirm the cancellation route"}</p>
          </article>
          <article>
            <span>03 · DEADLINE</span>
            <p>{trace?.deadline || "Cannot calculate yet"}</p>
          </article>
          <article>
            <span>04 · PROOF</span>
            <ul>
              {(trace?.proofToKeep || ["Keep a dated record of your attempt"]).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        </div>
      </section>

      <section className="receipt-actions" aria-label="Exit receipt actions">
        <div>
          <p className="eyebrow">Safety guard, not a checkout blocker</p>
          <h2>Create the receipt, then continue buying.</h2>
          <p>
            The demo downloads a private calendar reminder. A production checkout can hand you back to the merchant immediately after.
          </p>
        </div>
        <div className="receipt-buttons">
          <button
            className="primary-button"
            type="button"
            onClick={downloadReceipt}
            disabled={!analysis.deadline.reachableDeadlineAt}
          >
            Create exit receipt &amp; continue <ArrowIcon />
          </button>
          {!analysis.deadline.reachableDeadlineAt && (
            <small>Available only when an exact reachable time is supported.</small>
          )}
          <button className="text-button" type="button" onClick={onReset}>
            Scan another checkout
          </button>
        </div>
      </section>

      <details className="report-details">
        <summary>
          <span>Secondary: minimum cost exposure</span>
          <span>
            {analysis.minimumCommitmentYen !== null
              ? yen.format(analysis.minimumCommitmentYen)
              : "Not found"}
          </span>
        </summary>
        <div className="cost-summary">
          <div>
            <span>Advertised</span>
            <strong>
              {analysis.advertisedPriceYen !== null
                ? yen.format(analysis.advertisedPriceYen)
                : "Not found"}
            </strong>
          </div>
          <div>
            <span>Minimum commitment</span>
            <strong>
              {analysis.minimumCommitmentYen !== null
                ? yen.format(analysis.minimumCommitmentYen)
                : "Not found"}
            </strong>
          </div>
          <div>
            <span>Multiple</span>
            <strong>
              {analysis.advertisedPriceMultiplier !== null
                ? `${analysis.advertisedPriceMultiplier.toFixed(1)}×`
                : "Not found"}
            </strong>
          </div>
        </div>
        <PaymentLadder analysis={analysis} />
      </details>

      <details className="report-details">
        <summary>
          <span>All Japanese source evidence</span>
          <span>{analysis.evidence.length} excerpts</span>
        </summary>
        <EvidenceList analysis={analysis} />
      </details>

      <p className="legal-note">
        This tool performs source-backed calendar arithmetic. It does not decide legal effect, merchant compliance, or whether you should buy.
      </p>
    </section>
  );
}

export function ExitCostApp({ liveAnalysisEnabled }: ExitCostAppProps) {
  const [screen, setScreen] = useState<Screen>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [analysis, setAnalysis] = useState<SponsorCheckoutAnalysis | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [workflowEvents, setWorkflowEvents] = useState<StageStreamEvent[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const releaseObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => releaseObjectUrl, [releaseObjectUrl]);

  const reset = useCallback(() => {
    releaseObjectUrl();
    setScreen("idle");
    setFile(null);
    setFileName("");
    setPreviewUrl("");
    setAnalysis(null);
    setErrorMessage("");
    setWorkflowEvents([]);
    if (inputRef.current) inputRef.current.value = "";
  }, [releaseObjectUrl]);

  const selectFile = useCallback(
    (candidate: File) => {
      if (!ACCEPTED_TYPES.includes(candidate.type)) {
        setErrorMessage("Only JPEG, PNG, and WebP screenshots are supported.");
        setScreen("error");
        return;
      }
      if (candidate.size > MAX_FILE_BYTES) {
        setErrorMessage("Compress the screenshot to 3 MB or smaller.");
        setScreen("error");
        return;
      }

      releaseObjectUrl();
      const url = URL.createObjectURL(candidate);
      objectUrlRef.current = url;
      setFile(candidate);
      setFileName(candidate.name);
      setPreviewUrl(url);
      setAnalysis(null);
      setErrorMessage("");
      setScreen("preview");
    },
    [releaseObjectUrl],
  );

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const candidate = event.target.files?.[0];
    if (candidate) selectFile(candidate);
  };

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    const candidate = event.dataTransfer.files[0];
    if (candidate) selectFile(candidate);
  };

  const onUploadKeyDown = (event: KeyboardEvent<HTMLLabelElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      inputRef.current?.click();
    }
  };

  const showSample = useCallback(() => {
    releaseObjectUrl();
    setFile(null);
    setFileName("verified-composite-checkout.svg");
    setPreviewUrl("/samples/checkout.svg");
    setErrorMessage("");
    window.setTimeout(() => {
      setAnalysis(SAMPLE_SPONSOR_ANALYSIS);
      setScreen("result");
    }, 80);
  }, [releaseObjectUrl]);

  const analyze = async () => {
    if (!file || !liveAnalysisEnabled) return;
    setScreen("analyzing");
    setWorkflowEvents([]);

    try {
      const formData = new FormData();
      formData.append("image", file);
      const response = await fetch("/api/analyze", { method: "POST", body: formData });
      const parsed = await readSponsorStream(response, (event) => {
        setWorkflowEvents((current) => [
          ...current.filter(
            (candidate) =>
              candidate.stage !== event.stage || candidate.status !== event.status,
          ),
          event,
        ]);
      });

      setAnalysis(parsed);
      setScreen(
        parsed.classification === "post_purchase_document" ||
          parsed.classification === "unsupported"
          ? "unsupported"
          : "result",
      );
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Analysis failed. Please retry.");
      setScreen("error");
    }
  };

  const liveStatus =
    screen === "analyzing"
      ? workflowEvents.at(-1)?.summary || "Starting the Sponsor AI workflow"
      : screen === "result"
        ? `Analysis complete. ${statusCopy(analysis?.deadline.status || "needs_input")}.`
        : "";

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Skip to main content</a>
      <AppHeader liveAnalysisEnabled={liveAnalysisEnabled} />
      <div className="sr-only" aria-live="polite">{liveStatus}</div>

      {screen === "idle" ? (
        <main id="main" className="landing">
          <section className="hero-copy">
            <p className="eyebrow">Pre-purchase cancellation deadline engine</p>
            <h1>Know the last safe moment before you pay.</h1>
            <p className="japanese-tagline" lang="ja">買う前に、解約できる最後の時刻を。</p>
            <p className="hero-description">
              EXIT RECEIPT turns Japanese cancellation clauses into the last time you can actually reach the required channel—before the order button.
            </p>
            <div className="hero-sequence" aria-label="Product workflow">
              <span>OPENAI READ</span><i>→</i><span>QDRANT MATCH</span><i>→</i>
              <span>SHISA VERIFY</span><i>→</i><span>JST CALCULATE</span><i>→</i>
              <strong>NEO4J TRACE</strong>
            </div>
            <p className="hero-safety">Not “don’t buy.” Buy with the exit guard already attached.</p>
          </section>

          <section
            className={`upload-panel ${dragging ? "dragging" : ""}`}
            onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <UploadMark />
            <h2 className="upload-title">Drop the final checkout screen</h2>
            <p className="upload-formats">JAPANESE · JPEG / PNG / WEBP · MAX 3 MB</p>
            <input
              ref={inputRef}
              id="checkout-image"
              className="file-input"
              type="file"
              accept={ACCEPTED_TYPES.join(",")}
              onChange={onFileChange}
            />
            <label
              className="primary-button"
              htmlFor="checkout-image"
              tabIndex={0}
              onKeyDown={onUploadKeyDown}
            >
              Choose screenshot <ArrowIcon />
            </label>
            <button className="sample-button" type="button" onClick={showSample}>
              Try the SEP 18 sample <span>→</span>
            </button>
            <p className="privacy-line"><span>✓</span> TRANSIENT ANALYSIS · NEO4J TRACE DELETED AFTER READ</p>
            {!liveAnalysisEnabled && (
              <div className="mode-notice"><AlertIcon kind="info" />Live upload needs an API key. The full verified sample works now.</div>
            )}
          </section>
        </main>
      ) : (
        <main id="main" className="workspace">
          {screen === "result" && analysis ? (
            <>
              <SourcePanel previewUrl={previewUrl} fileName={fileName} />
              <AnalysisReport analysis={analysis} onReset={reset} />
            </>
          ) : screen === "analyzing" ? (
            <>
              <SourcePanel previewUrl={previewUrl} fileName={fileName} analyzing />
              <ProgressPanel events={workflowEvents} />
            </>
          ) : screen === "unsupported" ? (
            <>
              <SourcePanel previewUrl={previewUrl} fileName={fileName} />
              <section className="state-panel">
                <div className="state-mark"><AlertIcon kind="info" /></div>
                <p className="eyebrow">Outside the pre-purchase moment</p>
                <h1>
                  {analysis?.classification === "post_purchase_document"
                    ? "This purchase already happened."
                    : "This is not a final checkout screen."}
                </h1>
                <p>EXIT RECEIPT intervenes immediately before payment, while a safety deadline can still travel with the purchase.</p>
                <button className="primary-button button-dark" type="button" onClick={reset}>
                  Choose another image <ArrowIcon />
                </button>
              </section>
            </>
          ) : screen === "error" ? (
            <>
              <aside className="source-panel empty-source" aria-hidden="true"><span>NO VALID SOURCE</span></aside>
              <section className="state-panel" role="alert">
                <div className="state-mark"><AlertIcon /></div>
                <p className="eyebrow">Analysis unavailable</p>
                <h1>We did not produce a deadline.</h1>
                <p>{errorMessage}</p>
                <p className="state-safety">No partial dates or prices are shown after a validation failure.</p>
                <div className="state-actions">
                  <button className="primary-button button-dark" type="button" onClick={showSample}>
                    Try verified sample <ArrowIcon />
                  </button>
                  <button className="text-button" type="button" onClick={reset}>Start over</button>
                </div>
              </section>
            </>
          ) : (
            <>
              <SourcePanel previewUrl={previewUrl} fileName={fileName} />
              <section className="preview-panel">
                <p className="eyebrow">Final checkout detected</p>
                <h1>Calculate the exit before pressing order.</h1>
                <p>OpenAI extracts, Qdrant retrieves precedents, Shisa checks nuance, deterministic JST code calculates, and Neo4j traces every handoff.</p>
                <dl className="preview-checks">
                  <div><dt>File</dt><dd>{fileName}</dd></div>
                  <div><dt>Privacy</dt><dd>Image to OpenAI · text-only Sponsor checks · graph deleted after read</dd></div>
                  <div><dt>Live AI</dt><dd>{liveAnalysisEnabled ? "Ready" : "Not configured"}</dd></div>
                </dl>
                <button className="primary-button button-dark" type="button" onClick={analyze} disabled={!liveAnalysisEnabled}>
                  Calculate exit moment <ArrowIcon />
                </button>
                {!liveAnalysisEnabled && (
                  <div className="inline-alert"><AlertIcon kind="info" /><p>Live analysis is disabled without an API key. Use the fixed sample for the complete flow.</p></div>
                )}
                <button className="text-button" type="button" onClick={reset}>Choose another image</button>
              </section>
            </>
          )}
        </main>
      )}

      <footer className="site-footer">
        <span>EXIT RECEIPT / 買う前に出口を添付する</span>
        <span>SOURCE-BACKED · NOT LEGAL ADVICE</span>
      </footer>
    </div>
  );
}
