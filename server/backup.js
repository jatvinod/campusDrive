import fs from 'node:fs';
import path from 'node:path';
import { ROUND_LABEL } from './progress.js';

const DEFAULT_INTERVAL_MINUTES = 20;
const DEFAULT_KEEP = 36; // ~12 hours at 20-minute cadence

function backupDir() {
  return path.resolve(process.env.BACKUP_DIR || path.join('data', 'backups'));
}

function keepCount() {
  const value = Number(process.env.BACKUP_KEEP || DEFAULT_KEEP);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_KEEP;
}

function intervalMs() {
  const minutes = Number(process.env.BACKUP_INTERVAL_MINUTES || DEFAULT_INTERVAL_MINUTES);
  const safe = Number.isFinite(minutes) && minutes >= 1 ? minutes : DEFAULT_INTERVAL_MINUTES;
  return safe * 60 * 1000;
}

export function backupEnabled(store = null) {
  if (process.env.BACKUP_ENABLED === '0') return false;
  if (store && typeof store.isBackupScheduleOn === 'function') {
    return store.isBackupScheduleOn();
  }
  if (process.env.BACKUP_ENABLED === '1') return true;
  return false;
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function formatDigestText(digests, backupFile) {
  const when = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const chunks = [`*Campus Drive safety snapshot* — ${when} IST`];

  if (!digests.length) {
    chunks.push('_No active drive found._');
  }

  for (const digest of digests) {
    const o = digest.overview;
    chunks.push('');
    chunks.push(`*${digest.collegeName}* (${digest.visitDate})`);
    chunks.push(
      `Registered ${o.registered} · In process ${o.inProcess} · Selected *${o.selected}* · Rejected ${o.rejected} · Hold ${o.onHold}`,
    );
    if (digest.byRound?.length) {
      chunks.push(
        digest.byRound
          .map((row) => `${ROUND_LABEL[row.stage] || row.stage} cleared ${row.cleared}`)
          .join(' · '),
      );
    }
    if (digest.selected.length) {
      chunks.push('*Selected candidates*');
      const shown = digest.selected.slice(0, 80);
      for (const [index, person] of shown.entries()) {
        const branch = person.branch ? ` · ${person.branch}` : '';
        chunks.push(`${index + 1}. ${person.fullName} (${person.regNo})${branch}`);
      }
      if (digest.selected.length > shown.length) {
        chunks.push(`_…and ${digest.selected.length - shown.length} more_`);
      }
    } else {
      chunks.push('_No selected candidates yet._');
    }
  }

  if (backupFile) {
    chunks.push('');
    chunks.push(`Backup file: \`${path.basename(backupFile)}\``);
  }
  return chunks.join('\n');
}

async function postSlack(webhookUrl, text) {
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Slack webhook failed (${response.status}): ${body.slice(0, 200)}`);
  }
}

function pruneBackups(dir, keep) {
  const files = fs.readdirSync(dir)
    .filter((name) => /^campus-.*\.(sqlite|csv)$/.test(name))
    .map((name) => {
      const full = path.join(dir, name);
      return { name, full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  const sqlite = files.filter((file) => file.name.endsWith('.sqlite'));
  const csv = files.filter((file) => file.name.endsWith('.csv'));
  for (const group of [sqlite, csv]) {
    for (const file of group.slice(keep)) {
      fs.unlinkSync(file.full);
    }
  }
}

/**
 * Snapshot SQLite + CSV, prune old copies, optionally post Slack digest.
 * @param {typeof import('./db.js')} store
 */
export async function runSafetyNet(store, { forceSlack = false } = {}) {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const tag = stamp();

  const sqlitePath = store.createDatabaseBackup(path.join(dir, `campus-${tag}.sqlite`));
  const digests = store.safetyDigests();
  const csvPath = path.join(dir, `campus-${tag}.csv`);
  fs.writeFileSync(csvPath, store.safetyCsv(digests), 'utf8');
  pruneBackups(dir, keepCount());

  const webhook = store.getSlackWebhookUrl();
  let slack = { sent: false, skipped: true, error: null };
  if (webhook) {
    try {
      await postSlack(webhook, formatDigestText(digests, sqlitePath));
      slack = { sent: true, skipped: false, error: null };
    } catch (error) {
      slack = { sent: false, skipped: false, error: error.message || String(error) };
      console.error('[backup] Slack post failed:', slack.error);
    }
  } else if (forceSlack) {
    slack = { sent: false, skipped: true, error: 'No Slack webhook configured' };
  }

  const summary = {
    at: new Date().toISOString(),
    sqlitePath,
    csvPath,
    drives: digests.map((item) => ({
      collegeName: item.collegeName,
      selected: item.overview.selected,
      registered: item.overview.registered,
    })),
    slack,
  };
  console.log(
    `[backup] saved ${path.basename(sqlitePath)} · selected ${digests.reduce((n, d) => n + d.overview.selected, 0)} · slack ${slack.sent ? 'ok' : slack.skipped ? 'skipped' : 'failed'}`,
  );
  return summary;
}

export function startBackupScheduler(store) {
  const ms = intervalMs();
  const tick = () => {
    if (!backupEnabled(store)) return;
    runSafetyNet(store).catch((error) => {
      console.error('[backup] run failed:', error);
    });
  };
  console.log(`[backup] scheduler every ${Math.round(ms / 60000)} min → ${backupDir()} (enable in Settings)`);
  // First run shortly after boot so deploy health is not blocked.
  setTimeout(tick, 15_000);
  setInterval(tick, ms);
}
