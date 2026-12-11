import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, formatDate, formatDuration } from '../api';
import MarksPicker, { MarksReadout } from '../components/MarksPicker';
import {
  DECISION_LABEL,
  STAGE_BY_ID,
  decisionLabel,
  decisionsFor,
  formatMarksLine,
  marksFromEvaluation,
  usesInterviewMarks,
  validateInterviewMarks,
} from '../stages';

function DeskPage({ embedded, kicker, title, subtitle, countLabel, children }) {
  if (embedded) {
    return (
      <>
        <header className="dash-top">
          <div className="dash-top-left">
            <p className="dash-kicker">{kicker}</p>
            <h1>{title}</h1>
            {subtitle}
          </div>
          {countLabel && (
            <div className="dash-top-right">
              <span className="muted">{countLabel}</span>
            </div>
          )}
        </header>
        <main className="dash-main stack">{children}</main>
      </>
    );
  }
  return (
    <>
      <header className="topbar">
        <div className="topbar-title">
          <strong>{kicker}</strong>
          <span>{title}</span>
        </div>
        {countLabel && <span className="muted">{countLabel}</span>}
      </header>
      <main className="wrap stack">
        <div>
          <p className="eyebrow">{kicker}</p>
          <h1>{title}</h1>
          {subtitle}
        </div>
        {children}
      </main>
    </>
  );
}

function gdResult(student) {
  return student.evaluations.find((item) => item.stage === 'GD');
}

function sectionOf(student) {
  const result = gdResult(student);
  if (result?.decision === 'CLEARED') return 'cleared';
  if (result) return 'not-cleared';
  if (student.call === 'ABSENT') return 'absent';
  if (student.call === 'IN') return 'duty';
  return 'remaining';
}

const SECTIONS = [
  { id: 'duty', title: 'Current duty', tone: 'cleared' },
  { id: 'remaining', title: 'Remaining', tone: 'remaining' },
  { id: 'cleared', title: 'Cleared', tone: 'cleared' },
  { id: 'not-cleared', title: 'Not cleared', tone: 'stopped' },
  { id: 'absent', title: 'Absent', tone: 'stopped' },
];

export default function Moderator({ embedded = false }) {
  const { token } = useParams();
  const [desk, setDesk] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('remaining');
  const [openId, setOpenId] = useState(null);

  function load() {
    return api(`/api/public/moderators/${token}`).then(setDesk).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [token]);

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const next = { duty: [], remaining: [], cleared: [], 'not-cleared': [], absent: [] };
    for (const student of desk?.students || []) {
      const matches = !needle
        || student.fullName.toLowerCase().includes(needle)
        || student.regNo.toLowerCase().includes(needle);
      if (matches) next[sectionOf(student)].push(student);
    }
    return next;
  }, [desk, query]);

  if (!desk) {
    const loadingBody = error ? <p className="banner">{error}</p> : <p className="muted">Loading your group…</p>;
    return embedded
      ? <main className="dash-main">{loadingBody}</main>
      : <main className="wrap">{loadingBody}</main>;
  }

  if (desk.moderator.round && desk.moderator.round !== 'GD') {
    return <InterviewDesk desk={desk} token={token} load={load} error={error} embedded={embedded} />;
  }

  const totals = Object.fromEntries(SECTIONS.map((item) => [
    item.id,
    desk.students.filter((student) => sectionOf(student) === item.id).length,
  ]));
  const visible = grouped[section];
  const current = SECTIONS.find((item) => item.id === section);

  return (
    <DeskPage
      embedded={embedded}
      kicker="Group discussion"
      title={desk.moderator.name}
      countLabel={`${desk.students.length} students`}
      subtitle={(
        <p className={embedded ? 'dash-sub' : 'meta'}>
          {embedded ? (
            <>
              {desk.drive.collegeName}
              {desk.drive.visitDate ? ` · ${formatDate(desk.drive.visitDate)}` : ''}
              {desk.drive.venue ? ` · ${desk.drive.venue}` : ''}
            </>
          ) : (
            <>
              <span>{desk.drive.collegeName}</span>
              <span>{formatDate(desk.drive.visitDate)}</span>
              {desk.drive.venue && <span>{desk.drive.venue}</span>}
            </>
          )}
        </p>
      )}
    >
      <div className={`desk-sticky${embedded ? ' is-embedded' : ''}`}>
        <div className="segments" role="tablist">
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              className={section === item.id ? `stage on ${item.tone}` : `stage ${item.tone}`}
              onClick={() => { setSection(item.id); setOpenId(null); }}
            >
              <span>{item.title}</span>
              <strong>{totals[item.id]}</strong>
            </button>
          ))}
        </div>
        <label className="search">
          <span>Find in {current.title.toLowerCase()}</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or registration number" />
        </label>
      </div>
      {visible.length === 0 ? (
        <p className="muted">
          {section === 'duty'
            ? 'The duty room is empty. Mark the next students In from Remaining.'
            : `No students in ${current.title.toLowerCase()}.`}
        </p>
      ) : (
        <ul className="roster">
          {visible.map((student) => (
            <RosterRow
              key={student.id}
              student={student}
              token={token}
              open={openId === student.id}
              mode={section}
              onToggle={() => setOpenId(openId === student.id ? null : student.id)}
              onDone={async () => { setOpenId(null); await load(); }}
            />
          ))}
        </ul>
      )}
    </DeskPage>
  );
}

