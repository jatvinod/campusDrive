import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate } from '../api';
import { STAGE_BY_ID } from '../stages';

function passRate(passed, evaluated) {
  if (!evaluated) return '—';
  return `${Math.round((passed / evaluated) * 100)}%`;
}

function roleForRound(round) {
  if (round === 'GD') return 'GD moderator';
  if (round === 'L1') return 'L1 interviewer';
  if (round === 'L2') return 'L2 interviewer';
  if (round === 'MANAGERIAL') return 'Managerial interviewer';
  if (round === 'HR') return 'HR';
  return STAGE_BY_ID[round]?.label || round;
}

export default function Reports() {
  const [drives, setDrives] = useState([]);
  const [driveId, setDriveId] = useState(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [roundFilter, setRoundFilter] = useState('ALL');

  function loadDrives() {
    return api('/api/drives').then((data) => {
      const list = data.drives || [];
      setDrives(list);
      setDriveId((current) => {
        if (list.some((item) => item.id === current)) return current;
        const richest = [...list].sort((a, b) => (b.dashboard?.stats?.registered || 0) - (a.dashboard?.stats?.registered || 0))[0];
        return richest?.id ?? list[0]?.id ?? null;
      });
    }).catch((err) => setError(err.message));
  }

  function loadReport(id) {
    if (!id) return Promise.resolve();
    return api(`/api/drives/${id}/reports`)
      .then((data) => {
        setReport(data);
        setError('');
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    loadDrives();
  }, []);

  useEffect(() => {
    if (!driveId) return undefined;
    loadReport(driveId);
    const timer = window.setInterval(() => loadReport(driveId), 8000);
    return () => window.clearInterval(timer);
  }, [driveId]);

  useEffect(() => {
    setBranchFilter('ALL');
    setRoundFilter('ALL');
  }, [driveId]);

  const branches = useMemo(
    () => (report?.byBranch || []).map((row) => row.branch),
    [report],
  );

  const rounds = useMemo(
    () => (report?.byRound || []).map((row) => row.stage),
    [report],
  );

  const evaluators = useMemo(() => {
    const list = report?.byEvaluator || [];
    if (roundFilter === 'ALL') return list;
    return list.filter((row) => row.round === roundFilter);
  }, [report, roundFilter]);

  const branchRows = useMemo(() => {
    const list = report?.byBranch || [];
    if (branchFilter === 'ALL') return list;
    return list.filter((row) => row.branch === branchFilter);
  }, [report, branchFilter]);

  const drive = report?.drive;
  const overview = report?.overview || {
    registered: 0, selected: 0, rejected: 0, onHold: 0, inProcess: 0,
  };

  return (
    <>
      <header className="dash-top">
        <div className="dash-top-left">
          <p className="dash-kicker">Campus recruitment portal</p>
          <h1>Reports & Analytics</h1>
          <p className="dash-sub">
            {drive?.collegeName || 'Pick a drive'}
            {drive ? ` · ${formatDate(drive.visitDate)}${drive.venue ? ` · ${drive.venue}` : ''}` : ''}
          </p>
        </div>
        <div className="dash-top-right">
          {drives.length > 0 && (
            <label className="drive-pick">
              <span className="sr-only">Drive</span>
              <select
                aria-label="College drive"
                value={driveId ?? ''}
                onChange={(event) => setDriveId(Number(event.target.value))}
              >
                {drives.map((item) => (
                  <option key={item.id} value={item.id}>{item.collegeName}</option>
                ))}
              </select>
            </label>
          )}
          {driveId && <Link className="button" to={`/drives/${driveId}`}>Open desk</Link>}
        </div>
      </header>

      <main className="dash-main stack">
        {error && <p className="banner">{error}</p>}
        {!driveId && <p className="muted">No drive yet. Set one up from the dashboard.</p>}

        {report && (
          <>
            <section className="stat-grid">
              <article className="stat-card">
                <div>
                  <span>Registered</span>
                  <strong>{overview.registered}</strong>
                  <em className="stat-delta">Full roster</em>
                </div>
              </article>
              <article className="stat-card">
                <div>
                  <span>In process</span>
                  <strong>{overview.inProcess}</strong>
                  <em className="stat-delta up">{overview.onHold} on hold</em>
                </div>
              </article>
              <article className="stat-card">
                <div>
                  <span>Selected</span>
                  <strong>{overview.selected}</strong>
                  <em className="stat-delta up">Offers</em>
                </div>
              </article>
              <article className="stat-card">
                <div>
                  <span>Rejected</span>
                  <strong>{overview.rejected}</strong>
                  <em className="stat-delta">Stopped</em>
                </div>
              </article>
            </section>

            <section className="card live-card">
              <div className="section-head">
                <h2>Round conversion</h2>
                <span className="ops-summary">How many cleared each stage</span>
              </div>
              <div className="table-wrap">
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th>Round</th>
                      <th>Eligible</th>
                      <th>Evaluated</th>
                      <th>Passed</th>
                      <th>Failed</th>
                      <th>On hold</th>
                      <th>Pending</th>
                      <th>Pass rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(report.byRound || []).map((row) => (
                      <tr key={row.stage}>
                        <td><strong>{STAGE_BY_ID[row.stage]?.label || row.stage}</strong></td>
                        <td>{row.eligible}</td>
                        <td>{row.evaluated}</td>
                        <td><span className="pill good">{row.passed}</span></td>
                        <td><span className="pill bad">{row.failed}</span></td>
                        <td><span className="pill hold">{row.hold}</span></td>
                        <td>{row.pending}</td>
                        <td>{passRate(row.passed, row.evaluated)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="dash-split report-split">
              <section className="card live-card">
                <div className="section-head">
                  <h2>By branch</h2>
                  <label className="drive-pick">
                    <span className="sr-only">Branch</span>
                    <select
                      aria-label="Filter branch"
                      value={branchFilter}
                      onChange={(event) => setBranchFilter(event.target.value)}
                    >
                      <option value="ALL">All branches</option>
                      {branches.map((branch) => (
                        <option key={branch} value={branch}>{branch}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {branchRows.length === 0 ? (
                  <p className="muted">No branch data yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Branch</th>
                          <th>Registered</th>
                          <th>In process</th>
                          <th>Selected</th>
                          <th>Rejected</th>
                          {(report.byRound || []).map((row) => (
                            <th key={row.stage}>{STAGE_BY_ID[row.stage]?.short || row.stage} pass</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {branchRows.map((row) => (
                          <tr key={row.branch}>
                            <td><strong>{row.branch}</strong></td>
                            <td>{row.registered}</td>
                            <td>{row.inProcess}</td>
                            <td><span className="pill good">{row.selected}</span></td>
                            <td><span className="pill bad">{row.rejected}</span></td>
                            {(report.byRound || []).map((round) => (
                              <td key={round.stage}>{row.rounds?.[round.stage]?.passed || 0}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="card live-card">
                <div className="section-head">
                  <h2>By GD group</h2>
                  <span className="ops-summary">{report.byGroup?.length || 0} groups</span>
                </div>
                {(report.byGroup || []).length === 0 ? (
                  <p className="muted">No GD groups yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="ops-table">
                      <thead>
                        <tr>
                          <th>Group</th>
                          <th>Moderator</th>
                          <th>Members</th>
                          <th>Passed</th>
                          <th>Failed</th>
                          <th>Hold</th>
                          <th>Waiting</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.byGroup.map((row) => (
                          <tr key={row.id}>
                            <td><strong>{row.letter}</strong></td>
                            <td>{row.moderator}</td>
                            <td>{row.members}</td>
                            <td><span className="pill good">{row.passed}</span></td>
                            <td><span className="pill bad">{row.failed}</span></td>
                            <td><span className="pill hold">{row.hold}</span></td>
                            <td>{row.waiting}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            <section className="card live-card">
              <div className="section-head">
                <h2>By evaluator</h2>
                <label className="drive-pick">
                  <span className="sr-only">Round</span>
                  <select
                    aria-label="Filter evaluator round"
                    value={roundFilter}
                    onChange={(event) => setRoundFilter(event.target.value)}
                  >
                    <option value="ALL">All rounds</option>
                    {rounds.map((round) => (
                      <option key={round} value={round}>{STAGE_BY_ID[round]?.label || round}</option>
                    ))}
                  </select>
                </label>
              </div>
              {evaluators.length === 0 ? (
                <p className="muted">No evaluator results yet.</p>
              ) : (
                <div className="table-wrap">
                  <table className="ops-table">
                    <thead>
                      <tr>
                        <th>Evaluator</th>
                        <th>Role</th>
                        <th>Round</th>
                        <th>Evaluated</th>
                        <th>Passed</th>
                        <th>Failed</th>
                        <th>On hold</th>
                        <th>Pass rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {evaluators.map((row) => (
                        <tr key={`${row.round}-${row.name}`}>
                          <td><strong>{row.name}</strong></td>
                          <td>{roleForRound(row.round)}</td>
                          <td>{STAGE_BY_ID[row.round]?.short || row.round}</td>
                          <td>{row.evaluated}</td>
                          <td><span className="pill good">{row.passed}</span></td>
                          <td><span className="pill bad">{row.failed}</span></td>
                          <td><span className="pill hold">{row.hold}</span></td>
                          <td>{passRate(row.passed, row.evaluated)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}
