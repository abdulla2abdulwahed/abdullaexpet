# Deploying tablorealestate.com to the VPS

> **Two different apps share this VPS.** `/var/www/tablo` and **pm2** belong to
> **tablosystem.cloud** (pm2 user `tablo`). This website never uses pm2. Never run
> any command from this guide in `/var/www/tablo`.

| What | Value on the server |
|---|---|
| Site folder (holds `public/` and `server/`) | `/var/www/tablorealestate-restore/tablo` |
| Server folder (systemd `WorkingDirectory`) | `/var/www/tablorealestate-restore/tablo/server` |
| Service | `tablorealestate.service` (systemd), `ExecStart=/usr/bin/node server.js` |
| Service user | `tablorealestate` |
| Listens on | `127.0.0.1:4000` (local only) |
| nginx site file | `/etc/nginx/sites-available/tablo` (symlinked in `sites-enabled`) |
| Staging folder (new code waits here) | `/var/www/tablorealestate-restore/staging` |
| Backups | `/root/tablorealestate-backups` |

**Who owns what (keep it this way):**
- Code: owned by `root:root`.
- `server/data/` and `server/uploads/`: owned by `tablorealestate:tablorealestate`.
- `server/.env`: owned by `root:tablorealestate`, mode 640 (the service can read it but not change it).

That's why the commands differ:
- Copying code, `npm ci` and `.env` edits run as root.
- Commands that write data (migrate, admin accounts) run as `sudo -u tablorealestate`.

The systemd unit doesn't change: the entry file is still `server.js` in the server
folder. The new `server.js` listens on `127.0.0.1` by itself, replacing the hand edit
from Sep 24.

**How a deploy works:**
1. The new code goes into the staging folder.
2. The migration is previewed against the live data from there.
3. Only then does the live site switch over, which takes it offline for a minute or two.

Until step 8, nothing in the live site's code or data changes.

All commands are for an SSH session as root.

---

## 1. Pre-flight checks (read-only)

```bash
node -v                                           # must be v18.17 or newer
df -h /root /var/www                              # room for a backup the size of the site
systemctl status tablorealestate --no-pager | head -3
diff /var/www/tablorealestate-restore/tablo/server/server.js.before-localhost-bind \
     /var/www/tablorealestate-restore/tablo/server/server.js
```

The `diff` should show only the `app.listen(...)` line. If it shows any other
difference, send it to me before going on: the new `server.js` replaces this file.

Look for other hand edits that the upload would replace:

```bash
sudo find /var/www/tablorealestate-restore/tablo \( -name node_modules -o -name data -o -name uploads \) -prune \
  -o -type f -printf '%TY-%Tm-%Td %TH:%TM  %p\n' | sort | tail -15
```

This lists the 15 most recently changed files, newest last. If anything other than
`server.js`, `server.js.before-localhost-bind` and `.env` is newer than the rest, send
me the list.

## 2. Back up

```bash
sudo mkdir -p -m 700 /root/tablorealestate-backups && \
sudo tar -C /var/www/tablorealestate-restore/tablo --exclude=server/node_modules \
  -czf /root/tablorealestate-backups/site-$(date +%F-%H%M).tar.gz public server && \
sudo ls -lh /root/tablorealestate-backups | tail -3     # the new file exists and isn't tiny
```

This archive holds everything: code, listings, admin accounts, customers, uploaded
photos/videos and `.env`, with their owners. Keep a copy off the server too. On your
PC: `scp root@YOUR_SERVER_IP:/root/tablorealestate-backups/site-*.tar.gz .`

## 3. Upload the new code to the staging folder

On the server, start with an empty staging folder (on later deploys this removes the
previous one):

```bash
sudo rm -rf /var/www/tablorealestate-restore/staging && \
sudo mkdir -p /var/www/tablorealestate-restore/staging/server
```

On your PC, in the project folder (works in PowerShell and Git Bash):

```
scp -r public root@YOUR_SERVER_IP:/var/www/tablorealestate-restore/staging/
scp -r server/analytics.js server/app.js server/auth-routes.js server/config.js server/db.js server/server.js server/users-db.js server/package.json server/package-lock.json server/lib server/routes server/migrations server/scripts root@YOUR_SERVER_IP:/var/www/tablorealestate-restore/staging/server/
```

With WinSCP/FileZilla instead: upload `public/` into `staging/`, and the items in the
second line into `staging/server/`. Never upload `server/data`, `server/uploads`,
`server/.env` or `server/node_modules`.

Check on the server:

```bash
ls /var/www/tablorealestate-restore/staging /var/www/tablorealestate-restore/staging/server
```

Expect `public server`, then `analytics.js app.js auth-routes.js config.js db.js lib
migrations package-lock.json package.json routes scripts server.js users-db.js`.

