# Nightsky building

Building management for Nightsky Studios.

- **Client app** (`/`): anyone on the network reports a problem in a room or on a tagged item, with photos from their phone, and runs a room reset against that room's list.
- **Admin app** (`/admin`): open issues on the floor plan and grouped by room, issue status, notes and photos; rooms and their reset lists; assets with printable QR asset tags; the PAT testing list with due dates and a printable test sheet.

## Run it

```sh
docker compose up -d --build
```

Then open http://SERVER-IP:8093 (client) and http://SERVER-IP:8093/admin (admin).

**Change `ADMIN_PASS` in `docker-compose.yml` before first use.** The admin app and every admin API call need that sign-in. Set `CLIENT_USER`/`CLIENT_PASS` too if the client app shouldn't be open to everyone on the network.

Data lives in the `building-data` Docker volume: `/data/building.db` (SQLite) and `/data/photos/`. It survives rebuilds.

## First steps

1. Admin → **Settings**: set "Client app address for QR codes" to the address phones use (e.g. `http://192.168.30.10:8093`).
2. The rooms are pre-filled from the architect's floor plan (BW_500) with its room codes: stages ST-01–03, multifunction MF-01–06, green rooms GR-01–06, communal CS-01–08, fire escapes CS-09–13 and non-hireable NS-01–08. Rename, add or delete them under **Rooms**. Use "Draw on plan" on a room page to set where a room sits on the map.
   Databases created by the first version are migrated on start-up: matching rooms keep their ids, reset lists and history.
3. Add each room's **reset list** on its room page.
4. Add assets under **Assets** (use "Add several" for e.g. 20 chairs), tick them and **Print tags**. Label sizes: Avery L7160 / L7163 / L7651 A4 sheets, or 62×29 mm / 50×25 mm label-printer rolls. Print at 100%.
5. Tick "Needs PAT testing" on anything with a plug; the **PAT testing** page tracks what's due.

Scanning an asset tag opens the problem report for that item; scanning a room tag opens that room.

## How it fits together

- `server.js`: plain Node (no framework), node:sqlite doc store, same pattern as nightsky-repairs. The only npm dependency is `qrcode-generator`, served at `/vendor/qrcode.js`.
- `public/index.html`: client app. Only uses `/api/public/*`, which exposes rooms, reset lists, assets' names and open issue titles; it can create issues, reset checks and photo uploads, nothing else.
- `public/admin.html`: admin app. Loads everything from `/api/all` and polls `/api/rev` every 4 seconds.
- `public/style.css`: Nightsky styling shared with the repairs app.
- Photos are resized on the phone to 1600 px JPEG before upload. Only admins can view them.
- A room reset with missing items automatically logs an issue on that room. A failed PAT test can too.

### API

| Method | Path | Who | Does |
|---|---|---|---|
| GET | `/api/public/data` | client | Rooms, reset lists, assets, open issue titles |
| POST | `/api/public/report` | client | New issue `{roomId, assetId, title, desc, priority, photos[], reporter, contact}` |
| POST | `/api/public/reset` | client | Reset check `{roomId, checks:[{found}], notes, by}` |
| POST | `/api/public/photos` | client | Upload one image (raw body), returns `{id}` |
| GET | `/photos/{id}.jpg` | admin | Photo |
| GET | `/api/all`, `/api/rev` | admin | Everything / change counter |
| GET/PUT/PATCH/DELETE | `/api/{collection}/{id}` | admin | `rooms`, `assets`, `issues`, `pat`, `resets`, `config` |
| GET / POST | `/api/export`, `/api/import` | admin | Backup / restore (JSON; photos not included) |

## Updating on editor2

```powershell
cd C:\docker\nightsky-building
git pull
docker compose up -d --build
```