function interviewSection(student, stage) {
  const result = student.evaluations.find((item) => item.stage === stage);
  if (result?.decision === 'CLEARED' || result?.decision === 'SELECTED') return 'recommended';
  if (result?.decision === 'NOT_CLEARED') return 'not-recommended';
  if (result?.decision === 'ON_HOLD') return 'cannot-say';
  if (student.claimedBy) return 'waiting';
  if (student.claimedByMe || student.call === 'IN') return 'in-interview';
  return 'waiting';
}

const INTERVIEW_SECTIONS = [
  { id: 'in-interview', title: 'In interview', tone: 'cleared' },
  { id: 'waiting', title: 'Waiting', tone: 'remaining' },
  { id: 'recommended', title: 'Recommended', tone: 'cleared' },
  { id: 'not-recommended', title: 'Not recommended', tone: 'stopped' },
  { id: 'cannot-say', title: 'Cannot say', tone: 'stopped' },
];

function formatWhen(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return formatDate(String(iso).slice(0, 10));
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function decisionTone(decision) {
  if (decision === 'SELECTED' || decision === 'CLEARED') return 'good';
  if (decision === 'NOT_CLEARED') return 'bad';
  if (decision === 'ON_HOLD') return 'hold';
  return '';
}

function roleLabelFor(stage) {
  if (stage === 'GD') return 'GD moderator';
  if (stage === 'L1') return 'L1 interviewer';
  if (stage === 'L2') return 'L2 interviewer';
  if (stage === 'MANAGERIAL') return 'Managerial interviewer';
  if (stage === 'HR') return 'HR';
  return 'Evaluator';
}

function takenByLabel(stage, name) {
  if (!name) return '';
  if (stage === 'GD') return `GD taken by ${name}`;
  if (stage === 'L1') return `L1 taken by ${name}`;
  if (stage === 'L2') return `L2 taken by ${name}`;
  if (stage === 'MANAGERIAL') return `Managerial taken by ${name}`;
  if (stage === 'HR') return `HR taken by ${name}`;
  return `${roleLabelFor(stage)} · ${name}`;
}

function PriorReviewsTimeline({ student, priorStages }) {
  const stages = priorStages || [];
  if (stages.length === 0) return null;
  const byStage = Object.fromEntries((student.priorReviews || student.evaluations || [])
    .filter((item) => stages.includes(item.stage))
    .map((item) => [item.stage, item]));

  return (
    <section className="desk-prior">
      <div className="section-head">
        <h3>Earlier rounds</h3>
        <span className="ops-summary">Scores, results, and reviews so far</span>
      </div>
      <ol className="cand-timeline">
        {stages.map((stageId) => {
          const stage = STAGE_BY_ID[stageId];
          const evaluation = byStage[stageId];
          let state = 'ahead';
          if (evaluation?.decision === 'NOT_CLEARED') state = 'stop';
          else if (evaluation?.decision === 'ON_HOLD') state = 'hold';
          else if (evaluation) state = 'done';

          return (
            <li key={stageId} className={`cand-tl-item ${state}`}>
              <span className="cand-tl-dot" aria-hidden="true" />
              <div className="cand-tl-body">
                <div className="cand-tl-head">
                  <div>
                    <strong>{stage?.label || stageId}</strong>
                    <span className="cand-tl-stage">{stage?.short || stageId}</span>
                  </div>
                  {evaluation ? (
                    <span className={`pill ${decisionTone(evaluation.decision)}`}>
                      {decisionLabel(evaluation.decision, stageId)}
                    </span>
                  ) : (
                    <span className="pill">No result</span>
                  )}
                </div>
                {evaluation ? (
                  <div className="cand-tl-review">
                    <p className="cand-tl-role">
                      {takenByLabel(stageId, evaluation.panelist) || roleLabelFor(stageId)}
                    </p>
                    <p className="cand-tl-meta">
                      {[
                        evaluation.panelist ? `${roleLabelFor(stageId)} · ${evaluation.panelist}` : null,
                        evaluation.groupName ? `Group · ${evaluation.groupName}` : null,
                        evaluation.durationSeconds != null
                          ? `Interview time · ${formatDuration(evaluation.durationSeconds)}`
                          : null,
                        formatWhen(evaluation.at),
                      ].filter(Boolean).join(' · ')}
                    </p>
                    {evaluation.marks ? (
                      <MarksReadout marks={evaluation.marks} score={evaluation.score} />
                    ) : evaluation.score ? (
                      <p className="cand-tl-meta">Score · {evaluation.score}/10</p>
                    ) : null}
                    {evaluation.notes ? (
                      <blockquote className="cand-tl-notes">
                        <span>Review</span>
                        {evaluation.notes}
                      </blockquote>
                    ) : (
                      <p className="muted">No written review for this round.</p>
                    )}
                  </div>
                ) : (
                  <p className="muted">No prior mark recorded for this round.</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function InterviewDesk({ desk, token, load, error, embedded = false }) {
  const round = STAGE_BY_ID[desk.moderator.round];
  const stage = desk.moderator.round;
  const [section, setSection] = useState('waiting');
  const [openId, setOpenId] = useState(null);
  const [query, setQuery] = useState('');
  const process = desk.drive.process || [];
  const priorStages = desk.priorStages
    || process.slice(0, Math.max(0, process.indexOf(stage)));

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const next = { 'in-interview': [], waiting: [], recommended: [], 'not-recommended': [], 'cannot-say': [] };
    for (const student of desk.students || []) {
      const matches = !needle
        || student.fullName.toLowerCase().includes(needle)
        || student.regNo.toLowerCase().includes(needle);
      if (matches) next[interviewSection(student, stage)].push(student);
    }
    return next;
  }, [desk, query, stage]);

  const totals = Object.fromEntries(INTERVIEW_SECTIONS.map((item) => [item.id, grouped[item.id].length]));
  const visible = grouped[section];
  const current = INTERVIEW_SECTIONS.find((item) => item.id === section);
  const priorSummary = priorStages.map((id) => STAGE_BY_ID[id]?.short || id).join(' + ');
  const sharedPool = Boolean(desk.sharedPool);

  return (
    <DeskPage
      embedded={embedded}
      kicker={round?.label || stage}
      title={desk.moderator.name}
      countLabel={`${desk.students.length} candidates`}
      subtitle={(
        <p className={embedded ? 'dash-sub' : 'meta'}>
          {embedded ? (
            <>
              {desk.drive.collegeName}
              {desk.drive.visitDate ? ` · ${formatDate(desk.drive.visitDate)}` : ''}
              {desk.drive.venue ? ` · ${desk.drive.venue}` : ''}
              {desk.moderator.team ? ` · Team · ${desk.moderator.team}` : ''}
              {priorSummary ? ` · Sees ${priorSummary} history` : ''}
              {sharedPool ? ' · Shared pool — call in to claim a candidate' : ''}
            </>
          ) : (
            <>
              <span>{desk.drive.collegeName}</span>
              <span>{formatDate(desk.drive.visitDate)}</span>
              {desk.drive.venue && <span>{desk.drive.venue}</span>}
              {desk.moderator.team && <span>Team · {desk.moderator.team}</span>}
              {priorSummary && <span>Sees {priorSummary} history</span>}
              {sharedPool && <span>Shared pool — call in to claim</span>}
            </>
          )}
        </p>
      )}
    >
      {error && <p className="banner">{error}</p>}
      <div className={`desk-sticky${embedded ? ' is-embedded' : ''}`}>
        <div className="segments" role="tablist">
          {INTERVIEW_SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              className={section === item.id ? `stage on ${item.tone}` : `stage ${item.tone}`}
              onClick={() => { setSection(item.id); setOpenId(null); }}
            >
              <span>{item.title}</span>
              <strong>{totals[item.id]}</strong>
            </button>
          ))}
        </div>
        <label className="search">
          <span>Find in {current.title.toLowerCase()}</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or registration number" />
        </label>
      </div>
      {visible.length === 0 ? (
        <p className="muted">
          {section === 'in-interview'
            ? 'No interview in progress. Call the next candidate from Waiting.'
            : `No candidates in ${current.title.toLowerCase()}.`}
        </p>
      ) : (
        <ul className="roster">
          {visible.map((student) => (
            <InterviewRow
              key={student.id}
              student={student}
              token={token}
              stage={stage}
              process={process}
              priorStages={priorStages}
              open={openId === student.id}
              mode={section}
              onToggle={() => setOpenId(openId === student.id ? null : student.id)}
              onDone={async () => { setOpenId(null); await load(); }}
            />
          ))}
        </ul>
      )}
    </DeskPage>
  );
}

function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function InterviewTimer({ startedAt }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return undefined;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [startedAt]);
  if (!startedAt) return null;
  const elapsed = now - new Date(startedAt).getTime();
  return (
    <div className="interview-timer" aria-live="polite">
      <span>Elapsed</span>
      <strong>{formatElapsed(Number.isFinite(elapsed) ? elapsed : 0)}</strong>
    </div>
  );
}

function InterviewRow({ student, token, stage, process, priorStages, open, onToggle, onDone, mode }) {
  const result = student.evaluations.find((item) => item.stage === stage);
  const needsMarks = usesInterviewMarks(stage);
  const [score, setScore] = useState(result?.score ? String(result.score) : '');
  const [marks, setMarks] = useState(() => marksFromEvaluation(result));
  const [notes, setNotes] = useState(result?.notes || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const choices = decisionsFor(stage, process);
  const canMark = mode === 'in-interview' || mode === 'cannot-say';
  const showTimer = (stage === 'L1' || stage === 'L2') && mode === 'in-interview';
  const timerRunning = Boolean(student.interviewStartedAt);
  const holdHasTime = result?.decision === 'ON_HOLD' && result?.durationSeconds != null;
  const interviewStarted = timerRunning || (mode === 'cannot-say' && holdHasTime);
  const canSubmitResult = canMark && (!showTimer || interviewStarted || mode === 'cannot-say');
  const claimedByOther = Boolean(student.claimedBy);
  const gdPreview = (student.priorReviews || student.evaluations || []).find((item) => item.stage === 'GD');

  async function setCall(status, extras = {}) {
    setBusy(true);
    setError('');
    try {
      await api(`/api/public/moderators/${token}/students/${student.id}/call`, {
        method: 'POST',
        body: { status, ...extras },
      });
      await onDone();
    } catch (err) {
      if (!open) onToggle();
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function choose(decision) {
    setBusy(true);
    setError('');
    try {
      if (showTimer && !interviewStarted) {
        if (!open) onToggle();
        throw new Error('Start the interview before marking a result');
      }
      if (needsMarks) {
        const invalid = validateInterviewMarks(marks);
        if (invalid) {
          if (!open) onToggle();
          throw new Error(invalid);
        }
      }
      await api(`/api/public/moderators/${token}/students/${student.id}/decision`, {
        method: 'POST',
        body: needsMarks
          ? { decision, marks, notes }
          : { decision, score, notes },
      });
      await onDone();
    } catch (err) {
      if (!open) onToggle();
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const resultMarksLine = formatMarksLine(result?.marks, result?.score);
  const resultDuration = result?.durationSeconds != null
    ? `Interview time · ${formatDuration(result.durationSeconds)}`
    : '';

  return (
    <li className="roster-item">
      {showTimer && timerRunning && <InterviewTimer startedAt={student.interviewStartedAt} />}
      <div className="roster-line">
        <span className="serial">{student.serial}</span>
        <button type="button" className="roster-toggle" aria-expanded={open} onClick={onToggle}>
          <strong>{student.fullName}</strong>
          <span className="roster-side">
            {gdPreview && (
              <span className={`badge ${decisionTone(gdPreview.decision)}`}>
                GD {decisionLabel(gdPreview.decision, 'GD')}
                {gdPreview.score ? ` ${gdPreview.score}/10` : ''}
              </span>
            )}
            {claimedByOther && (
              <span className="badge hold">With {student.claimedBy}</span>
            )}
            {mode === 'in-interview' && !timerRunning && showTimer && (
              <span className="badge hold">Not started</span>
            )}
            {result?.decision === 'ON_HOLD' && <span className="badge hold">Cannot say</span>}
            <span>{student.regNo}</span>
          </span>
        </button>
        {mode === 'waiting' && (
          <span className="roster-actions">
            {claimedByOther ? (
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => {
                  if (!open) onToggle();
                  setError(`This candidate is already picked by ${student.claimedBy}. Choose someone else.`);
                }}
              >
                Already taken
              </button>
            ) : (
              <button type="button" className="primary" disabled={busy} onClick={() => setCall('IN')}>Call in</button>
            )}
          </span>
        )}
        {mode === 'in-interview' && (
          <span className="roster-actions">
            {showTimer && !timerRunning && (
              <button type="button" className="primary" disabled={busy} onClick={() => setCall('IN', { start: true })}>Start interview</button>
            )}
            <button type="button" className="quiet" disabled={busy} onClick={() => setCall('')}>Back to waiting</button>
          </span>
        )}
      </div>
      {(canMark || open || result) && (
        <div className="roster-body">
          {(open || canMark) && (
            <>
              {open && (
                <p className="muted">{[student.branch, student.year, student.roleApplied, student.phone].filter(Boolean).join(' · ') || 'No other details'}</p>
              )}
              <PriorReviewsTimeline student={student} priorStages={priorStages} />
            </>
          )}
          {result && result.decision !== 'ON_HOLD' && (
            <p>
              {decisionLabel(result.decision, stage)}
              {resultMarksLine ? ` · ${resultMarksLine}` : ''}
              {resultDuration ? ` · ${resultDuration}` : ''}
              {result.notes ? ` · ${result.notes}` : ''}
            </p>
          )}
          {result?.marks && <MarksReadout marks={result.marks} score={result.score} />}
          {canMark && showTimer && !interviewStarted && (
            <p className="banner">Call the candidate in, then tap Start interview before you can mark a result.</p>
          )}
          {canSubmitResult && needsMarks && (
            <>
              <MarksPicker
                marks={marks}
                onChange={setMarks}
                notes={notes}
                onNotesChange={setNotes}
                disabled={busy}
              />
              <div className="decision-dock">
                <p className="marks-hint">Tap a result after all four scores are set.</p>
                <div className="decision-dock-actions">
                  {choices.map((decision) => (
                    <button
                      key={decision.id}
                      type="button"
                      className={`decision-btn ${decision.tone}`}
                      disabled={busy}
                      onClick={() => choose(decision.id)}
                    >
                      {decision.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          {canSubmitResult && !needsMarks && (
            <div className="stack">
              <div className="score-rail single-score" role="group" aria-label="Score out of 10">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`score-pip${Number(score) === value ? ' on' : ''}`}
                    aria-pressed={Number(score) === value}
                    disabled={busy}
                    onClick={() => setScore(String(value))}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <div className="decision-dock-actions">
                {choices.map((decision) => (
                  <button key={decision.id} type="button" className={`decision-btn ${decision.tone}`} disabled={busy} onClick={() => choose(decision.id)}>
                    {decision.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && <p className="banner">{error}</p>}
        </div>
      )}
    </li>
  );
}

function RosterRow({ student, token, open, onToggle, onDone, mode }) {
  const result = gdResult(student);
  const [score, setScore] = useState(result?.score ? String(result.score) : '');
  const [notes, setNotes] = useState(result?.notes || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canMark = mode === 'duty' || (!result && mode !== 'remaining' && mode !== 'absent') || result?.decision === 'ON_HOLD';

  async function setCall(status) {
    setBusy(true);
    setError('');
    try {
      await api(`/api/public/moderators/${token}/students/${student.id}/call`, {
        method: 'POST',
        body: { status },
      });
      await onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function choose(decision) {
    setBusy(true);
    setError('');
    try {
      await api(`/api/public/moderators/${token}/students/${student.id}/decision`, {
        method: 'POST',
        body: { decision, score, notes },
      });
      await onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="roster-item">
      <div className="roster-line">
        <span className="serial">{student.serial}</span>
        <button type="button" className="roster-toggle" aria-expanded={open} onClick={onToggle}>
          <strong>{student.fullName}</strong>
          <span className="roster-side">
            {result?.decision === 'ON_HOLD' && <span className="badge hold">On hold</span>}
            <span>{student.regNo}</span>
          </span>
        </button>
        {mode === 'remaining' && (
          <span className="roster-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => setCall('IN')}>In</button>
            <button type="button" disabled={busy} onClick={() => setCall('ABSENT')}>Absent</button>
          </span>
        )}
        {mode === 'duty' && (
          <span className="roster-actions">
            <button type="button" className="good" disabled={busy} onClick={() => choose('CLEARED')}>Cleared</button>
            <button type="button" className="bad" disabled={busy} onClick={() => choose('NOT_CLEARED')}>Not cleared</button>
            <button type="button" className="hold" disabled={busy} onClick={() => choose('ON_HOLD')}>Hold</button>
            <button type="button" className="quiet" disabled={busy} onClick={() => setCall('')}>Out</button>
          </span>
        )}
        {mode === 'absent' && (
          <span className="roster-actions">
            <button type="button" disabled={busy} onClick={() => setCall('')}>Back to list</button>
          </span>
        )}
      </div>
      {open && (
        <div className="roster-body">
          <p className="muted">{[student.branch, student.year, student.roleApplied, student.phone].filter(Boolean).join(' · ') || 'No other details'}</p>
          {result && result.decision !== 'ON_HOLD' && (
            <p>{DECISION_LABEL[result.decision]}{result.score ? ` · ${result.score}/10` : ''}{result.notes ? ` · ${result.notes}` : ''}</p>
          )}
          {canMark && (
            <>
              <div className="form-grid">
                <label>
                  <span>Score, 1 to 10</span>
                  <input inputMode="numeric" value={score} onChange={(event) => setScore(event.target.value)} placeholder="Optional" />
                </label>
                <label>
                  <span>Notes</span>
                  <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional" />
                </label>
              </div>
              <div className="row">
                {decisionsFor('GD').map((decision) => (
                  <button key={decision.id} type="button" className={decision.tone} disabled={busy} onClick={() => choose(decision.id)}>
                    {decision.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {error && <p className="banner">{error}</p>}
        </div>
      )}
    </li>
  );
}
