# Exempelfiler (testdata)

Skapas med `npm run samples`. Alla namn och artiklar är påhittade.

| Fil | Format | Visar |
|---|---|---|
| Beställning 40-2191 Ståhlbergs.pdf | PDF | Orderhuvud + 6 rader, en rad saknar pris → avvikelse |
| Avrop_december_Nordverk.xlsx | Excel | Huvud ovanför tabellen, summeringsrad ignoreras |
| Orderlista_Kvarnby.xls | Excel (äldre .xls) | Två ordrar i samma tabell, en rad saknar pris |
| Ordrar_Vanerns_Plat.csv | CSV | Semikolon och svenska decimaler |
| Order_40-2186_Lindo.xml | XML | Nästlad kund och rader |
| ORDERS_D96A_2611.edi | EDIFACT | ORDERS D96A |
| Order_40-2190_Bergsmek.txt | Text | E-postbeställning, leveransdatum före orderdatum → hög avvikelse |
| Prislista_ritning_rev3.dwg | Okänt | Stoppas vid steget Format |
| Prognos_4711_20261113.xml | Prognos, XML (Monitor FORECAST401) | Första prognosen från kund 4711 |
| Prognos_4711_20261120.xml | Prognos, XML | Nästa version: ökning, ny och borttagen artikel, försenad rad → jämförelse |
| Leveransplan_90017_Sjovik.pdf | Prognos, PDF | Leveransplan med artikelsummor, en summa stämmer inte, en rad försenad |
| Forecast_export_700123.xlsx | Prognos, Excel | Lång tabell med föregående antal, två mottagare, kund saknas i filen |
| Prognos_veckor_Bruksgjuteriet.xlsx | Prognos, Excel | En kolumn per vecka, årsskifte efter v52 |
