# Deploying TABLO to the VPS

> **Two different apps share this VPS.** `/var/www/tablo` is **tablosystem.cloud**
> (nginx root `/var/www/tablo/dist`, upstream `tablo_api`). It is NOT this website.
> Never run any of these commands in `/var/www/tablo`, and never use a pm2 process
> named `tablo`. This website (tablorealestate.com) is the app nginx sends to
> `127.0.0.1:4000`.

Every command below uses four values instead of fixed paths. Step 0 finds them;
you set them at the start of every SSH session.

| Value | What it is |
|---|---|
| `APP_DIR` | the folder of tablorealestate.com that contains `public/` and `server/` |
| `APP_USER` | the Linux user the site runs as |
| `MANAGER` | what keeps the site running: `pm2` or `systemd` |
| `PROCESS_NAME` | the site's pm2 process name, or its systemd service name |

Requires Node.js 18.17 or newer: check with `node -v`, as `APP_USER`.

---

## 0. Find the site (first time only, as root)

Which program is listening on port 4000:

```bash
sudo ss -ltnp | grep ':4000 '
```

It prints something like
`LISTEN 0 511 127.0.0.1:4000 0.0.0.0:* users:(("node",pid=12345,fd=21))`.

- The address before `:4000` should be `127.0.0.1`. If it is `0.0.0.0`, `*` or `[::]`,
  note that and tell me (the site can then be reached without nginx, unless the
  firewall blocks port 4000).
- If the program is `docker-proxy` instead of `node`, stop and tell me: deploying
  into Docker works differently.

Put the number after `pid=` into `PID`, then run:

```bash
PID=12345                                        # the number after pid=
sudo readlink /proc/$PID/cwd                     # 1. the folder it runs in
sudo tr '\0' ' ' < /proc/$PID/cmdline; echo      # 2. the command that started it
ps -o user= -p $PID                              # 3. the user it runs as
ps -o args= -p $(ps -o ppid= -p $PID)            # 4. what started it
systemctl status $PID --no-pager | head -1       # 5. the systemd unit it belongs to
curl -s http://127.0.0.1:4000/ | grep -io "<title>[^<]*"   # 6. which website this is
```

How to read the results:

- **APP_DIR**: line 1, or the folder in line 2's script path. If it ends in
  `/server`, `APP_DIR` is the folder above it. It must not be `/var/www/tablo`.
