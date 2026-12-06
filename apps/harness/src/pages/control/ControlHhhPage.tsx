import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { TRADE_IDS, tradeLabel } from "@h3-trust/schema";
import { api, type HhhDeskJob, type LocalSourceSummary } from "../../api";
import { StatusChip } from "../../components/Badges";
import { useAuth } from "../../auth/AuthContext";
import { useCanInteract } from "../../hooks/useCanInteract";
import { InterestApplicationsPanel } from "./InterestApplicationsPanel";

const LIST_EXAMPLE = `kind,name,town,postcode,website
ov,Ondernemersvereniging Bollenstreek,Lisse,2161,https://www.ov-bollenstreek.nl
sport,FC Lisse,Lisse,2161,https://www.fclisse.nl`;

const STAGE_RAIL = [
  { id: "lookup", label: "Stored" },
  { id: "find", label: "Find" },
  { id: "check", label: "Check" },
  { id: "gate", label: "Local mention" },
  { id: "done", label: "Result" },
] as const;

function tone(status: HhhDeskJob["status"]): "done" | "active" | "waiting" {
  if (status === "ready") return "done";
  if (status === "failed" || status === "deep_search") return "waiting";
  return "active";
}

function isDeepSearch(job: HhhDeskJob): boolean {
  return job.deepSearch === true || job.status === "deep_search";
}

function deepPlace(job: HhhDeskJob): string {
  const bits = [job.postcode4, job.gemeente].filter(Boolean);
  return bits.length > 0 ? bits.join(" · ") : job.place || "Plaats niet meegegeven";
}

function placeOf(job: HhhDeskJob): string {
  const bits = [job.place, job.postcode4, job.gemeente].filter(Boolean);
  return bits.length > 0 ? bits.join(" · ") : "Place not stored yet";
}

function railIndex(job: HhhDeskJob): number {
  if (job.status === "ready" || job.stage === "done" || job.stage === "store") return 4;
  if (job.stage === "gate" || job.stage === "assess") return 3;
  if (job.stage === "check" || job.stage === "category") return 2;
  if (job.stage === "find" || job.stage === "search" || job.stage === "recheck") return 1;
  return 0;
}

function liveJob(job: HhhDeskJob): boolean {
  return job.status === "queued" || job.status === "running";
}

function isRecommend(job: HhhDeskJob): boolean {
  return job.recommend === true;
}

const REASON_LABEL: Record<string, string> = {
  lead_host: "Lead-site",
  fake_local: "Lijkt geen lokaal bedrijf",
  trade_mismatch: "Vak komt niet overeen",
  national_phone: "Alleen 085/088 of een servicenummer",
  office_rental: "Kantoorverhuur of virtueel kantoor",
  site_unreachable: "Site niet te lezen",
  name_missing: "Naam niet teruggevonden",
  mixed_phone: "085/088 en een direct nummer",
  phone_unread: "Nummer niet te lezen",
  office_uncertain: "Adres onzeker",
  no_local_page: "Geen lokale pagina",
  invalid_website: "Website ongeldig",
  business_unit: "Bedrijfsunit",
  mobile_phone: "06-nummer",
  domain_young: "Jong domein",
  domain_age_unknown: "Domeinleeftijd onbekend",
  platform_host: "Platformsite",
  place_in_identity: "Plaats in de sitenaam",
  handmatig_goedgekeurd: "Handmatig goedgekeurd",
};

const PHONE_LABEL: Record<string, string> = {
  geographic: "Geografisch nummer",
  mobile: "06",
  national: "085/088",
  mixed: "085/088 en een direct nummer",
  none: "Nummer niet gelezen",
};

const PLACE_LABEL: Record<string, string> = {
  office_rental: "Kantoorverhuur",
  business_unit: "Bedrijfsunit",
  uncertain: "Adres onzeker",
  none: "Geen bijzonder adres",
};

function reasonLabel(code: string): string {
  return REASON_LABEL[code] ?? code;
}

