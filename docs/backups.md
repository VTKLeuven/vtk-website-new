# Back-ups en terugzetten

Wat er elke nacht naar Google Drive gaat, hoe je het aanzet, en hoe je iets
terughaalt. De kringkeuzes (versleuteling, hoe lang) staan in
`docs/design-decisions.md`, "Back-ups van de site".

| Wat                                          | Script                     | Wanneer | Waar in Drive                                      |
| -------------------------------------------- | -------------------------- | ------- | -------------------------------------------------- |
| Fotoalbums (Immich) en hun database          | `scripts/immich-backup.sh` | 03:00   | `Archive/immich` (`docs/immich-disaster-recovery.md`) |
| **Al de rest van de site** (dit document)    | `scripts/site-backup.sh`   | 01:30   | `Archive/website/<server>`                         |

Wat er **niet** in zit: wat niet bij deze repo hoort, ook al draait het op
dezelfde server (cursusdienst, Burgieclan, Career-Odoo, Outline, Plane, ...), en
wat bij een externe dienst staat (Mollie, Brevo, Google Workspace, Sentry).

## Wat er in staat

```text
Archive/website/liv/
├── README.txt                 niet versleuteld
└── encrypted/
    ├── runs/2026-12-03_013000/
    │   ├── vtk.sql.gz             de database van de site, uitleendienst en fakbar
    │   ├── umami.sql.gz           bezoekersstatistieken
    │   ├── vaultwarden.sql.gz     de wachtwoordkluis (items zijn zelf ook versleuteld)
    │   ├── vaultwarden-data.tar.gz
    │   ├── config.tar.gz          .env-bestanden, compose-bestand, Caddyfile, crontab
    │   └── manifest.txt           met de commit waarop de site toen draaide
    ├── bucket/                    spiegel van de S3-bucket
    └── bucket-removed/<run>/      wat die run niet meer in de bucket vond, of gewijzigd
```

Elke database in de Postgres van de site gaat mee, ook een die er later bijkomt.
De laatste 14 runs staan ook op de server zelf, in `backups/` (zonder de bucket).

Bewaard: elke run van de laatste 30 dagen, daarvoor de eerste van elke maand tot
ongeveer zes maanden terug. Verwijderde bestanden blijven even lang.

## Aanzetten op de server

Eenmalig, als gebruiker `it` in `/home/it/vtk-website-new`. De rclone-remote
`drive vtk:` bestaat daar al voor de fotoback-up.

1. Maak de wachtzin:
   ```bash
   STACK=deploy scripts/site-backup.sh --init
   ```
   **Bewaar ze meteen buiten deze server en buiten de wachtwoordkluis** (die
   draait op dezelfde server en zit zelf in deze back-up): op papier in de kluis
   op het bureau, of in een andere wachtwoordmanager, bij minstens twee mensen.
   Zonder die zin kan niemand de back-ups lezen.
2. Draai de eerste back-up met de hand. De bucket gaat dan volledig over, en
   Drive neemt maar een paar bestanden per seconde aan; dit kan uren duren.
   ```bash
   STACK=deploy nohup scripts/site-backup.sh >> /home/it/site-backup.log 2>&1 &
   tail -f /home/it/site-backup.log
   ```
3. Zet ze in de crontab (`crontab -e`):
   ```cron
   30 1 * * * cd /home/it/vtk-website-new && STACK=deploy scripts/site-backup.sh >> /home/it/site-backup.log 2>&1
   ```
4. Maak in Uptime Kuma een monitor van het type Push met een interval van 26 uur,
   en zet de URL als `SITE_BACKUP_HEARTBEAT_URL` in de `.env` van de server. Het
   script pingt ze enkel wanneer alles gelukt is. Zonder die monitor merkt
   niemand dat de back-up al weken faalt.

## Iets terughalen

Alles hieronder op de server, met `STACK=deploy`. Op een laptop kan `fetch` ook,
met de rclone-remote en de wachtzin, en met
`BACKUP_REMOTE="drive vtk:Archive/website/liv"`.

```bash
export STACK=deploy
scripts/site-restore.sh list            # welke nachten er zijn
scripts/site-restore.sh fetch latest    # of een naam uit de lijst
```

`fetch` downloadt naar `backups/from-drive/<run>/` en verandert verder niets.
Staat de nacht die je zoekt nog in `backups/` op de server, dan hoeft het niet
eens.

### Enkele records (het gewone geval)

