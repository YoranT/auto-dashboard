# Auto Dashboard voor Home Assistant

Een integratie die een dashboard aanmaakt dat **zichzelf opbouwt** uit je verdiepingen, ruimtes en entiteiten. Je hoeft niets in YAML te schrijven: installeren, toevoegen, klaar. Het werkt op elke Home Assistant-server en gebruikt alleen ingebouwde kaarten.

## Wat je krijgt

| Tabblad | Inhoud |
|---|---|
| **Home** | Begroeting (goedemorgen/-middag/-avond), personen, weer, favorieten (of scènes), "Nu aan" en "Let op" (open deuren/ramen, lekkage, rook…) |
| **Ruimtes** | Per verdieping een ruimtekaart; tik erop voor een eigen pagina met verlichting, scènes, klimaat, gordijnen, media, schakelaars, sloten, camera's en sensoren |
| **Media** | Alle mediaspelers per ruimte |
| **Klimaat** | Thermostaten, temperatuur en luchtvochtigheid per verdieping en ruimte, plus weerbericht |
| **Energie** | Alleen als het Energie-dashboard is ingesteld: verdeling, verbruik, zon, gas, water, apparaten |
| **Beveiliging** | Alarm, sloten, deuren/ramen en camera's |
| **Overig** | Bedienbare entiteiten die nog aan geen ruimte gekoppeld zijn |

Tabbladen zonder inhoud verschijnen niet.

## Wat er niet getoond wordt

- Entiteiten die je in Home Assistant **verborgen** hebt (en uitgeschakelde entiteiten)
- Configuratie- en diagnose-entiteiten (firmware, wifi-signaal enz.)
- Entiteiten of apparaten met het label **verbergen** (instelbaar)
- Ruimtes, entiteiten en tabbladen die je in de opties uitzet

## Installeren via HACS

1. HACS → menu ⋮ → **Aangepaste opslagplaatsen** → voeg de GitHub-URL van deze repository toe, type **Integratie**.
2. Zoek **Auto Dashboard**, installeer en herstart Home Assistant.
3. **Instellingen → Apparaten & diensten → Integratie toevoegen → Auto Dashboard**.
4. Kies naam, icoon en webadres (met een streepje, bijv. `huis-auto`). Het dashboard staat direct in de zijbalk.

Handmatig kan ook: kopieer `custom_components/auto_dashboard` naar je `config/custom_components/` en herstart.

## Tips

- **Favorieten:** geef een entiteit het label `favoriet` en hij staat op de Home-pagina.
- **Nieuwe apparaten** verschijnen vanzelf na het herladen van de pagina.
- **Volgorde** van verdiepingen en ruimtes volgt de volgorde in Home Assistant (Instellingen → Ruimtes).
- Heb je **navbar-card** (HACS) geïnstalleerd, dan krijg je automatisch dezelfde navigatiebalk onderin. Uit te zetten in de opties.
- Alleen de strategy gebruiken in een eigen dashboard kan ook: voeg `/auto_dashboard_static/auto-dashboard-strategy.js` toe (gebeurt automatisch door de integratie) en zet in de raw-config:

```yaml
strategy:
  type: custom:auto-dashboard
  favorite_label: favoriet
  hide_areas: [meterkast]
```

Het dashboard is alleen-lezen (het wordt steeds opnieuw gegenereerd). Wil je het daarna zelf aanpassen, kopieer dan de gegenereerde config via een normaal dashboard met dezelfde `strategy` en kies "Overnemen".

Minimaal Home Assistant 2025.1; nieuwere functies (compacte ruimtekaarten, trendgrafieken, volumeschuif) worden automatisch gebruikt als je versie ze ondersteunt.