export function ControlHhhPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { needsLogin } = useCanInteract();
  const [jobs, setJobs] = useState<HhhDeskJob[]>([]);
  const [sources, setSources] = useState<LocalSourceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [postcode4, setPostcode4] = useState("");
  const [gemeente, setGemeente] = useState("");
  const [tradeId, setTradeId] = useState<string>(TRADE_IDS[0] ?? "handyman");
  const [jobText, setJobText] = useState("");
  const [requestId, setRequestId] = useState("");
  const [saving, setSaving] = useState(false);
  const [csv, setCsv] = useState("");
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [drivingId, setDrivingId] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [desk, setDesk] = useState<"shortlist" | "aanbevolen">("shortlist");
  const [actingId, setActingId] = useState<string | null>(null);
  const driveRef = useRef(false);

  async function load() {
    try {
      const [jobsRes, sourceRes] = await Promise.all([
        api.listHhhShortlistJobs(),
        api.getLocalSources(),
      ]);
      setJobs(jobsRes.jobs);
      setSources(sourceRes);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load shortlist jobs");
    } finally {
      setLoading(false);
    }
  }

  async function drive(jobId: string) {
    if (driveRef.current) return;
    driveRef.current = true;
    setDrivingId(jobId);
    setOpenId(jobId);
    try {
      for (let step = 0; step < 24; step += 1) {
        const res = await api.stepHhhShortlist(jobId);
        setJobs((current) => current.map((job) => (job.id === res.job.id ? res.job : job)));
        if (
          res.job.status === "ready" ||
          res.job.status === "failed" ||
          res.job.status === "no_results" ||
          res.job.status === "deep_search"
        ) {
          break;
        }
        if (!res.continued) await new Promise((resolve) => window.setTimeout(resolve, 3000));
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the shortlist");
    } finally {
      driveRef.current = false;
      setDrivingId(null);
    }
  }

  useEffect(() => {
    if (authLoading || needsLogin || !isAdmin) {
      setLoading(false);
      return;
    }
    void load();
  }, [authLoading, needsLogin, isAdmin]);

  const live = jobs.some(liveJob);
  useEffect(() => {
    if (!live || !isAdmin || driveRef.current) return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [live, isAdmin]);

  useEffect(() => {
    if (authLoading || needsLogin || !isAdmin) return;
    const timer = window.setInterval(() => void load(), 12000);
    return () => window.clearInterval(timer);
  }, [authLoading, needsLogin, isAdmin]);

  async function onAbortLive() {
    if (!isAdmin || stopping) return;
    setStopping(true);
    setError(null);
    try {
      const res = await api.abortLiveHhhShortlistJobs();
      setImportNote(`Stopped ${res.aborted} live job(s).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop jobs");
    } finally {
      setStopping(false);
    }
  }

  async function onDeleteRecent() {
    if (!isAdmin || stopping) return;
    if (
      !window.confirm(
        "Delete the 40 most recent HHH shortlist jobs? Live ones are stopped first.",
      )
    ) {
      return;
    }
    setStopping(true);
    setError(null);
    try {
      const res = await api.deleteRecentHhhShortlistJobs(40);
      setImportNote(`Deleted ${res.deleted} recent job(s).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete jobs");
    } finally {
      setStopping(false);
    }
  }

  async function onStart(e: FormEvent) {
    e.preventDefault();
    if (!isAdmin || saving) return;
    const code = postcode4.trim();
    const town = gemeente.trim();
    if (!code && !town) {
      setError("Enter a 4-digit postcode or a gemeente.");
      return;
    }
    if (code && !/^\d{4}$/.test(code)) {
      setError("Postcode must be exactly four digits.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const started = await api.startHhhShortlist({
        requestId: requestId.trim() || `desk-${crypto.randomUUID()}`,
        ...(code ? { postcode4: code } : {}),
        ...(town ? { gemeente: town } : {}),
        tradeId,
        ...(jobText.trim() ? { jobText: jobText.trim() } : {}),
      });
      setRequestId("");
      setJobText("");
      await load();
      void drive(started.jobId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the shortlist");
    } finally {
      setSaving(false);
    }
  }

  async function onImport(e: FormEvent) {
    e.preventDefault();
    if (!csv.trim() || importing) return;
    setImporting(true);
    setImportNote(null);
    setError(null);
    try {
      const res = await api.importLocalSources(csv);
      setImportNote(`Saved ${res.imported} organisations. Skipped ${res.skipped} rows. Placing them on the map next.`);
      setCsv("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import the list");
    } finally {
      setImporting(false);
    }
  }

  async function onRecommend(jobId: string, action: "approve" | "reject") {
    if (!isAdmin || actingId) return;
    setActingId(jobId);
    setError(null);
    try {
      const res =
        action === "approve"
          ? await api.approveHhhRecommend(jobId)
          : await api.rejectHhhRecommend(jobId);
      setJobs((current) => current.map((job) => (job.id === res.job.id ? res.job : job)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the recommendation");
    } finally {
      setActingId(null);
    }
  }

  const recommendations = jobs.filter(isRecommend);
  const openRecommendations = recommendations.filter(
    (job) => job.review !== "goedgekeurd" && job.review !== "afgekeurd",
  );
  const closedRecommendations = recommendations.filter(
    (job) => job.review === "goedgekeurd" || job.review === "afgekeurd",
  );

  return (
    <div>
      <header className="control-hero">
        <p className="control-eyebrow">Mission Control</p>
        <h1>HandyHouseHelp</h1>
        <p className="muted">
          Incoming company shortlists from handyhousehelp.ai, and a desk to start
          the same request by hand.{" "}
          <Link to="/control">Back to countries</Link>
        </p>
        {isAdmin ? (
          <div className="row" style={{ marginTop: "0.85rem", gap: "0.5rem" }}>
            <button
              className="btn secondary small"
              type="button"
              disabled={stopping || !live}
              onClick={() => void onAbortLive()}
            >
              {stopping ? "Stopping…" : "Stop live jobs"}
            </button>
            <button
              className="btn secondary small"
              type="button"
              disabled={stopping}
              onClick={() => void onDeleteRecent()}
            >
              Delete recent jobs
            </button>
          </div>
        ) : null}
        {importNote ? <p className="muted">{importNote}</p> : null}
      </header>

      {needsLogin ? <div className="error">Sign in to open Mission Control.</div> : null}
      {!needsLogin && !authLoading && !isAdmin ? (
        <div className="error">Admin access is required to see partner shortlists.</div>
      ) : null}
      {error ? <div className="error">{error}</div> : null}

      {isAdmin ? <InterestApplicationsPanel enabled={isAdmin} /> : null}

      {isAdmin ? (
        <section className="panel control-start">
          <h2>Local lists</h2>
          <p className="hint">
            Upload ondernemersverenigingen and sport clubs. These are organisation
            websites, not the painting companies themselves. The search still runs
            without them. With them, a firm named on a nearby list is preferred.
          </p>
          <p className="muted">
            {sources
              ? `${sources.ov} ondernemersverenigingen · ${sources.sport} sport clubs · ${sources.located} placed on the map · ${sources.pending} still waiting for a location`
              : "Loading lists…"}
          </p>
          <form className="form-stack" onSubmit={(e) => void onImport(e)}>
            <label>
              CSV file
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then(setCsv);
                }}
              />
            </label>
            <label>
              Or paste the CSV
              <textarea
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
                rows={6}
                placeholder={LIST_EXAMPLE}
              />
            </label>
            <pre className="muted" style={{ margin: 0, whiteSpace: "pre-wrap" }}>
              {LIST_EXAMPLE}
            </pre>
            <p className="hint">
              Columns: kind, name, town, postcode, website. kind is ov or sport.
              postcode is four digits. website is the organisation’s own site.
            </p>
            <button className="btn" type="submit" disabled={importing || !csv.trim()}>
              {importing ? "Uploading…" : "Upload lists"}
            </button>
          </form>
          {importNote ? <p>{importNote}</p> : null}
        </section>
      ) : null}

      {isAdmin ? (
        <div className="control-tabs" role="tablist">
          <button
            className={desk === "shortlist" ? "control-tab active" : "control-tab"}
            type="button"
            role="tab"
            aria-selected={desk === "shortlist"}
            onClick={() => setDesk("shortlist")}
          >
            Shortlist
          </button>
          <button
            className={desk === "aanbevolen" ? "control-tab active" : "control-tab"}
            type="button"
            role="tab"
            aria-selected={desk === "aanbevolen"}
            onClick={() => setDesk("aanbevolen")}
          >
            Aanbevolen
            {openRecommendations.length > 0 ? ` (${openRecommendations.length})` : ""}
          </button>
        </div>
      ) : null}

      {isAdmin && desk === "shortlist" ? (
        <section className="panel control-start">
          <h2>Start a shortlist</h2>
          <p className="hint">
            Same fields HandyHouseHelp sends: a 4-digit postcode or a gemeente, a
            trade, and the job in plain words. No street address. Status and the
            companies open on the request below.
          </p>
          <form className="form-stack" onSubmit={(e) => void onStart(e)}>
            <label>
              Postcode (4 digits)
              <input
                value={postcode4}
                onChange={(e) => setPostcode4(e.target.value)}
                inputMode="numeric"
                maxLength={4}
                placeholder="2161"
              />
            </label>
            <label>
              Gemeente
              <input
                value={gemeente}
                onChange={(e) => setGemeente(e.target.value)}
                placeholder="Lisse"
              />
            </label>
            <label>
              Trade
              <select value={tradeId} onChange={(e) => setTradeId(e.target.value)}>
                {TRADE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {tradeLabel(id)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              What the resident needs
              <textarea
                value={jobText}
                onChange={(e) => setJobText(e.target.value)}
                maxLength={400}
                rows={3}
                placeholder="Schilderen kozijnen voor en achter, begane grond en 1e verdieping"
              />
            </label>
            <label>
              Request id (optional)
              <input
                value={requestId}
                onChange={(e) => setRequestId(e.target.value)}
                maxLength={120}
                placeholder="Left blank, a desk id is created"
              />
            </label>
            <button className="btn" type="submit" disabled={saving}>
              {saving ? "Starting…" : "Start shortlist"}
            </button>
          </form>
        </section>
      ) : null}

      {isAdmin && desk === "shortlist" ? (
        <section className="panel" style={{ marginTop: "1.25rem" }}>
          <h2>Handmatige zoektocht</h2>
          <p className="hint">
            HandyHouseHelp vraagt dit als de bewoner 0 bedrijven kreeg. Er start geen
            automatische zoekactie. De klus, het vak en de plaats staan hier.
          </p>
          {jobs.filter(isDeepSearch).length === 0 ? (
            <p className="muted">Nog geen handmatige zoekopdracht.</p>
          ) : (
            jobs.filter(isDeepSearch).map((job) => (
              <article key={job.id} className="mission-card">
                <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
                  <StatusChip label="Handmatig" tone="waiting" />
                  <StatusChip label={tradeLabel(job.tradeId)} tone="active" />
                </div>
                <h3 style={{ margin: "0.6rem 0 0.2rem" }}>
                  {tradeLabel(job.tradeId)} · {deepPlace(job)}
                </h3>
                <p className="muted" style={{ margin: 0 }}>
                  {job.requestId}
                  {job.updatedAt ? ` · ${new Date(job.updatedAt).toLocaleString()}` : ""}
                </p>
                {job.jobText ? <p style={{ margin: "0.45rem 0 0" }}>{job.jobText}</p> : null}
              </article>
            ))
          )}
        </section>
      ) : null}

      {isAdmin && desk === "aanbevolen" ? (
        <section className="panel" style={{ marginTop: "1.25rem" }}>
          <h2>Aanbevolen</h2>
          <p className="hint">
            Afkeur en twijfel blijven hier. Goedkeuren stuurt het bedrijf naar HandyHouseHelp.
            Definitief afkeuren stuurt niets.
          </p>
          {loading ? <p className="muted">Laden…</p> : null}
          {!loading && recommendations.length === 0 ? (
            <div className="empty">Nog geen aanbevelingen.</div>
          ) : null}
          {openRecommendations.map((job) => {
            const busy = actingId === job.id;
            const open = job.review !== "afgekeurd" && job.status === "ready" && job.verdict;
            return (
              <article key={job.id} className="mission-card">
                <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
                  <StatusChip
                    label={job.verdict === "afkeur" ? "Afkeur" : job.verdict === "twijfel" ? "Twijfel" : job.status}
                    tone={job.verdict === "afkeur" ? "waiting" : "active"}
                  />
                  <StatusChip label={tradeLabel(job.tradeId)} />
                </div>
                <h3 style={{ margin: "0.6rem 0 0.2rem" }}>
                  {job.companyName || "Bedrijf"} · {placeOf(job)}
                </h3>
                <p className="muted" style={{ margin: 0 }}>
                  {job.requestId}
                  {job.updatedAt ? ` · ${new Date(job.updatedAt).toLocaleString()}` : ""}
                </p>
                <p style={{ margin: "0.45rem 0 0" }}>
                  {job.website ? (
                    <a href={job.website} target="_blank" rel="noreferrer">
                      {job.website}
                    </a>
                  ) : (
                    "Geen website"
                  )}
                  {job.phone ? ` · ${job.phone}` : ""}
                  {job.phoneClass ? ` · ${PHONE_LABEL[job.phoneClass] ?? job.phoneClass}` : ""}
                </p>
                <p className="muted" style={{ margin: "0.35rem 0 0" }}>
                  {PLACE_LABEL[job.establishment ?? ""] ?? "Adres niet gelezen"}
                  {" · "}
                  {job.localPage ? `Lokale pagina: ${job.localPage}` : "Geen lokale pagina"}
                </p>
                {(job.withheld.length > 0 || (job.notes ?? []).length > 0) ? (
                  <p style={{ margin: "0.45rem 0 0" }}>
                    {[...job.withheld, ...(job.notes ?? [])].map(reasonLabel).join(" · ")}
                  </p>
                ) : null}
                {job.lastError ? <div className="error">{job.lastError}</div> : null}
                {liveJob(job) ? <p className="muted">Controle loopt.</p> : null}
                {open ? (
                  <div className="row" style={{ gap: "0.5rem", marginTop: "0.75rem" }}>
                    <button
                      className="btn"
                      type="button"
                      disabled={busy}
                      onClick={() => void onRecommend(job.id, "approve")}
                    >
                      {busy ? "Bezig…" : "Goedkeuren"}
                    </button>
                    <button
                      className="btn secondary"
                      type="button"
                      disabled={busy}
                      onClick={() => void onRecommend(job.id, "reject")}
                    >
                      Definitief afkeuren
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
          {closedRecommendations.length > 0 ? (
            <>
              <h3 style={{ margin: "1.2rem 0 0.4rem" }}>Afgehandeld</h3>
              {closedRecommendations.map((job) => (
                <article key={job.id} className="mission-card">
                  <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
                    <StatusChip
                      label={job.review === "goedgekeurd" ? "Goed" : "Afgekeurd"}
                      tone={job.review === "goedgekeurd" ? "done" : "waiting"}
                    />
                    {job.review === "goedgekeurd" ? (
                      <StatusChip
                        label={job.hhhNotifiedAt ? "Doorgestuurd" : "Nog niet afgeleverd"}
                        tone={job.hhhNotifiedAt ? "done" : "waiting"}
                      />
                    ) : null}
                  </div>
                  <h3 style={{ margin: "0.6rem 0 0.2rem" }}>
                    {job.companyName || "Bedrijf"} · {placeOf(job)}
                  </h3>
                  <p className="muted" style={{ margin: 0 }}>
                    {job.website || "Geen website"}
                    {job.phone ? ` · ${job.phone}` : ""}
                    {job.localPage ? ` · ${job.localPage}` : ""}
                  </p>
                  {job.hhhNotifyError ? <p className="error">{job.hhhNotifyError}</p> : null}
                  {job.review === "goedgekeurd" && !job.hhhNotifiedAt ? (
                    <button
                      className="btn secondary"
                      type="button"
                      style={{ marginTop: "0.75rem" }}
                      disabled={actingId === job.id}
                      onClick={() => void onRecommend(job.id, "approve")}
                    >
                      {actingId === job.id ? "Bezig…" : "Opnieuw sturen"}
                    </button>
                  ) : null}
                </article>
              ))}
            </>
          ) : null}
        </section>
      ) : null}

      {isAdmin && desk === "shortlist" ? (
        <section className="panel" style={{ marginTop: "1.25rem" }}>
          <h2>Requests</h2>
          {loading ? <p className="muted">Loading requests…</p> : null}
          {!loading && jobs.filter((job) => !isDeepSearch(job) && !isRecommend(job)).length === 0 ? (
            <div className="empty">No shortlist requests yet.</div>
          ) : null}
          {jobs.filter((job) => !isDeepSearch(job) && !isRecommend(job)).map((job) => {
            const open = openId === job.id;
            const at = railIndex(job);
            const latest = job.progress[job.progress.length - 1];
            return (
              <article key={job.id} className="mission-card">
                <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
                  <StatusChip label={job.status} tone={tone(job.status)} />
                  {job.stage ? <StatusChip label={job.stage} /> : null}
                  {job.fromCache ? <StatusChip label="from cache" tone="done" /> : null}
                  {job.visitCount > 0 && job.stage === "assess" ? (
                    <StatusChip label={`${job.checked}/${job.visitCount} websites`} tone="active" />
                  ) : null}
                </div>
                <h3 style={{ margin: "0.6rem 0 0.2rem" }}>
                  {tradeLabel(job.tradeId)} · {placeOf(job)}
                </h3>
                <p className="muted" style={{ margin: 0 }}>
                  {job.requestId}
                  {job.updatedAt ? ` · ${new Date(job.updatedAt).toLocaleString()}` : ""}
                </p>
                {job.jobText ? <p style={{ margin: "0.45rem 0 0" }}>{job.jobText}</p> : null}
                <p style={{ margin: "0.45rem 0 0" }}>
                  {drivingId === job.id
                    ? "Updating… the live web search often takes half a minute."
                    : latest || (liveJob(job) ? "Waiting to start." : "No status notes yet.")}
                </p>
                <div className="place-stage-row" aria-label="Shortlist progress">
                  {STAGE_RAIL.map((stage, index) => (
                    <span
                      key={stage.id}
                      className={
                        job.status === "ready" || index < at ? "place-stage done" : "place-stage"
                      }
                    >
                      {stage.label}
                    </span>
                  ))}
                </div>
                <button
                  className="btn secondary"
                  type="button"
                  style={{ marginTop: "0.75rem" }}
                  onClick={() => {
                    setOpenId(open ? null : job.id);
                    if (!open && liveJob(job)) void drive(job.id);
                  }}
                >
                  {open ? "Hide status and result" : "Status and result"}
                </button>
                {open ? (
                  <div style={{ marginTop: "0.8rem" }}>
                    {job.lastError ? <div className="error">{job.lastError}</div> : null}
                    {job.progress.length > 0 ? (
                      <ol style={{ margin: "0.4rem 0 0", paddingLeft: "1.2rem" }}>
                        {job.progress.map((line, index) => (
                          <li key={`${job.id}-${index}`}>{line}</li>
                        ))}
                      </ol>
                    ) : (
                      <p className="muted">No updates yet. The first step looks up companies already on file.</p>
                    )}
                    {(job.foundFirms ?? []).length > 0 || (job.findSkips ?? []).length > 0 || job.findRaw ? (
                      <>
                        <h3 style={{ margin: "0.9rem 0 0.3rem" }}>Step 1 · search</h3>
                        {(job.foundFirms ?? []).length > 0 ? (
                          <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
                            {(job.foundFirms ?? []).map((firm) => (
                              <li key={`${firm.name}-${firm.website}`}>
                                {firm.website ? (
                                  <a href={firm.website} target="_blank" rel="noreferrer">
                                    {firm.name}
                                  </a>
                                ) : (
                                  firm.name
                                )}
                                <div className="muted">
                                  {[firm.address, firm.phone, firm.email, firm.website ? "" : "no website"]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="muted">The first search kept no company.</p>
                        )}
                        {(job.findSkips ?? []).length > 0 ? (
                          <p className="muted">Set aside: {(job.findSkips ?? []).join("; ")}</p>
                        ) : null}
                        {job.findRaw ? <p className="muted">Unparsed reply: {job.findRaw}</p> : null}
                      </>
                    ) : null}
                    {(job.checkedFirms ?? []).length > 0 ? (
                      <>
                        <h3 style={{ margin: "0.9rem 0 0.3rem" }}>Step 2 · local mention</h3>
                        <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
                          {(job.checkedFirms ?? []).map((firm) => (
                            <li key={`${firm.name}-check`}>
                              {firm.name}
                              <div className="muted">{firm.matchNote || "No club or association page."}</div>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    {job.companies.length > 0 ? (
                      <>
                        <h3 style={{ margin: "0.9rem 0 0.3rem" }}>Result</h3>
                        <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
                          {job.companies.map((company) => (
                            <li key={company.website}>
                              <a href={company.website} target="_blank" rel="noreferrer">
                                {company.name}
                              </a>{" "}
                              <span className="muted">
                                {company.status === "gevonden"
                                  ? `${company.status} · ${company.score} bronnen`
                                  : `${company.status} · ${company.score}`}
                              </span>
                              <div className="muted">{company.matchNote}</div>
                              {company.email ? (
                                <div className="muted">
                                  <a href={`mailto:${company.email}`}>{company.email}</a>
                                </div>
                              ) : company.contactUrl ? (
                                <div className="muted">
                                  <a href={company.contactUrl} target="_blank" rel="noreferrer">
                                    Contact page
                                  </a>
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : job.status === "ready" ? (
                      <p>No company was returned.</p>
                    ) : null}
                    {job.withheld.length > 0 ? (
                      <p className="muted" style={{ margin: "0.5rem 0 0" }}>
                        Not returned: {job.withheld.join("; ")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      ) : null}
    </div>
  );
}
