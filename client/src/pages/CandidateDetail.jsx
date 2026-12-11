import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, formatDate, formatDuration } from '../api';
import { MarksReadout } from '../components/MarksPicker';
import { STAGE_BY_ID, decisionLabel } from '../stages';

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

function statusInfo(student) {
  const round = STAGE_BY_ID[student.waitingAt]?.short || student.waitingAt || '—';
  if (student.outcome === 'SELECTED') {
    return { tone: 'good', label: 'Selected', detail: 'Offer closed' };
  }
  if (student.outcome === 'REJECTED') {
    return { tone: 'bad', label: 'Rejected', detail: `Stopped at ${round}` };
  }
  if (student.outcome === 'ON_HOLD') {
    return { tone: 'hold', label: 'On hold', detail: `Holding at ${round}` };
  }
  if (student.call === 'IN') {
    return { tone: 'hold', label: 'In progress', detail: `Live in ${round}` };
  }
  return { tone: '', label: 'Waiting', detail: `Queued for ${round}` };
}

function roleLabelFor(stage) {
  if (stage === 'GD') return 'GD moderator';
  if (stage === 'L1') return 'L1 interviewer';
  if (stage === 'L2') return 'L2 interviewer';
  if (stage === 'MANAGERIAL') return 'Managerial interviewer';
  if (stage === 'HR') return 'HR';
  if (stage === 'WRITTEN') return 'Written examiner';
  if (stage === 'MACHINE') return 'Machine examiner';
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

function assignedFor(stage, detail) {
  if (stage === 'GD') return detail.group?.moderator || '';
  const hit = (detail.assignments || []).find((item) => item.stage === stage);
  return hit?.panelistName || '';
}

export default function CandidateDetail() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');

  function load() {
    return api(`/api/students/${studentId}`)
      .then(setDetail)
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 5000);
    return () => window.clearInterval(timer);
  }, [studentId]);

  if (!detail && !error) {
    return <main className="dash-main"><p className="muted">Loading…</p></main>;
  }

  if (error && !detail) {
    return (
      <main className="dash-main stack">
        <p className="banner">{error}</p>
        <Link className="button" to="/candidates">Back to candidates</Link>
      </main>
    );
  }

  const { drive, student } = detail;
  const status = statusInfo(student);
  const byStage = Object.fromEntries((student.evaluations || []).map((item) => [item.stage, item]));
  const process = drive.process || [];

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Candidate timeline</p>
          <h1>{student.fullName}</h1>
          <p className="dash-sub">
            {student.regNo}
            {student.branch ? ` · ${student.branch}` : ''}
            {student.year ? ` · ${student.year}` : ''}
            {student.roleApplied ? ` · ${student.roleApplied}` : ''}
          </p>
        </div>
        <div className="dash-top-right">
          <button type="button" className="button" onClick={() => navigate('/candidates')}>Back</button>
          <Link className="button" to={`/drives/${drive.id}?stage=${student.waitingAt || 'SETUP'}`}>
            Open round
          </Link>
        </div>
      </header>

      <main className="dash-main stack">
        {error && <p className="banner">{error}</p>}

        <section className="stat-grid cand-stat-grid">
          <article className="stat-card">
            <div>
              <span>Current status</span>
              <strong className="cand-status-strong">
                <span className={`pill ${status.tone}`}>{status.label}</span>
              </strong>
              <em className="stat-delta">{status.detail}</em>
            </div>
          </article>
          <article className="stat-card">
            <div>
              <span>College drive</span>
              <strong className="cand-drive-name">{drive.collegeName}</strong>
              <em className="stat-delta">{formatDate(drive.visitDate)}{drive.venue ? ` · ${drive.venue}` : ''}</em>
            </div>
          </article>
          <article className="stat-card">
            <div>
              <span>Contact</span>
              <strong className="cand-drive-name">{student.phone || '—'}</strong>
              <em className="stat-delta">{student.email || 'No email'}</em>
            </div>
          </article>
          <article className="stat-card">
            <div>
              <span>GD group</span>
              <strong className="cand-drive-name">{detail.group?.name || '—'}</strong>
              <em className="stat-delta">{detail.group?.moderator ? `Moderator · ${detail.group.moderator}` : 'Not assigned'}</em>
            </div>
          </article>
        </section>

        <section className="card timeline-card">
          <div className="section-head">
            <h2>Drive timeline</h2>
            <span className="ops-summary">Reviews and results from each round</span>
          </div>

          <ol className="cand-timeline">
            <li className="cand-tl-item done">
              <span className="cand-tl-dot" aria-hidden="true" />
              <div className="cand-tl-body">
                <div className="cand-tl-head">
                  <strong>Registered</strong>
                  <span className="pill good">Joined</span>
                </div>
                <p className="muted">{formatWhen(student.createdAt)}</p>
                {student.note && <p className="cand-tl-notes">Desk note: {student.note}</p>}
              </div>
            </li>

            {process.map((stageId) => {
              const stage = STAGE_BY_ID[stageId];
              const evaluation = byStage[stageId];
              const assigned = assignedFor(stageId, detail);
              const isCurrent = student.waitingAt === stageId && student.outcome !== 'SELECTED' && student.outcome !== 'REJECTED';
              const isFuture = !evaluation && !isCurrent
                && process.indexOf(stageId) > process.indexOf(student.waitingAt || process[0]);
              let state = 'ahead';
              if (evaluation?.decision === 'NOT_CLEARED') state = 'stop';
              else if (evaluation?.decision === 'ON_HOLD') state = 'hold';
              else if (evaluation) state = 'done';
              else if (isCurrent) state = 'now';
              else if (isFuture) state = 'ahead';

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
                      ) : isCurrent ? (
                        <span className={`pill ${student.call === 'IN' ? 'hold' : ''}`}>
                          {student.call === 'IN' ? 'In progress' : 'Current round'}
                        </span>
                      ) : (
                        <span className="pill">Upcoming</span>
                      )}
                    </div>

                    {evaluation ? (
                      <div className="cand-tl-review">
                        <p className="cand-tl-role">
                          {takenByLabel(stageId, evaluation.panelist || assigned) || roleLabelFor(stageId)}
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
                      <div className="cand-tl-review">
                        {assigned && (
                          <p className="cand-tl-role">{takenByLabel(stageId, assigned)}</p>
                        )}
                        <p className="muted">
                          {isCurrent
                            ? (assigned
                              ? `${roleLabelFor(stageId)} desk is open. Waiting for their mark.`
                              : 'At this round. Evaluation not marked yet.')
                            : (assigned
                              ? `Queued for this ${roleLabelFor(stageId).toLowerCase()}.`
                              : 'Not reached yet.')}
                        </p>
                        {isCurrent && student.call === 'IN' && student.callStartedAt && (
                          <p className="cand-tl-meta">Interview started · {formatWhen(student.callStartedAt)}</p>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}

            {student.outcome === 'SELECTED' && (
              <li className="cand-tl-item done">
                <span className="cand-tl-dot" aria-hidden="true" />
                <div className="cand-tl-body">
                  <div className="cand-tl-head">
                    <strong>Selected</strong>
                    <span className="pill good">Offer</span>
                  </div>
                  <p className="muted">Candidate completed the drive successfully.</p>
                </div>
              </li>
            )}
          </ol>
        </section>
      </main>
    </>
  );
}