- **APP_USER**: line 3.
- **MANAGER and PROCESS_NAME**:
  - Line 4 starts with `PM2` (for example `PM2 v5.4.2: God Daemon (/home/NAME/.pm2)`):
    `MANAGER=pm2`. The folder in brackets is that pm2's home: remember it as
    `PM2_HOME`. To get the process name, switch to `APP_USER` (see "Every SSH
    session" below) and run `PM2_HOME=/the/folder/in/brackets pm2 list`. The row whose
    `pid` matches `PID` is the site; its `name` is `PROCESS_NAME`.
  - Otherwise, if line 5 names a `.service` (for example `● tablorealestate.service - ...`):
    `MANAGER=systemd`. `PROCESS_NAME` is that name without `.service`.
  - Anything else (line 5 says `session-….scope`, line 4 is `bash`, `screen` or
    `tmux`): the site was started by hand and nothing restarts it. Stop and send me
    the output.
- Line 6 should print `<title>TABLO — One Destination. Endless Possibilities.` If it
  shows anything else, port 4000 is not this website: stop and tell me.

---

## Every SSH session: switch user, set the values, check them

**1. Become the site's user** (skip if `APP_USER` is `root`):

```bash
sudo -iu APP_USER          # replace APP_USER with the real name
```

The site keeps its data files readable only by their owner. Commands run as root
would create data files the site itself can't open, which takes the site down.

**2. Set the values** (the real ones from step 0):

```bash
APP_DIR=/the/real/folder
APP_USER=$(whoami)
MANAGER=pm2                          # or: systemd
PROCESS_NAME=the-real-name
export PM2_HOME=/the/folder/in/brackets    # pm2 only: the folder from step 0, line 4
```

**3. Define the stop/restart/logs shortcut:**

```bash
site() {   # usage: site stop | site restart | site logs
  case "$MANAGER:$1" in
    pm2:stop)        pm2 stop "$PROCESS_NAME" ;;
    pm2:restart)     pm2 restart "$PROCESS_NAME" ;;
    pm2:logs)        pm2 logs "$PROCESS_NAME" --lines 30 --nostream ;;
    systemd:stop)    sudo systemctl stop "$PROCESS_NAME" ;;
    systemd:restart) sudo systemctl restart "$PROCESS_NAME" ;;
    systemd:logs)    sudo journalctl -u "$PROCESS_NAME" -n 30 --no-pager ;;
    *) echo "Set MANAGER to pm2 or systemd first" ;;
  esac
}
```

With `systemd`, `site` uses `sudo`. If `APP_USER` isn't allowed to use sudo, run the
`site stop/restart/logs` lines in a second SSH window as root, after setting `MANAGER`,
`PROCESS_NAME` and the `site` shortcut there too.

**4. Safety check.** Run it every time, and continue only if it prints `OK`:

```bash
case "$(realpath -m "$APP_DIR" 2>/dev/null)" in
  /var/www/tablo|/var/www/tablo/*)
    echo "STOP: $APP_DIR is tablosystem.cloud, not this website" ;;
  *)
    if [ "$PROCESS_NAME" = tablo ]; then
      echo "STOP: never use the process name 'tablo'"
    elif [ -f "$APP_DIR/public/tabloadmin.html" ] && [ -f "$APP_DIR/server/server.js" ] \
         && [ -f "$APP_DIR/server/data/db.json" ]; then
      echo "OK: $APP_DIR is the real-estate site"
    else
      echo "STOP: $APP_DIR is not the real-estate site"
    fi ;;
esac
```

All commands below write `${APP_DIR:?}` rather than `$APP_DIR`. If `APP_DIR` isn't
set, the command refuses to run instead of running in the wrong folder.

---

## Every deploy (all phases)

### 1. Back up first (on the server, as APP_USER)

```bash
cd "${APP_DIR:?}" && mkdir -p ~/tablorealestate-backups && \
  tar --exclude=server/node_modules -czf ~/tablorealestate-backups/site-$(date +%F-%H%M).tar.gz public server && \
  ls -lh ~/tablorealestate-backups | tail -3     # confirm the file exists and isn't tiny
```

This archive holds everything: your listings, admin accounts, customers, uploaded
photos/videos and `.env`. Keep a copy off the server too. From your PC:
`scp APP_USER@YOUR_SERVER_IP:~/tablorealestate-backups/site-*.tar.gz .`
(if you sign in as root instead, the folder is `/home/APP_USER/tablorealestate-backups/`).

### 2. Upload the new code

Upload **everything except** these four, which must stay as they are on the server:

- `server/data/` (your live data)
- `server/uploads/` (your photos and videos)
- `server/.env` (your secrets)
- `server/node_modules/`

With WinSCP/FileZilla: open `APP_DIR` (check the path twice: not `/var/www/tablo`),
then upload `public/`, `DEPLOY.md` and all of `server/` *except* the four above.
Or from Git Bash on your PC, in the project folder:

```bash
SERVER=APP_USER@YOUR_SERVER_IP      # replace both parts
APP_DIR=/the/real/folder            # the same value as on the server
scp -r public DEPLOY.md "$SERVER:${APP_DIR:?}/"
scp -r server/*.js server/package.json server/package-lock.json server/lib server/routes \
       server/migrations server/scripts server/test "$SERVER:${APP_DIR:?}/server/"
```

Then, on the server, delete the file that's no longer used:
`rm -f "${APP_DIR:?}/server/schema.js"`

### 3. Install dependencies

```bash
cd "${APP_DIR:?}/server" && npm ci --omit=dev
```

### 4. Preview the data migration, then run it

```bash
cd "${APP_DIR:?}/server" && npm run migrate -- --dry-run     # shows what will change, changes nothing
site stop
cd "${APP_DIR:?}/server" && npm run migrate                  # backs up server/data first, then upgrades it
```

The report lists every listing that needs your attention (missing price, guessed
values). It's also saved in `server/data/backups/pre-migration-v2-*/MIGRATION-REPORT.txt`.

### 5. Start and check

First check that every data file still belongs to the site's user (this prints
nothing when all is well):

