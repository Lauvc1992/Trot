# Trøt: projectbrief voor Claude Code

Trøt is een Nederlandstalige loopcoach-app (vanilla JS, één index.html, geen build). Ze maakt een schema per week en dag voor een gekozen doel (afstand verplicht, tijd optioneel, weg of trail met D+), rekent een prognose (Riegel, trailtoeslag, volumecorrectie), waarschuwt voor overbelasting en vinkt trainingen af via Strava.

## Huidige staat
- index.html draaide als claude.ai-artifact. Het gebruikt daar `window.claude.use('mcp'|'db'|'user'|'downloads')`. Buiten claude.ai bestaan die niet: opslag valt terug op localStorage en bestandsdownload werkt niet.
- Strava buiten claude.ai: Cloudflare Worker in `worker/` (zie worker/README.md). `TROT_API` in index.html wijst naar de worker; leeg = Strava uit. De app bewaart alleen een sessie-ID (`trot.strava.sid` in localStorage), tokens staan in KV. Binnen claude.ai blijft de MCP-connector gebruikt.
- Kleuren: navy #0F2747, blauw #2D9CDB, geel #F2C94C, achtergrond #F3F5FA.
- Strava-vormen (uit de echte connector): list_activities geeft `{activities:[{id,name,sport_type,start_local,summary:{distance(m),moving_time(s),elevation_gain}}]}`.

## Doel van deze verhuizing (volgorde)
1. Hosten (Cloudflare Pages / Netlify / GitHub Pages) zodat de link zonder claude.ai-login werkt; manifest.json en sw.js zijn al aanwezig (installeerbaar op de telefoon).
2. Strava OAuth: kleine backend (bijv. serverless functie) die code tegen token wisselt en /athlete/activities en best efforts ophaalt. Vervang `stravaCall` in index.html door fetch naar die functie. Tokens nooit in de client bewaren.
3. Oefeningmedia: map /media met eigen korte video's (mp4, <3 MB) of afbeeldingen per oefening; vervang de YouTube-zoeklinks in `EX` door een ingebed element.
4. Parcoursimport: GPX uploaden bij het doel, afstand en D+ berekenen, profiel gebruiken voor hellingtraining.
5. Meer ontwerp (Runna-achtige schermen), accounts en opslag (bijv. Supabase), Garmin-koppeling pas als de goedkeuring er is.

## Regels
- Geen medisch advies; waarschuwingen blijven richtlijnen.
- Houd de wetenschappelijke uitleg (Methode-blok) eerlijk: eigen vuistregels als vuistregel benoemen.
- Test altijd met een nieuw account (onboarding) en met de Trail des Celtes-preset (47 km, 1600 D+, 16 mei 2027).