## 4. Install dependencies (in staging)

```bash
cd /var/www/tablorealestate-restore/staging/server && sudo npm ci --omit=dev --ignore-scripts
```

`--ignore-scripts` stops package install scripts from running as root. The site
doesn't need any: none of the 82 packages this installs has an install script or
native code. Password hashing uses `bcryptjs`, which is plain JavaScript; there is no
`bcrypt`, `argon2` or `sharp`. So the site starts exactly as it would without the flag.

## 5. Settings in server/.env

This does nothing to settings that are already there, so it's safe on every deploy.
It adds two lines:
- `DATA_ENCRYPTION_KEY`: this server's own key for 2FA secrets. It's generated here;
  never copy the one from your PC.
- `PUBLIC_ORIGIN`: the site's address, for the form security check.

The running site isn't affected: it only reads `.env` when it starts.

```bash
F=/var/www/tablorealestate-restore/tablo/server/.env
sudo grep -q '^DATA_ENCRYPTION_KEY=' "$F" || {
  [ -n "$(sudo tail -c1 "$F")" ] && echo | sudo tee -a "$F" > /dev/null
  echo "DATA_ENCRYPTION_KEY=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')" | sudo tee -a "$F" > /dev/null
}
sudo grep -q '^PUBLIC_ORIGIN=' "$F" || echo 'PUBLIC_ORIGIN=https://tablorealestate.com,https://www.tablorealestate.com' | sudo tee -a "$F" > /dev/null
sudo sed 's/=.*/=.../' "$F"        # setting names only; secret values are hidden
sudo stat -c '%U:%G %a' "$F"       # must still print root:tablorealestate 640
```

Expected names: `ADMIN_PASSWORD` (removed in step 9), `SESSION_SECRET`, `PORT`,
`DATA_ENCRYPTION_KEY`, `PUBLIC_ORIGIN`. `NODE_ENV=production` is already set by the
systemd unit.

Then save a copy of `.env` with the new key. The step 2 backup was made before the
key existed:

```bash
sudo cp -p /var/www/tablorealestate-restore/tablo/server/.env /root/tablorealestate-backups/env-$(date +%F-%H%M) && \
sudo ls -l /root/tablorealestate-backups | tail -3     # the env-… copy: root tablorealestate, -rw-r-----
```

## 6. Preview the data migration (changes nothing)

The new code in staging reads the live data, as the service user:

```bash
cd /var/www/tablorealestate-restore/staging/server && sudo -u tablorealestate env \
  TABLO_ENV_FILE=/var/www/tablorealestate-restore/tablo/server/.env \
  TABLO_DATA_DIR=/var/www/tablorealestate-restore/tablo/server/data \
  TABLO_UPLOADS_DIR=/var/www/tablorealestate-restore/tablo/server/uploads \
  /usr/bin/node scripts/migrate.js --dry-run
```

The report starts with `(DRY RUN — nothing was changed)` and lists every listing that
needs your attention (missing price, guessed values). On later deploys it may just say
`Nothing to do`.

**Stop here and read it.** If anything looks wrong, send it to me. Nothing live has
changed apart from the two `.env` lines.

## 7. nginx (first deploy only)

Look at the site file:

```bash
sudo grep -nE "server_name|listen|client_max_body_size|location|proxy_pass|proxy_set_header" /etc/nginx/sites-available/tablo
```

- Every `server_name` line must be tablorealestate.com / www.tablorealestate.com. If
  tablosystem.cloud appears in this file, stop and send me the output.
- `location /` should contain these three lines:
  - `Host` and `X-Forwarded-For` give the site each visitor's real address. Without
    them, the login limit (20 tries per 15 minutes per address) is shared by all
    visitors.
  - `X-Forwarded-Proto` lets it see HTTPS, which secure sign-in cookies need.

  ```nginx
          proxy_set_header Host $host;
          proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
          proxy_set_header X-Forwarded-Proto $scheme;
  ```

