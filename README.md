# Roulette Royale

Realistisk **multiplayer europæisk roulette** i browseren. Alle, der har linket, sidder ved det samme bord, ser det samme hjul snurre og kan chatte sammen.

> Kun for sjov. Man spiller med gratis chips (1.000 ved start) og ingen rigtige penge.

## Funktioner
- Europæisk hjul med 37 lommer i den rigtige rækkefølge. Hjulet er tegnet i canvas med træ, guld og krom, og kuglen kører modsat hjulet, bremser op og hopper ned i en lomme
- Alle indsatstyper: plein, split, street, carré, sixline, trio, første fire, dusin, kolonne, rød/sort, lige/ulige og 1-18/19-36
- Serveren bestemmer resultatet med `crypto.randomInt` og regner alle gevinster ud, så ingen kan snyde fra browseren
- Runder på 25 sekunder til indsatser, derefter spin og resultat
- Knapper til fortryd, ryd, gentag og dobbelt. Andre spilleres indsatser vises som farvede prikker
- Historik, statistik for rød/sort, spillerliste og chat
- Lydeffekter (genereret i browseren) og saldo, der bliver husket, hvis du genindlæser siden

## Kør lokalt
Kræver [Node.js](https://nodejs.org) 18 eller nyere.
```bash
npm install
npm start
```
Åbn http://localhost:3000. Åbn gerne to faneblade, så kan du se multiplayer virke.

## Læg det på GitHub
1. Opret et nyt repository på https://github.com/new (fx `roulette-royale`).
2. Upload filerne. Det letteste er at trække alle filer og mapper ind på repo-siden under *"uploading an existing file"*. Med git ser det sådan ud:
   ```bash
   git init
   git add .
   git commit -m "Roulette Royale"
   git branch -M main
   git remote add origin https://github.com/DIT-BRUGERNAVN/roulette-royale.git
   git push -u origin main
   ```
   Mappen `node_modules` skal **ikke** med (det sørger `.gitignore` for).

## Gør det online med Render
1. Log ind på https://render.com med din GitHub-konto.
2. Klik **New → Web Service** og vælg dit `roulette-royale` repository.
3. Indstillinger:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance type:** Free
4. Klik **Create Web Service**. Efter et par minutter får du en adresse som `https://roulette-royale-xxxx.onrender.com`, og den sender du til dine venner.

(Du kan også bruge **New → Blueprint**, som læser `render.yaml` automatisk.)

Hver gang du pusher til GitHub, opdaterer Render siden af sig selv.

### Godt at vide om Renders gratis plan
- Serveren går i dvale efter ca. 15 minutter uden besøg. Første besøg derefter tager 30-60 sekunder.
- Saldoer ligger i serverens hukommelse, så de nulstilles, når serveren genstarter eller går i dvale. Vil du gemme dem permanent, kan du tilføje en database (fx Render Postgres).

## Tilpas spillet
Øverst i `server.js` kan du ændre:
- `BETTING_MS` – hvor lang tid man har til at satse
- `START_BALANCE` – antal chips ved start
- `MAX_PER_SPOT` – maks indsats pr. felt

## Filer
```
server.js          spillogik og multiplayer (Express + Socket.io)
public/index.html  siden
public/style.css   design
public/client.js   hjul, kugle-animation, spillebord, lyd
render.yaml        opsætning til Render
```
