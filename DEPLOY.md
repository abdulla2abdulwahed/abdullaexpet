# Deploying TABLO to the VPS

Commands below assume the site lives in `/var/www/tablo` (the folder that contains
`public/` and `server/`) and runs under **pm2** with the name `tablo`. If yours differ,
replace those two things everywhere. Not sure? Run `pm2 list` to see the name, and
`pm2 show tablo` to see the folder.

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

The first line is new. The server already added `DATA_ENCRYPTION_KEY` on its first
start: **never delete or change it**, or two-factor sign-in stops working.

### C. Check the nginx config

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

If the site sits behind **Cloudflare** as well, tell me before deploying: the
rate limiter needs one setting changed for that.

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
6. Security headers check: `curl -sI https://tablorealestate.com | grep -iE "content-security|x-frame|strict-transport"`
   should print three lines.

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
