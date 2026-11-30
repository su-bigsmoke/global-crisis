# Geography, regions and alliance membership

Generated from `shared/regions.json`, `shared/membership.json` and `shared/geo/countries.json`. Edit those files, then run `npm run geo -- PATH/TO/ne_50m_admin_0_countries.geojson` to rebuild map data.

## Data source and licence

- Country boundaries, coastlines, names and ISO codes: **Natural Earth Admin 0 – Countries, 1:50m, v5.1.1** ([naturalearthdata.com](https://www.naturalearthdata.com), source repository [nvkelso/natural-earth-vector](https://github.com/nvkelso/natural-earth-vector)). Natural Earth is in the **public domain**; no permission or attribution is required, though the game credits it on the start screen.
- Projection: **Equal Earth** (Šavrič, Patterson, Jenny 2018), computed in `scripts/build-geo.py` with the published formulas. The map is pre-projected to SVG paths (`public/geo/world.json`, ~409 KB, ~125 KB gzipped) and bundled with the app: no tile server, map API or key is needed, and nothing external is fetched at runtime.
- Simplification: Douglas–Peucker at 0.35 map units on a 2000-unit-wide map. Region outlines are derived from shared country borders before simplification.
- Country identifiers: ISO 3166-1 alpha-2 (`iso2`), with alpha-3 (`iso3`) and numeric codes stored alongside. Natural Earth's `ISO_A2_EH` field is used so France and Norway get their real codes. Entities without an ISO code use `X-` plus the Natural Earth `ADM0_A3` code (`X-SOL`, `X-CYN`, `X-KAS`, `X-IOA`, `X-ATC`). Kosovo uses the widely used user-assigned code `XK`.

## Classification policy

| Status | Meaning in the game | Examples |
|---|---|---|
| `un_member` | Playable: carries influence, alignment and counts towards regional control | All 193 UN member states |
| `observer` | Shown and inspectable, neutral, not ownable | Vatican City, Palestine |
| `partially_recognised` | Shown and inspectable, neutral, not ownable | Kosovo, Taiwan |
| `disputed` | Natural Earth draws it separately; neutral, not ownable | Western Sahara, Somaliland, Northern Cyprus, Siachen Glacier |
| `dependency` | Overseas or dependent territory; neutral, not ownable, tagged with the nearest region for display | Greenland, Puerto Rico, New Caledonia, Falkland Islands, Hong Kong |
| `unassigned` | Not part of any region | Antarctica |

The game takes no position on sovereignty. Boundaries follow Natural Earth's de facto depiction. Overseas departments that Natural Earth includes in the parent country's polygon (for example French Guiana within France) are drawn with that country.

## The 22 strategic regions

| ID | Region | Countries | # | Associated territories | Adjacent |
|---|---|---|---|---|---|
| REGION_001 | North America | United States, Canada | 2 | Greenland, Bermuda, Saint Pierre and Miquelon | 002, 006, 010 |
| REGION_002 | Central America and the Caribbean | Mexico, Guatemala, Belize, Honduras, El Salvador, Nicaragua, Costa Rica, Panama, Cuba, Jamaica, Haiti, Dominican Republic, Bahamas, Trinidad and Tobago, Barbados, Antigua and Barbuda, Dominica, Grenada, Saint Kitts and Nevis, Saint Lucia, Saint Vincent and the Grenadines | 21 | Puerto Rico, United States Virgin Islands, Anguilla, Cayman Islands, British Virgin Islands, Turks and Caicos Islands, Montserrat, Aruba, Curaçao, Saint-Martin, Saint-Barthélemy, Sint Maarten | 001, 003, 004 |
| REGION_003 | Andean South America | Colombia, Venezuela, Ecuador, Peru, Bolivia | 5 | — | 002, 004, 005 |
| REGION_004 | Brazil and the Guianas | Brazil, Guyana, Suriname | 3 | — | 002, 003, 005, 015 |
| REGION_005 | Southern Cone | Argentina, Chile, Uruguay, Paraguay | 4 | Falkland Islands / Malvinas, South Georgia and the Islands | 003, 004, 018 |
| REGION_006 | Northern Europe | United Kingdom, Ireland, Iceland, Norway, Sweden, Finland, Denmark, Estonia, Latvia, Lithuania | 10 | Jersey, Guernsey, Isle of Man, Faeroe Islands, Åland Islands | 001, 007, 009, 010 |
| REGION_007 | Western Europe | France, Germany, Belgium, Netherlands, Luxembourg, Switzerland, Austria, Liechtenstein, Monaco | 9 | — | 006, 008, 009, 014 |
| REGION_008 | Southern Europe | Portugal, Spain, Andorra, Italy, San Marino, Malta, Greece, Cyprus | 8 | Vatican City, Northern Cyprus | 007, 009, 012, 014 |
| REGION_009 | Central Europe and the Balkans | Poland, Czechia, Slovakia, Hungary, Slovenia, Croatia, Bosnia and Herzegovina, Serbia, Montenegro, North Macedonia, Albania, Romania, Bulgaria | 13 | Kosovo | 006, 007, 008, 010, 012 |
| REGION_010 | Russia and Eastern Europe | Russia, Ukraine, Belarus, Moldova | 4 | — | 001, 006, 009, 011, 020 |
| REGION_011 | Caucasus and Central Asia | Georgia, Armenia, Azerbaijan, Kazakhstan, Uzbekistan, Turkmenistan, Kyrgyzstan, Tajikistan | 8 | — | 010, 012, 019, 020 |
| REGION_012 | Middle East | Turkey, Syria, Lebanon, Israel, Jordan, Iraq, Iran | 7 | Palestine | 008, 009, 011, 013, 014, 019 |
| REGION_013 | Arabian Peninsula | Saudi Arabia, Yemen, Oman, United Arab Emirates, Qatar, Bahrain, Kuwait | 7 | — | 012, 014, 017, 019 |
| REGION_014 | North Africa | Morocco, Algeria, Tunisia, Libya, Egypt | 5 | Western Sahara | 007, 008, 012, 013, 015, 016, 017 |
| REGION_015 | West Africa | Mauritania, Senegal, Gambia, Guinea-Bissau, Guinea, Sierra Leone, Liberia, Côte d'Ivoire, Ghana, Togo, Benin, Nigeria, Burkina Faso, Mali, Niger, Cabo Verde | 16 | Saint Helena | 004, 014, 016 |
| REGION_016 | Central Africa | Chad, Cameroon, Central African Republic, Equatorial Guinea, Gabon, Republic of the Congo, DR Congo, São Tomé and Principe | 8 | — | 014, 015, 017, 018 |
| REGION_017 | East Africa and the Horn | Sudan, South Sudan, Eritrea, Ethiopia, Djibouti, Somalia, Kenya, Uganda, Rwanda, Burundi, Tanzania | 11 | Somaliland | 013, 014, 016, 018 |
| REGION_018 | Southern Africa | Angola, Zambia, Malawi, Mozambique, Zimbabwe, Botswana, Namibia, South Africa, Lesotho, Eswatini, Madagascar, Mauritius, Comoros, Seychelles | 14 | — | 005, 016, 017, 022 |
| REGION_019 | South Asia | India, Pakistan, Afghanistan, Bangladesh, Nepal, Bhutan, Sri Lanka, Maldives | 8 | British Indian Ocean Territory, Siachen Glacier | 011, 012, 013, 020, 021 |
| REGION_020 | East Asia | China, Mongolia, Japan, South Korea, North Korea | 5 | Taiwan, Hong Kong, Macao | 010, 011, 019, 021, 022 |
| REGION_021 | Southeast Asia | Myanmar, Thailand, Laos, Cambodia, Vietnam, Malaysia, Singapore, Brunei, Indonesia, Philippines, Timor-Leste | 11 | Australian Indian Ocean Territories | 019, 020, 022 |
| REGION_022 | Oceania | Australia, New Zealand, Papua New Guinea, Fiji, Solomon Islands, Vanuatu, Samoa, Tonga, Kiribati, Tuvalu, Nauru, Palau, Micronesia, Marshall Islands | 14 | Northern Mariana Islands, Guam, American Samoa, Niue, Cook Islands, Pitcairn Islands, Wallis and Futuna Islands, French Polynesia, New Caledonia, Norfolk Island, Ashmore and Cartier Islands | 018, 020, 021 |

Total: 193 UN member states, each in exactly one region (enforced by `tests/geo.test.js`).

### Region profiles

| Region | Strategic importance (1–5) | Economy | Trade |
|---|---|---|---|
| North America | 5 | Largest consumer market, finance, technology, agriculture, energy | North Atlantic, Trans-Pacific, Panama approaches |
| Central America and the Caribbean | 3 | Manufacturing, tourism, agriculture, Panama transit | Panama Canal, Caribbean sea lanes |
| Andean South America | 3 | Mining, hydrocarbons, agriculture | Pacific coast ports, Panama approaches |
| Brazil and the Guianas | 4 | Agribusiness, iron ore, offshore oil, Amazon resources | South Atlantic |
| Southern Cone | 3 | Grain, beef, copper, lithium | South Atlantic, Strait of Magellan |
| Northern Europe | 4 | Finance, North Sea energy, shipping, technology | North Atlantic, Baltic Sea, Arctic routes |
| Western Europe | 5 | Industry, finance, logistics hubs | Rhine corridor, Channel ports, Mediterranean |
| Southern Europe | 4 | Manufacturing, tourism, Mediterranean shipping | Gibraltar, Mediterranean, Suez approaches |
| Central Europe and the Balkans | 3 | Manufacturing, transit corridors, agriculture | Danube, Adriatic, Black Sea |
| Russia and Eastern Europe | 5 | Energy, grain, metals, heavy industry | Black Sea, Northern Sea Route, overland Eurasia |
| Caucasus and Central Asia | 3 | Oil, gas, uranium, pipelines | Caspian Sea, overland Eurasian corridors |
| Middle East | 4 | Oil, gas, manufacturing, transit | Bosporus, Suez approaches, Persian Gulf |
| Arabian Peninsula | 4 | Oil, gas, sovereign investment, logistics | Strait of Hormuz, Bab-el-Mandeb, Red Sea |
| North Africa | 3 | Energy exports, phosphates, Suez revenue | Suez Canal, Mediterranean, Trans-Saharan routes |
| West Africa | 3 | Oil, cocoa, gold, fisheries | Gulf of Guinea, South Atlantic |
| Central Africa | 3 | Cobalt, copper, timber, oil | Congo River, Gulf of Guinea |
| East Africa and the Horn | 3 | Agriculture, ports, regional logistics | Red Sea, Bab-el-Mandeb, Indian Ocean |
| Southern Africa | 3 | Platinum, gold, diamonds, coal, agriculture | Cape route, Mozambique Channel |
| South Asia | 4 | Services, textiles, pharmaceuticals, agriculture | Arabian Sea, Bay of Bengal |
| East Asia | 5 | Manufacturing, electronics, shipbuilding, finance | East China Sea, Trans-Pacific, overland Eurasia |
| Southeast Asia | 4 | Electronics, palm oil, rubber, shipping | Strait of Malacca, South China Sea |
| Oceania | 3 | Iron ore, coal, LNG, agriculture, fisheries | South Pacific, Coral Sea, Indian Ocean |

## Alliance membership (starting alignment)

Membership is set per country and is independent of the regions: one region can hold members of several alliances, and every alliance spans several continents. Influence values start at 70 (founding), 60 (member), 45 (partner); contested countries start at 46/40 between two alliances; everyone else starts neutral with 4–12 influence for each alliance. Alignment changes in play through outreach, subversion and collapse.

| Alliance | Founding | Members | Partners |
|---|---|---|---|
| **WATO** | United States, Canada, United Kingdom, Portugal, Norway, Iceland | Ireland, Netherlands, Belgium, Luxembourg, Denmark, Finland, Estonia, Latvia, Lithuania, Morocco, Senegal, Chile, Uruguay | Côte d'Ivoire, Ghana, Panama, Costa Rica, Dominican Republic, Guatemala, Jamaica, Bahamas, Trinidad and Tobago |
| **EAC** | China, Japan, South Korea, Singapore | Vietnam, Philippines, Malaysia, Thailand, Australia, New Zealand, Bangladesh, Sri Lanka, Kenya, Tanzania, United Arab Emirates, Oman | Papua New Guinea, Fiji, Ethiopia, Rwanda, Uganda, Mauritius, Maldives, Cambodia, Laos, Qatar, Brunei, Timor-Leste |
| **SCC** | Brazil, India, South Africa, Argentina | Spain, Italy, Greece, Peru, Bolivia, Paraguay, Ecuador, Angola, Namibia, Botswana, Nigeria, Egypt, Saudi Arabia, Algeria | Guyana, Suriname, Zambia, Zimbabwe, Mozambique, Cameroon, Gabon, Tunisia, Madagascar, Malta, Cyprus, Nepal |
| **CEC** | Germany, France, Russia, Kazakhstan | Austria, Hungary, Slovakia, Czechia, Romania, Bulgaria, Serbia, Belarus, Georgia, Azerbaijan, Uzbekistan, Turkmenistan, Iran, Iraq, Pakistan, Mongolia | Kyrgyzstan, Tajikistan, Armenia, Kuwait, Moldova, Montenegro, North Macedonia, Albania |

**Contested at the start:** Mexico (WATO vs EAC); Indonesia (EAC vs SCC); Turkey (CEC vs SCC); Ukraine (WATO vs CEC); Poland (CEC vs WATO); Venezuela (SCC vs CEC); DR Congo (SCC vs EAC); Bahrain (WATO vs SCC).

**Neutral / independent at the start (71):** Afghanistan, Andorra, Antigua and Barbuda, Barbados, Belize, Benin, Bhutan, Bosnia and Herzegovina, Burkina Faso, Burundi, Cabo Verde, Central African Republic, Chad, Colombia, Comoros, Croatia, Cuba, Djibouti, Dominica, El Salvador, Equatorial Guinea, Eritrea, Eswatini, Gambia, Grenada, Guinea, Guinea-Bissau, Haiti, Honduras, Israel, Jordan, Kiribati, Lebanon, Lesotho, Liberia, Libya, Liechtenstein, Malawi, Mali, Marshall Islands, Mauritania, Micronesia, Monaco, Myanmar, Nauru, Nicaragua, Niger, North Korea, Palau, Republic of the Congo, Saint Kitts and Nevis, Saint Lucia, Saint Vincent and the Grenadines, Samoa, San Marino, Seychelles, Sierra Leone, Slovenia, Solomon Islands, Somalia, South Sudan, Sudan, Sweden, Switzerland, Syria, São Tomé and Principe, Togo, Tonga, Tuvalu, Vanuatu, Yemen.

### Balance at the start

| Alliance | Countries | Economic weight (sum of 1–5 tiers) | Regions controlled at start |
|---|---|---|---|
| WATO | 28 | 108 | 3 |
| EAC | 28 | 103 | 5 |
| SCC | 30 | 103 | 6 |
| CEC | 28 | 95 | 4 |

At the start 3 regions are contested and 1 uncontrolled. SCC holds the most regions but they are lower in value; WATO holds the fewest but the richest. Scores measure each alliance against its own starting position.

## Trade routes

| Route | Kind | Regions |
|---|---|---|
| North Atlantic | sea | North America → Northern Europe |
| Channel and Rhine corridor | sea | Northern Europe → Western Europe |
| Panama Canal approaches | sea | North America → Central America and the Caribbean → Andean South America |
| South Atlantic | sea | Brazil and the Guianas → West Africa |
| Cape route | sea | Southern Cone → Southern Africa → West Africa |
| Gibraltar and the Mediterranean | sea | Southern Europe → North Africa |
| Suez and the Red Sea | sea | North Africa → Arabian Peninsula → East Africa and the Horn |
| Bosporus and the Black Sea | sea | Middle East → Central Europe and the Balkans → Russia and Eastern Europe |
| Strait of Hormuz | sea | Arabian Peninsula → Middle East → South Asia |
| Strait of Malacca | sea | South Asia → Southeast Asia → East Asia |
| Trans-Pacific | sea | North America → East Asia |
| Coral Sea and South Pacific | sea | Oceania → Southeast Asia |
| Baltic and Danube corridor | land | Northern Europe → Central Europe and the Balkans → Western Europe |
| Eurasian land bridge | land | East Asia → Caucasus and Central Asia → Russia and Eastern Europe → Central Europe and the Balkans |
| Caspian energy corridor | land | Caucasus and Central Asia → Middle East |
| Trans-Saharan routes | land | North Africa → West Africa → Central Africa |
| Great Lakes and Congo corridor | land | Central Africa → East Africa and the Horn → Southern Africa |
| Andes and Amazon corridor | land | Andean South America → Brazil and the Guianas → Southern Cone |
