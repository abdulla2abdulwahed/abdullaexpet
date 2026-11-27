# Deploying TABLO to the VPS

Commands below assume the site lives in `/var/www/tablo` (the folder that contains
`public/` and `server/`) and runs under **pm2** with the name `tablo`. If yours differ,
replace those two things everywhere. To find them on the server:

```bash
pm2 list                                            # the "name" column is the process name
pm2 describe tablo | grep -E "exec cwd|script path" # use the name from pm2 list
```

`script path` ends in `/server/server.js`; the folder above `server/` is the site path.

Requires Node.js 18.17 or newer: check with `node -v`.

---

## Every deploy (all phases)

### 1. Back up first (on the server)

```bash
cd /var/www/tablo
mkdir -p ~/tablo-backups
tar --exclude=server/node_modules -czf ~/tablo-backups/tablo-$(date +%F-%H%M).tar.gz public server
ls -lh ~/tablo-backups | tail -3     # confirm the file exists and isn't tiny
```

This archive holds everything: your listings, admin accounts, customers, uploaded
photos/videos and `.env`. Keep a copy off the server too, e.g. on your PC:
`scp root@YOUR_SERVER_IP:~/tablo-backups/tablo-*.tar.gz .`

### 2. Upload the new code

Upload **everything except** these four, which must stay as they are on the server:

- `server/data/` (your live data)
- `server/uploads/` (your photos and videos)
- `server/.env` (your secrets)
- `server/node_modules/`

With WinSCP/FileZilla: upload `public/`, `DEPLOY.md` and all of `server/` *except* the
four above. Or from a terminal on your PC, in the project folder:

```bash
scp -r public DEPLOY.md root@YOUR_SERVER_IP:/var/www/tablo/
scp -r server/*.js server/package.json server/package-lock.json server/lib server/routes \
       server/migrations server/scripts server/test root@YOUR_SERVER_IP:/var/www/tablo/server/
```

Delete `server/schema.js` on the server if it exists (it's no longer used).

### 3. Install dependencies

```bash
cd /var/www/tablo/server
npm ci --omit=dev
```

### 4. Preview the data migration, then run it

```bash
npm run migrate -- --dry-run     # shows what will change, changes nothing
pm2 stop tablo
npm run migrate                  # backs up server/data first, then upgrades it
```

The report lists every listing that needs your attention (missing price, guessed
values). It's also saved in `server/data/backups/pre-migration-v2-*/MIGRATION-REPORT.txt`.

### 5. Start and check

```bash
pm2 restart tablo --update-env
pm2 logs tablo --lines 30        # should say "TABLO running at ..."; Ctrl+C to exit
```

---

## Phase 1: one-time steps

### A. Create your admin account (sign-in now needs a username)

```bash
cd /var/www/tablo/server
npm run admin -- create YOUR_USERNAME --role admin
```

It asks for a password (min 10 characters, hidden while typing). The old single
password no longer works. Then delete the `ADMIN_PASSWORD=...` line from `server/.env`.

Other account commands:

```bash
npm run admin -- list                         # all admin accounts
npm run admin -- create sara --role editor    # editors can add/edit, not delete or manage settings
npm run admin -- passwd YOUR_USERNAME         # reset a password
npm run admin -- reset-2fa YOUR_USERNAME      # lost phone with the authenticator app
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
cd /var/www/tablo/server
sed 's/=.*/=.../' .env        # lists the setting names without showing the secret values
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

### D. Check the nginx config

Open your site's nginx file (usually `/etc/nginx/sites-available/tablorealestate.com`
or `/etc/nginx/conf.d/*.conf`) and make sure the `location /` block has these lines:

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

Then: `sudo nginx -t && sudo systemctl reload nginx`

#### Is the homepage served by Node? (needed for the hero slider)

The slider's slides are put into the homepage by Node, so nginx must pass `/` to Node
instead of answering it from the `public` folder. Print the relevant lines of your
config:

```bash
sudo nginx -T 2>/dev/null | grep -nE "server_name|listen|root |index |try_files|location|proxy_pass"
```

- **Fine as it is:** the `location /` block of the `listen 443` server contains
  `proxy_pass http://127.0.0.1:4000;` (or your port) and no `try_files` line. A `root`
  line elsewhere doesn't matter then.
- **Needs the edit below:** `location /` contains `try_files` (for example
  `try_files $uri $uri/ @node;`), or there is no `proxy_pass` in `location /`. Then nginx
  sends `public/index.html` itself and the slider never appears.

The edit: inside the `server { listen 443 ... }` block, above the other `location`
lines, add these two blocks (use the same port as your existing `proxy_pass`). Exact
`location =` matches win over every other block, so only the homepage changes:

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
   `listen 443` block. If your nginx has no `listen 443` server at all, stop and tell
   me: the fix is a free Cloudflare Origin Certificate.

2. **Real visitor IPs.** Without this, every visitor appears to come from a handful of
   Cloudflare addresses. The login limit (20 tries per 15 minutes per address) would
   then lock everyone out together, and the login log and visitor stats would show
   Cloudflare's addresses. Create `/etc/nginx/conf.d/cloudflare-realip.conf`:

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

   Your site config stays as it is. Files in `conf.d/` are loaded automatically on
   standard Ubuntu/Debian nginx; confirm with
   `sudo nginx -T 2>/dev/null | grep -c CF-Connecting-IP` (should print 1). Then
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
the old code cannot read the upgraded data):

```bash
pm2 stop tablo
cd /var/www
mv tablo tablo-failed-$(date +%F-%H%M)
mkdir tablo && tar -xzf ~/tablo-backups/tablo-YYYY-MM-DD-HHMM.tar.gz -C tablo
cd tablo/server && npm ci --omit=dev
pm2 restart tablo
```