```bash
find "${APP_DIR:?}/server/data" "$APP_DIR/server/uploads" "$APP_DIR/server/.env" ! -user "$APP_USER"
```

If it prints any files, a step was run as the wrong user. Fix it as root, with the
real values: `sudo chown -R APP_USER: APP_DIR/server/data APP_DIR/server/uploads APP_DIR/server/.env`

Then:

```bash
site restart
site logs        # should include "TABLO running at http://localhost:4000"
```

---

## Phase 1: one-time steps

### A. Create your admin account (sign-in now needs a username)

```bash
cd "${APP_DIR:?}/server" && npm run admin -- create YOUR_USERNAME --role admin
```

It asks for a password (min 10 characters, hidden while typing). The old single
password no longer works. Then delete the `ADMIN_PASSWORD=...` line from `server/.env`
(`nano "${APP_DIR:?}/server/.env"`).

Other account commands:

```bash
cd "${APP_DIR:?}/server" && npm run admin -- list                         # all admin accounts
cd "${APP_DIR:?}/server" && npm run admin -- create sara --role editor    # editors can add/edit, not delete or manage settings
cd "${APP_DIR:?}/server" && npm run admin -- passwd YOUR_USERNAME         # reset a password
cd "${APP_DIR:?}/server" && npm run admin -- reset-2fa YOUR_USERNAME      # lost phone with the authenticator app
```

### B. Add these lines to `server/.env`

```
NODE_ENV=production
PUBLIC_ORIGIN=https://tablorealestate.com,https://www.tablorealestate.com
```

### C. Check the encryption key (do NOT copy the one from your PC)

`DATA_ENCRYPTION_KEY` protects the two-factor (2FA) secrets stored in
`server/data/admins.json`. The server creates its own key, in its own `server/.env`, the
first time any of the new code runs (the `npm run migrate` in step 4 already does it).
Confirm it's there:

```bash
cd "${APP_DIR:?}/server" && sed 's/=.*/=.../' .env   # lists the setting names without showing the secret values
```

You should see `SESSION_SECRET`, `PORT`, `DATA_ENCRYPTION_KEY`, `NODE_ENV` and
`PUBLIC_ORIGIN` (`ADMIN_PASSWORD` should be gone after step A).

**Why the server doesn't need your PC's key:** a key only has to match the data it
encrypted. The server's admin accounts and their 2FA are created on the server
(step A), so they use the server's key. Your PC's key only covers your PC's test data,
which never goes to the server. Keeping the two separate also means the server's key
never sits in your OneDrive folder.

Rules for the server's key:
- Never change or delete it once anyone has turned on 2FA. If it's ever lost, sign-in
  with 2FA fails until you run `npm run admin -- reset-2fa USERNAME` for each account
  (nothing else is lost).
- The key belongs with the data: if you ever move or restore `server/data` onto another
  machine, take `server/.env` with it. The backup in step 1 contains both.

### D. Check the nginx config (as root)

nginx on this VPS also serves tablosystem.cloud. **Change only the `server { }` blocks
whose `server_name` is tablorealestate.com.** Leave every block for tablosystem.cloud,
and its `tablo_api` upstream, exactly as it is.

Find this site's file:

```bash
sudo grep -rlE "server_name[^;]*tablorealestate" /etc/nginx/
```

Put the path it prints into `NGINX_SITE`, see which sites that file contains, and
keep a copy before any edit (in root's home folder: a copy next to the original could
get loaded by nginx as a second site):

```bash
NGINX_SITE=/etc/nginx/sites-available/the-file-it-printed
sudo grep -n "server_name" "$NGINX_SITE"     # if tablosystem.cloud appears too, edit only inside the tablorealestate blocks
sudo cp "$NGINX_SITE" ~/nginx-tablorealestate-$(date +%F-%H%M).bak
```

The tablorealestate.com blocks should look like this (your certificate lines stay as
they are):