Keep a copy first (in root's home folder, not next to the original):

```bash
sudo cp /etc/nginx/sites-available/tablo /root/nginx-tablo-$(date +%F-%H%M).bak
```

If any of the three lines is missing, add it inside `location / { ... }` with
`sudo nano /etc/nginx/sites-available/tablo`.

Raise the upload size from 10M to 100M, then test and reload:

```bash
sudo sed -i -E 's/^([[:space:]]*)client_max_body_size[[:space:]]+10[mM];/\1client_max_body_size 100M;/' /etc/nginx/sites-available/tablo
sudo grep -n "client_max_body_size" /etc/nginx/sites-available/tablo      # should now say 100M
sudo nginx -t && sudo systemctl reload nginx
```

- If the `grep` prints nothing, the 10M limit is set somewhere else. Add
  `client_max_body_size 100M;` on its own line inside the `server { listen 443 ... }`
  block, just above `location /`, then run the last line.
- `nginx -t` checks the whole configuration first, and nothing changes if it fails.
  A reload doesn't interrupt either site.
- To undo: copy the `.bak` from `/root` back over `/etc/nginx/sites-available/tablo`,
  then run `sudo nginx -t && sudo systemctl reload nginx`.

**About 100M:** this matches the site's own limits:

| Upload | Limit |
|---|---|
| Photos | 10 MB each |
| Listing video | 60 MB |
| Slide video | 40 MB |
| Slide phone video | 20 MB |

The admin also refuses any single save over 95 MB of files before sending anything;
the rest of the 100 MB is room for the form's text. The message says to save the
video separately, or use fewer or smaller photos. Saving a video on its own keeps the
listing's photos. If you ever change this number, the limits in
`server/lib/uploads.js` and `public/admin.js` (`UPLOAD`) need to change with it.

## 8. Switch to the new version (site offline for a minute or two)

Stop the site and put the new code in place. The old `node_modules` is kept in
staging for a rollback:

```bash
sudo systemctl stop tablorealestate

cd /var/www/tablorealestate-restore/staging && \
  sudo cp -r public/. /var/www/tablorealestate-restore/tablo/public/ && \
  sudo cp -r server/*.js server/package.json server/package-lock.json server/lib server/routes \
             server/migrations server/scripts /var/www/tablorealestate-restore/tablo/server/ && \
  sudo mv /var/www/tablorealestate-restore/tablo/server/node_modules /var/www/tablorealestate-restore/staging/node_modules-old && \
  sudo mv server/node_modules /var/www/tablorealestate-restore/tablo/server/ && \
  sudo rm -f /var/www/tablorealestate-restore/tablo/server/schema.js && \
  echo "Code switched"
```

If it doesn't end with `Code switched`, don't continue: start the old site again with
`sudo systemctl start tablorealestate` and send me the output.

Run the migration (it backs up `server/data` first, then upgrades it):

```bash
cd /var/www/tablorealestate-restore/tablo/server && sudo -u tablorealestate /usr/bin/node scripts/migrate.js
```

The report is also saved in `server/data/backups/pre-migration-v2-*/MIGRATION-REPORT.txt`.

**First deploy only:** create your admin account. Sign-in now needs a username.
It asks for a password (at least 10 characters, hidden while you type):

```bash
cd /var/www/tablorealestate-restore/tablo/server && sudo -u tablorealestate /usr/bin/node scripts/admin.js create YOUR_USERNAME --role admin
```

Check that the data still belongs to the service user. The first line prints
nothing when all is well:

```bash
sudo find /var/www/tablorealestate-restore/tablo/server/data /var/www/tablorealestate-restore/tablo/server/uploads ! -user tablorealestate
sudo stat -c '%U:%G %a %n' /var/www/tablorealestate-restore/tablo/server/.env     # root:tablorealestate 640
```

If the `find` prints files, fix them with
`sudo chown -R tablorealestate:tablorealestate /var/www/tablorealestate-restore/tablo/server/data /var/www/tablorealestate-restore/tablo/server/uploads`.

Start and check:

```bash
sudo systemctl start tablorealestate
sudo systemctl status tablorealestate --no-pager | head -5    # "active (running)"
sudo journalctl -u tablorealestate -n 30 --no-pager          # ends with "TABLO running at http://127.0.0.1:4000"
sudo ss -ltnp | grep ':4000 '                                 # 127.0.0.1:4000 only
curl -sI https://tablorealestate.com/ | grep -iE "^HTTP|content-security|x-frame|strict-transport|cache-control"
```

The `curl` should show `HTTP/... 200`, `content-security-policy`, `x-frame-options`,
`strict-transport-security` and `cache-control: no-cache`. If the log says
"Make sure nginx sends X-Forwarded-Proto", the header from step 7 is missing.

## 9. First deploy only: after you've signed in with the new account

Remove the old single password from `.env`, keeping the file's owner and mode:

```bash
sudo sed -i '/^ADMIN_PASSWORD=/d' /var/www/tablorealestate-restore/tablo/server/.env && \
sudo chown root:tablorealestate /var/www/tablorealestate-restore/tablo/server/.env && \
sudo chmod 640 /var/www/tablorealestate-restore/tablo/server/.env
```

Keep the staging folder for a few days (it holds the old `node_modules` for a
rollback). The next deploy's step 3 removes it.

---

## Test it

**Phase 1**

1. Open `https://tablorealestate.com/tabloadmin` and sign in with your new username and password.
2. **Properties → edit a listing**: you'll see language tabs (کوردی / العربية / English),
   Price + Currency, Status, Badge and "Featured on homepage". Add a price and save:
   the list shows the price; items without one say "No price yet".
3. **Account Security** (sidebar): turn on two-factor sign-in, scan the QR code with
   Google Authenticator, sign out, sign back in: it asks for the 6-digit code.
4. Type a wrong password 5 times for any username: the account locks for 15 minutes.
5. Public site → Properties: cards show prices (or "Price on request").
6. Edit a listing, choose a photo over 10 MB and save: the admin says the limit is
   10 MB straight away, without uploading it.
7. tablosystem.cloud still works as before.

**Hero slider** (no extra steps: slides are stored in `server/data/hero.json`, created
when you first save a slide; nginx already passes the homepage to Node, which the
slider needs)

1. Admin → **Hero Slider** (new item under Dashboard). Click **New Slide**.
2. Upload a background image, fill in the Kurdish tab, then the English tab. The
   preview on the right follows the tab you're on; switch **Desktop / Phone**.
3. Publish. Open the homepage: the slider replaces the standard hero.
4. Add a second slide and **link it to a property** with no title or image of its own:
   it shows that property's title, cover photo and price.
5. Drag the handle on the left of a row to reorder (on a phone too); the homepage
   follows the new order.
6. Turn a slide's switch off: it disappears from the homepage. The eye icon still
   previews it on the homepage, for signed-in staff only.
7. Set **Show from** to tomorrow: the slide shows "Scheduled" and isn't on the homepage
   until then (Erbil time).
8. Homepage checks: it changes slide every few seconds; it stops while the mouse is
   over it; swipe works on a phone; arrows/dots work; switch to KU/AR and the slider
   flips to right-to-left.
9. Delete every slide (or turn them all off): the standard hero comes back.

---

## Admin account commands

```bash
cd /var/www/tablorealestate-restore/tablo/server && sudo -u tablorealestate /usr/bin/node scripts/admin.js list                       # all admin accounts
cd /var/www/tablorealestate-restore/tablo/server && sudo -u tablorealestate /usr/bin/node scripts/admin.js create sara --role editor  # editors add/edit, can't delete or manage settings
cd /var/www/tablorealestate-restore/tablo/server && sudo -u tablorealestate /usr/bin/node scripts/admin.js passwd USERNAME            # reset a password
cd /var/www/tablorealestate-restore/tablo/server && sudo -u tablorealestate /usr/bin/node scripts/admin.js reset-2fa USERNAME         # lost phone with the authenticator app
```

## The encryption key

`DATA_ENCRYPTION_KEY` in `server/.env` protects the 2FA secrets in
`server/data/admins.json`. Step 5 creates it on the server; it only has to match the
data it encrypted, so the server never needs your PC's key, and the server's key never
sits in your OneDrive folder.

- Never change or delete it once anyone has turned on 2FA. If it's ever lost, 2FA
  sign-in fails until you run `admin.js reset-2fa USERNAME` for each account (nothing
  else is lost).
- It belongs with the data: if you ever move or restore `server/data` elsewhere, take
  `server/.env` with it. The copy from step 5 (`/root/tablorealestate-backups/env-…`)
  holds the key; later deploys' step 2 backups contain both.

---

## Later deploys

Same steps 1–8:
- Step 5 does nothing once the lines exist.
- Skip step 7 and the "first deploy only" parts.
- The dry run says `Nothing to do` when the data needs no change.

---

## Rolling back

Restore the step 2 backup: code **and** data together, because the old code can't read
the upgraded data. The failed version, including anything added since the deploy, is
moved to `/root/tablorealestate-failed-…`, not deleted.

```bash
sudo systemctl stop tablorealestate

cd /var/www/tablorealestate-restore/tablo && \
  FAILED=/root/tablorealestate-failed-$(date +%F-%H%M) && sudo mkdir -m 700 "$FAILED" && \
  sudo mv public server "$FAILED/" && \
  sudo tar -xzpf /root/tablorealestate-backups/site-YYYY-MM-DD-HHMM.tar.gz && \
  sudo mv /var/www/tablorealestate-restore/staging/node_modules-old server/node_modules && \
  echo "Restored"

sudo systemctl start tablorealestate
```

Replace `YYYY-MM-DD-HHMM` with the backup's name (`sudo ls /root/tablorealestate-backups`).
Running `tar` as root restores the original owners. If the staging folder is already
gone, the `mv` line fails. Then run
`cd /var/www/tablorealestate-restore/tablo/server && sudo npm ci --omit=dev --ignore-scripts`
and start the site.
