# Deploying Campus Drive

Campus Drive runs at **https://campus.sanviitechmet.com** on the same Hostinger VPS as Sanvii CRM (`srv1728353.hstgr.cloud`). Every push to `main` by `jatvinod` is tested, built, and deployed by GitHub Actions.

## What happens on a push

Workflow: `.github/workflows/deploy.yml`

| When | What runs |
| --- | --- |
| Pull request | Test + production build only |
| Push to `main` by `jatvinod`, or **Run workflow** | Test, build, then deploy |

Deploy steps:

1. Upload `app.tar.gz` over SSH into `/home/deploy/incoming/<release>/`
2. Run `sudo /usr/local/sbin/campus-drive-deploy <release>` which installs deps, swaps the app, keeps SQLite `data/`, restarts `campus-drive`, and rolls back automatically if health check fails
3. Confirm `https://campus.sanviitechmet.com/api/login-hint` returns 200

## Layout on the server

| Path | Purpose |
| --- | --- |
| `/var/www/campus.sanviitechmet.com/app` | Live Node app (`server/`, `client/dist/`, `node_modules/`, `data/`) |
| `/opt/campus-drive/releases/` | Last 5 releases + deploy log |
| systemd `campus-drive` | `NODE_ENV=production PORT=4090 node server/index.js` |
| nginx `campus.sanviitechmet.com` | Proxies to port 4090 |

## One-time setup

### 1. DNS

In Hostinger DNS for `sanviitechmet.com`, add:

| Type | Name | Value |
| --- | --- | --- |
| A | `campus` | `187.127.177.16` |

### 2. Install on the VPS (as root)

From your Mac (your root/hPanel SSH key):

```bash
scp -r deploy/server root@crm.sanviitechmet.com:/root/campus-drive-deploy
ssh root@crm.sanviitechmet.com
bash /root/campus-drive-deploy/install.sh "$(cat /root/campus-drive-deploy/../.. 2>/dev/null; true)"
```

Use the public key from the machine that generated it:

```bash
bash /root/campus-drive-deploy/install.sh "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMgb2HYkFNp5mJZo44u7BUwhHlJBGmb0E8sw4Di3FPOd github-actions-campus-drive"
```

### 3. GitHub `production` environment secrets

Repo → **Settings → Environments → production** (deployment branch: `main`):

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | `crm.sanviitechmet.com` |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_SSH_KEY` | Private key `~/.ssh/campus_deploy` (full PEM) |
| `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan crm.sanviitechmet.com` |

### 4. First deploy

**Actions → Build and deploy → Run workflow** on `main`.

## Rollback

On the server as root:

```bash
campus-drive-deploy --rollback
```

## Drive-day backups (every 20 minutes)

Automatic backups are **off by default**. Turn them on in **Settings → Drive-day backups**.

When enabled:

1. **SQLite + CSV snapshots** under `/var/www/campus.sanviitechmet.com/app/data/backups/` (last ~36 copies ≈ 12 hours)
2. **Slack digest** (optional) with selected candidates and round counts

Paste an Incoming Webhook URL there, then **Run backup now** to verify.

Optional server env (`/etc/campus-drive.env`):

```bash
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
BACKUP_INTERVAL_MINUTES=20
BACKUP_KEEP=36
```

After editing the env file: `systemctl restart campus-drive`.

Restore from a snapshot (as root):

```bash
systemctl stop campus-drive
cp /var/www/campus.sanviitechmet.com/app/data/backups/campus-YYYY-....sqlite \
   /var/www/campus.sanviitechmet.com/app/data/campus.sqlite
rm -f /var/www/campus.sanviitechmet.com/app/data/campus.sqlite-{wal,shm}
chown www-data:www-data /var/www/campus.sanviitechmet.com/app/data/campus.sqlite
systemctl start campus-drive
```