```nginx
server {
    listen 443 ssl;
    server_name tablorealestate.com www.tablorealestate.com;
    # ... your existing ssl_certificate lines ...

    client_max_body_size 200m;          # photo galleries + videos up to 150 MB

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;   # required for Secure cookies
        proxy_set_header X-Forwarded-Host $host;
    }
}

# Send plain-HTTP visitors to HTTPS
server {
    listen 80;
    server_name tablorealestate.com www.tablorealestate.com;
    return 301 https://$host$request_uri;
}
```

Then: `sudo nginx -t && sudo systemctl reload nginx`. `nginx -t` tests the whole
config first and nothing changes if it fails. A reload doesn't interrupt either site.

To undo an nginx edit: copy the `.bak` from root's home folder back over `$NGINX_SITE`,
then run `sudo nginx -t && sudo systemctl reload nginx`.

#### Is the homepage served by Node? (needed for the hero slider)

The slider's slides are put into the homepage by Node, so nginx must pass `/` to Node
instead of answering it from the `public` folder. Print the relevant lines of this
site's file:

```bash
sudo grep -nE "server_name|listen|root |index |try_files|location|proxy_pass|upstream" "$NGINX_SITE"
```

- **Fine as it is:** the `location /` block of the tablorealestate.com `listen 443`
  server contains `proxy_pass http://127.0.0.1:4000;` (or `proxy_pass http://NAME;`
  where an `upstream NAME` block points at `127.0.0.1:4000`; that is never
  `tablo_api`, which is the other app) and no `try_files` line. A `root` line elsewhere
  doesn't matter then.
- **Needs the edit below:** `location /` contains `try_files` (for example
  `try_files $uri $uri/ @node;`), or there is no `proxy_pass` in `location /`. Then nginx
  sends `public/index.html` itself and the slider never appears.

The edit: inside the tablorealestate.com `server { listen 443 ... }` block, above the
other `location` lines, add these two blocks. Use the same `proxy_pass` target as the
existing one for port 4000. Exact `location =` matches win over every other block, so
only the homepage changes:

```nginx
    # Homepage: always from Node (it adds the hero slider's slides)
    location = / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
    }
    location = /index.html {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
    }
```

Then `sudo nginx -t && sudo systemctl reload nginx`, and check:

```bash
curl -sI https://tablorealestate.com/ | grep -iE "cache-control|frame-ancestors"
```

Node answered if you see `cache-control: no-cache` and a `content-security-policy`
line containing `frame-ancestors 'none'`.

### E. If Cloudflare is in front of the site

Check: `curl -sI https://tablorealestate.com | grep -iE "^server:|^cf-ray"`. If it
prints `server: cloudflare` or a `cf-ray` line, Cloudflare is in front. If it prints
anything else, or nothing, skip this section.

If it is, make these changes:

