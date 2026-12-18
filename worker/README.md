# Trøt Strava-backend

Een kleine Cloudflare Worker die Trøt met Strava verbindt. De Strava-tokens blijven op de server, in Cloudflare KV. De app krijgt alleen een willekeurige sessiecode, en ook die bewaart de server alleen als hash.

| Pad | Wat |
|---|---|
| `GET /auth/start?return=<url>` | stuurt de loper naar Strava om toestemming te geven |
| `GET /auth/callback` | Strava stuurt hierheen terug: de code wordt tegen tokens gewisseld, de app krijgt `#strava=<sessie>` |
| `GET /api/activities?first=100` | laatste activiteiten, in het formaat van de oude connector |
| `GET /api/best-efforts?years=2025,2026` | beste 5K, 10K en halve marathon uit je runs (zie beperkingen) |
| `POST /auth/logout` | wist de tokens en trekt de toegang bij Strava in |

## Online zetten via GitHub Actions (aanbevolen)

De workflow `.github/workflows/deploy-worker.yml` zet de worker online bij elke push naar `main` die iets in `worker/` verandert. Je kunt hem ook met de hand starten: tabblad **Actions** → **Worker online zetten** → **Run workflow**. De KV-opslag maakt hij zelf aan.

Eenmalig:

1. **Strava-app** op <https://www.strava.com/settings/api>: vul voorlopig `localhost` in als *Authorization Callback Domain*. Noteer de **Client ID** en de **Client Secret**.
2. **Cloudflare** (gratis account op <https://dash.cloudflare.com>):
   - Open één keer **Workers & Pages**, zodat je account een `workers.dev`-adres krijgt.
   - Maak bij **My Profile → API Tokens → Create Token** een token met het sjabloon **Edit Cloudflare Workers**.
3. **GitHub**, in de repo bij **Settings → Secrets and variables → Actions → New repository secret**:
   - `CLOUDFLARE_API_TOKEN`: het token van stap 2
   - `STRAVA_CLIENT_ID`: de Client ID
   - `STRAVA_CLIENT_SECRET`: de Client Secret
4. Start de workflow (zie hierboven). De samenvatting van de run toont het adres van je worker.
5. Zet dat domein (zonder `https://`) als *Authorization Callback Domain* in je Strava-app, en het volledige adres in `index.html` bij `var TROT_API=''`.

Heeft je token toegang tot meer dan één Cloudflare-account, voeg dan ook `CLOUDFLARE_ACCOUNT_ID` toe als secret.

## Met de hand instellen

Je hebt een gratis Cloudflare-account en Node.js nodig.

1. **Strava-app maken** op <https://www.strava.com/settings/api>.
   - *Authorization Callback Domain*: vul eerst `localhost` in. Na stap 5 zet je hier het domein van je worker, bijvoorbeeld `trot-strava.jouwnaam.workers.dev`.
   - Noteer de **Client ID** en de **Client Secret**.
2. **Installeren en inloggen** in deze map:
   ```bash
   cd worker && npm install && npx wrangler login
   ```
3. **Opslag aanmaken:**
   ```bash
   npx wrangler kv namespace create TROT_KV
   ```
   Zet de `id` uit het antwoord in `wrangler.toml` bij `[[kv_namespaces]]`.
4. **Client ID** in `wrangler.toml` bij `STRAVA_CLIENT_ID`. Controleer `ALLOWED_ORIGINS`: daar moet het adres van je app bij staan (standaard `https://lauvc1992.github.io`).
5. **Geheim instellen en online zetten:**
   ```bash
   npx wrangler secret put STRAVA_CLIENT_SECRET
   ```
   ```bash
   npx wrangler deploy
   ```
   Wrangler toont het adres, bijvoorbeeld `https://trot-strava.jouwnaam.workers.dev`.
6. Zet dat domein (zonder `https://`) als **Authorization Callback Domain** in je Strava-app.
7. Zet het volledige adres in `index.html` bij `var TROT_API='';` (zonder `/` op het einde), commit en push.

## Lokaal testen

Zet `STRAVA_CLIENT_SECRET=...` in een bestand `.dev.vars` (wordt niet gecommit) en start:

```bash
npx wrangler dev
```

Zet `TROT_API` dan tijdelijk op `http://localhost:8787` en serveer de app op `http://localhost:8000`.

## Goed om te weten

- **Eén atleet tot Strava je app goedkeurt.** Een nieuwe Strava-app werkt eerst alleen met jouw eigen account. Wil je andere lopers laten koppelen, dan vraag je een beoordeling aan via de Strava-ontwikkelaarspagina.
- **Limieten van Strava.** Elke app heeft een limiet per kwartier en per dag. Best efforts staan niet in de lijst met activiteiten, dus de worker haalt per run de details op. Dat zijn hoogstens 15 runs per verzoek, en de uitkomst wordt bewaard. Bij veel runs vult het overzicht zich dus over een paar synchronisaties aan (`pending` in het antwoord).
- **iPhone-app op het beginscherm.** iOS opent de Strava-toestemming soms in Safari in plaats van in de geïnstalleerde app. Dan komt de koppeling in Safari terecht. Test dit op je toestel. Lukt het niet, koppel dan één keer via Safari.
- Volg de [Strava-merkrichtlijnen](https://developers.strava.com/guidelines/) als je de app breder deelt (o.a. de "Connect with Strava"-knop en "Powered by Strava").
