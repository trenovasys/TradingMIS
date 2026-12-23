# Deploying to Hostinger (Node.js Web App)

Written from Hostinger's documentation as read in December 2026, and rehearsed on a local machine.
It has **not** been deployed to Hostinger yet, so follow the checks in step 5.

The NestJS server serves both the API (`/api`) and the React screens, so one Node.js website is all you need.

## 1. Create the database

In hPanel: **Websites → Manage site → Databases**. Create a MySQL database and user with a strong password.
Note the full database and user names (Hostinger adds a prefix such as `u123456789_`).

## 2. Create the Node.js app

Add a website, choose the Node.js web app option, and connect this GitHub repository (branch `main`).
Set the build settings by hand:

| Setting | Value |
|---|---|
| Framework preset | Express (NestJS runs on it) |
| Root directory | `/` |
| Node.js version | 22 |
| Package manager | npm |
| Build command | None: `npm install` builds the app |
| Output directory | leave empty |
| Entry file | `backend/dist/main.js` |

Do not pick the NestJS preset: it deploys only the backend, and the React screens would be missing.

## 3. Environment variables

| Name | Value |
|---|---|
| `DB_HOST` | `127.0.0.1` (not `localhost`) |
| `DB_PORT` | `3306` |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | from step 1 |
| `DB_SYNC` | `true` for the first start on an empty database, then `false` (see below) |
| `JWT_SECRET` | at least 32 random characters |
| `SEED_PASSWORD` | at least 10 characters, used to create the first accounts |
| `APP_TIMEZONE` | `Asia/Karachi` |
| `ATTACHMENTS_DIR` | `/home/<username>/domains/<your-domain>/attachments` |

Do not set `PORT`.

To make a random `JWT_SECRET`, run this on your computer:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`ATTACHMENTS_DIR` matters. Hostinger replaces the app's folders on every deployment, so uploaded documents
kept inside them would be lost. Use a folder outside `hbuilds` and `public_html`.

## 4. Deploy

Deploy, then open **Runtime Logs**. You should see `Nest application successfully started` and
`Uploaded documents are kept in ...` with the folder you chose.

### Starting with an empty database

1. Deploy with `DB_SYNC=true`. The tables and these accounts are created:
   `owner`, `accountant`, `sales`, `storekeeper`, `importdesk`.
2. Change `DB_SYNC` to `false` and redeploy.
3. Change every password (step 6). All five accounts start with the same one.

### Moving the data from the Java version

The new app reads the Java app's MySQL tables as they are.

1. Stop using the Java app, so nothing changes during the move.
2. Export its database (`mysqldump`, or phpMyAdmin → Export): the `app_user` table and every `mis_` table.
3. Import the file into the Hostinger database with phpMyAdmin.
4. Copy the Java app's attachments folder into `ATTACHMENTS_DIR`.
5. Deploy with `DB_SYNC=false`. **Never use `true` on this data**; the app refuses to start if you do.
6. Change every password (step 6). Accounts keep the passwords they had in the Java version.

If your Java app ran on its built-in H2 database instead of MySQL, this export does not apply.

## 5. Check it works

- Your domain opens the login page over `https`.
- Sign in as `owner`; the dashboard and a report load.
- Refresh the page on `/products`: it should still show the app.
- **Attachments:** upload a document to a shipment, press **Redeploy**, then download it again.
  If it is gone, the folder is not safe: do not rely on attachments until that is solved.
- After moving data: compare the dashboard, trial balance and balance sheet with the Java app.

## 6. Change passwords

The app has no screen for this. On your computer, in the `backend` folder (after `npm ci`):

```powershell
node scripts/password-sql.js owner
```

It asks for the new password (which shows as you type) and prints an `UPDATE` statement.
Run that in phpMyAdmin on the Hostinger database. Repeat for each account.

To block an account you do not use:

```sql
UPDATE app_user SET active = 0 WHERE username = 'importdesk';
```

## Updates and backups

- Pushing to `main` redeploys automatically when the app is connected to GitHub.
- Back up the database **and** the attachments folder.

## If something fails

| Symptom | Likely cause |
|---|---|
| `Access denied for user ...@'::1'` | `DB_HOST` is `localhost`; use `127.0.0.1` |
| `... must be set` in the logs | An environment variable is missing or too short |
| `This database was made by the Java version` | Set `DB_SYNC=false` |
| `Table ... doesn't exist` on an empty database | `DB_SYNC` was not `true` on the first start |
| Login page does not appear | Root directory or framework preset differs from step 2 |
| Build fails | Open the build log under **Deployments** |

## Hostinger documentation

- [Build settings](https://docs.hostinger.com/node.js/build-settings)
- [Environment variables](https://docs.hostinger.com/node.js/environment-variables)
- [File structure](https://docs.hostinger.com/node.js/file-structure)
- [Connecting MySQL](https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/)

## Comparing with the Java version

`backend/test/compare-java.js` runs the same business on both apps and lists every difference.
On empty databases (361 calls) and on one database made by the Java app (209 calls) it found none, apart from
what it deliberately ignores: database ids between separate databases, the order of a product's extra units,
and the dashboard's added `recent[].day` field. The usage is at the top of the file.