1. **Cloudflare dashboard → your site → SSL/TLS → Overview → encryption mode:
   "Full (strict)".** Not "Flexible": with Flexible, Cloudflare talks to your server
   over plain HTTP, nginx redirects it to HTTPS, and the site loops ("too many
   redirects"); sign-in cookies also wouldn't be marked secure. "Full (strict)" needs a
   valid certificate on the server itself, such as the Let's Encrypt one in your
   `listen 443` block. If your nginx has no `listen 443` server for tablorealestate.com,
   stop and tell me: the fix is a free Cloudflare Origin Certificate.

2. **Real visitor IPs.** Without this, every visitor appears to come from a handful of
   Cloudflare addresses. The login limit (20 tries per 15 minutes per address) would
   then lock everyone out together, and the login log and visitor stats would show
   Cloudflare's addresses.

   Create a new file, `/etc/nginx/snippets/tablorealestate-cloudflare-realip.conf`
   (`sudo mkdir -p /etc/nginx/snippets` first if that folder doesn't exist):

   ```nginx
   # Visitors' real addresses behind Cloudflare. Ranges from
   # https://www.cloudflare.com/ips/ (as of 2026-11-27; check there now and then).
   set_real_ip_from 173.245.48.0/20;
   set_real_ip_from 103.21.244.0/22;
   set_real_ip_from 103.22.200.0/22;
   set_real_ip_from 103.31.4.0/22;
   set_real_ip_from 141.101.64.0/18;
   set_real_ip_from 108.162.192.0/18;
   set_real_ip_from 190.93.240.0/20;
   set_real_ip_from 188.114.96.0/20;
   set_real_ip_from 197.234.240.0/22;
   set_real_ip_from 198.41.128.0/17;
   set_real_ip_from 162.158.0.0/15;
   set_real_ip_from 104.16.0.0/13;
   set_real_ip_from 104.24.0.0/14;
   set_real_ip_from 172.64.0.0/13;
   set_real_ip_from 131.0.72.0/22;
   set_real_ip_from 2400:cb00::/32;
   set_real_ip_from 2606:4700::/32;
   set_real_ip_from 2803:f800::/32;
   set_real_ip_from 2405:b500::/32;
   set_real_ip_from 2405:8100::/32;
   set_real_ip_from 2a06:98c0::/29;
   set_real_ip_from 2c0f:f248::/32;
   real_ip_header CF-Connecting-IP;
   ```

   Then add this one line inside the tablorealestate.com `server { listen 443 ... }`
   block in `$NGINX_SITE`, next to `client_max_body_size`:

   ```nginx
       include /etc/nginx/snippets/tablorealestate-cloudflare-realip.conf;
   ```

   It applies to this website only; tablosystem.cloud is unaffected. Then
   `sudo nginx -t && sudo systemctl reload nginx`. Addresses are taken from
   `CF-Connecting-IP` only on requests that really arrive from Cloudflare, so a visitor
   can't fake theirs.

3. **Cloudflare dashboard → Speed → Optimization: keep "Rocket Loader" off.** It
   rewrites the page's scripts in a way the site's security policy blocks, which would
   break the menu, the slider and the admin panel.

---

## Phase 1: test it

1. Open `https://tablorealestate.com/tabloadmin`, sign in with your new username and password.
2. **Properties → edit a listing**: you'll see language tabs (کوردی / العربية / English),
   Price + Currency, Status, Badge and "Featured on homepage". Add a price and save:
   the list shows the price; items without one say "No price yet".
3. **Account Security** (sidebar): turn on two-factor sign-in, scan the QR code with
   Google Authenticator, sign out, sign back in: it asks for the 6-digit code.
4. Type a wrong password 5 times for any username: the account locks for 15 minutes.
5. Public site → Properties: cards show prices (or "Price on request").
6. Security headers check (if this prints nothing, nginx is serving the homepage
   itself: see "Is the homepage served by Node?" above): `curl -sI https://tablorealestate.com | grep -iE "content-security|x-frame|strict-transport"`
   should print three lines.
7. tablosystem.cloud still works as before (nothing in these steps touches it).

---

## Hero slider update

If you deploy Phase 1 and the slider together, the steps above cover both; just run
the tests below as well.

No extra data migration is needed for the slider: slides are stored in a new file,
`server/data/hero.json`, created the first time you save a slide or the slider
settings. Deploying it later on its own is the normal "Every deploy" steps (the
`npm run migrate -- --dry-run` step then just says "Nothing to do").

**The homepage must be served by Node, not directly by nginx**, because the server
puts the slides into the page. See "Is the homepage served by Node?" in step D.

### Test it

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

## Rolling back

If something goes wrong, restore the backup from step 1 (code **and** data together:
the old code cannot read the upgraded data). As `APP_USER`, with the values set and the
safety check showing `OK`:

```bash
site stop
cd "${APP_DIR:?}" && failed=~/tablorealestate-failed-$(date +%F-%H%M) && mkdir "$failed" && \
  mv public server "$failed/" && \
  tar -xzf ~/tablorealestate-backups/site-YYYY-MM-DD-HHMM.tar.gz && \
  cd server && npm ci --omit=dev
site restart
```

This moves the failed version out to `~/tablorealestate-failed-…` (kept, not
deleted) and unpacks the backup in its place. If `mv` says "Permission denied", stop
and tell me; don't force it with sudo.
