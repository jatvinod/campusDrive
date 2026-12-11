#!/usr/bin/env bash
# One-time setup on the Hostinger VPS for Campus Drive deploys. Run as root:
#   bash install.sh "ssh-ed25519 AAAA... github-actions-campus-drive"
set -euo pipefail

PUBKEY="${1:?Pass the deploy public key (campus_deploy.pub) as the first argument}"
HERE="$(cd "$(dirname "$0")" && pwd)"
DOMAIN=campus.sanviitechmet.com
APP_DIR=/var/www/$DOMAIN

[[ "$(id -u)" == 0 ]] || { echo "Run this as root."; exit 1; }
[[ "$PUBKEY" == ssh-* ]] || { echo "That does not look like an SSH public key."; exit 1; }

id deploy >/dev/null 2>&1 || adduser --disabled-password --gecos "Sanvii deploys" deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh /home/deploy/incoming
touch /home/deploy/.ssh/authorized_keys
grep -qF "$PUBKEY" /home/deploy/.ssh/authorized_keys || echo "restrict $PUBKEY" >> /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

install -d -m 755 "$APP_DIR"
install -d -m 755 "$APP_DIR/app"
install -d -m 775 -o www-data -g www-data "$APP_DIR/app/data"
install -d -m 700 /opt/campus-drive/releases

install -m 755 -o root -g root "$HERE/campus-drive-deploy" /usr/local/sbin/campus-drive-deploy
echo 'deploy ALL=(root) NOPASSWD: /usr/local/sbin/campus-drive-deploy' > /etc/sudoers.d/campus-drive-deploy
chmod 440 /etc/sudoers.d/campus-drive-deploy
visudo -cf /etc/sudoers.d/campus-drive-deploy

install -m 644 -o root -g root "$HERE/campus-drive.service" /etc/systemd/system/campus-drive.service
systemctl daemon-reload
systemctl enable campus-drive

install -m 644 -o root -g root "$HERE/nginx-campus.conf" /etc/nginx/sites-available/campus.sanviitechmet.conf
ln -sfn /etc/nginx/sites-available/campus.sanviitechmet.conf /etc/nginx/sites-enabled/campus.sanviitechmet.conf
nginx -t
systemctl reload nginx

if command -v certbot >/dev/null 2>&1; then
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect || \
    echo "Certbot could not finish yet (DNS may still be propagating). Re-run: certbot --nginx -d $DOMAIN"
else
  echo "Install certbot later, then: certbot --nginx -d $DOMAIN"
fi

echo "Done. Point DNS A record for $DOMAIN to this VPS, then push to main (or Run workflow) to deploy."