Iemand wiste een evenement of een formulier. Draai dan **niet** de hele database
terug: alles wat sindsdien gebeurde (bestellingen, betalingen, shiften) is dan
weg. Laad de dump ernaast en kopieer wat je nodig hebt:

```bash
DB=vtk_terug scripts/db-restore.sh backups/from-drive/<run>/vtk.sql.gz
docker compose -f infra/docker-compose.yml exec postgres psql -U vtk -d vtk_terug
# klaar? Anders gaat ze elke nacht mee in de back-up:
docker compose -f infra/docker-compose.yml exec postgres dropdb -U vtk vtk_terug
```

### Eén bestand

```bash
scripts/site-restore.sh file images/<hex>.jpg     # of /api/media/images/<hex>.jpg
```

Zoekt in de spiegel en daarna in `bucket-removed/`, en schrijft het naar
`backups/from-drive/files/`. Laad het daarna opnieuw op in de site.

### De hele database

```bash
make backup                 # eerst de huidige stand, ook al is ze kapot
docker compose -f infra/docker-compose.yml stop web logistiek fakbar
scripts/db-restore.sh backups/from-drive/<run>/vtk.sql.gz
docker compose -f infra/docker-compose.yml start web logistiek fakbar
```

De webcontainer draait bij het starten de migraties die na die dump kwamen. Het
terugzetten gebeurt in één transactie: ze lukt helemaal of verandert niets.
Kijk daarna betalingen na in Mollie, want de site kent de betalingen van na de
dump niet meer. Zet daarna ook de bestanden terug die intussen verwijderd werden:

```bash
scripts/site-restore.sh bucket <run>
```

Dat voegt enkel toe wat ontbreekt; het overschrijft of verwijdert niets. Wat
sindsdien bewust verwijderd werd (op vraag van een lid bijvoorbeeld), komt mee
terug, net als in de database. Verwijder dat opnieuw.

### Een nieuwe server

1. Clone de repo en zet ze op de commit uit `manifest.txt`. Installeer Docker en
   rclone en maak de remote `drive vtk` opnieuw aan (`rclone config`, de gedeelde
   drive).
2. Zet de bewaarde wachtzin in `~/.config/vtk-backup/passphrase` (`chmod 600`).
   Draai **niet** `--init`: dat maakt een nieuwe.
3. `export STACK=deploy BACKUP_REMOTE="drive vtk:Archive/website/liv"`, en dan
   `scripts/site-restore.sh fetch latest`.
4. Pak `config.tar.gz` uit in de repo. `BETTER_AUTH_SECRET` moet dezelfde zijn:
   elk geheim in de database (S3, Google, de kluis) is ermee versleuteld.
   `infra/.env` is op de server een symlink naar `../.env`; leg die opnieuw.
5. Start enkel Postgres (`docker compose -f infra/docker-compose.yml up -d
   postgres`) en laad `vtk`, `umami` en `vaultwarden` met `scripts/db-restore.sh`.
6. Zet de kluisbestanden terug:
   ```bash
   docker compose -f infra/docker-compose.yml create vaultwarden
   docker run --rm -i -v infra_vaultwarden-data:/data alpine tar -C /data -xzf - \
     < backups/from-drive/<run>/vaultwarden-data.tar.gz
   ```
7. Start de rest. Is ook de bucket weg, maak dan een nieuwe, vul ze in bij
   Admin › IT en draai `scripts/site-restore.sh bucket latest`.
8. De fotoalbums: `docs/immich-disaster-recovery.md`.

## Vallen

- **Een back-up die nooit teruggezet werd, is een hoop.** Doe elk semester een
  `fetch latest` en laad ze als `DB=vtk_terug`.
- **Een wijziging aan `lib/secrets.ts` of aan de vorm van `s3.config`** moet ook
  in `scripts/s3-config.cjs`; `apps/web/test/siteBackup.test.ts` faalt anders.
- **Een dump van vóór de laatste migratie was tot december 2026 niet terug te
  zetten**: de `DROP`s van `pg_dump` kennen de nieuwere tabellen niet, en hun
  foreign keys hielden alles tegen. `db-restore.sh` gooit daarom eerst het hele
  schema weg, in dezelfde transactie, en weigert een dump zonder slotregel.
- **Hernoem of verplaats niets in `Archive/website`.** Drive-bestanden daar zijn
  de spiegel zelf; wat je er weghaalt, uploadt de volgende nacht opnieuw, maar
  een run is dan weg.
- **De bucket wordt niet gespiegeld wanneer ze leeg is**: dat is een foute
  configuratie, geen site zonder bestanden.
