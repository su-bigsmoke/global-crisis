# GLOBAL CRISIS — rules specification (v0.2.0)

All numbers live in `shared/rules.js` and `server/engine/*`. All organisations and threat mechanics are fictional; "pressure" is an abstract crisis indicator, never a real pathogen or method.

## Match structure

| | |
|---|---|
| Players | 6–10 humans. With AI fill on (default), the host can start with fewer and AI delegates take empty organisations. |
| Organisations | Four alliances (WATO, EAC, SCC, CEC) and two networks (FTM, PLF). Max two delegates per organisation. |
| Length | 12 rounds in 4 epochs of 3 rounds. Order phase 3 minutes by default (1–5 configurable). Summits of 90 s before rounds 4, 7 and 10. About 45–60 minutes. |
| Action points | 2 per delegate per round (1 in emergency administration; an exposed double agent loses 1 the next round). |
| Funds | Shared by the organisation. Alliances start with 10, networks with 8. |

**Allocation.** Delegates who picked an organisation keep it. Others fill empty organisations first (alliances, then networks), then join alliances with a single delegate. With 6 players there is one per organisation; players 7–10 become the second delegate of WATO, EAC, SCC, CEC in that order. Two-delegate organisations have a Director and an Envoy.

## Round loop

1. **Intelligence update** — each organisation receives its private report from the previous resolution; global event (from round 4: even rounds in epoch II, every round in epochs III–IV).
2. **Summit** (rounds 4, 7, 10 only) — negotiation only; treaties signed here give both parties +2 reputation.
3. **Orders** — delegates submit secret orders until the timer ends or every connected human is ready. Orders can be cancelled until then. AP and funds are reserved at submission.
4. **Resolution** (server, simultaneous) — all orders resolve together in a fixed phase order; within a phase, organisation order then order id. Results never depend on who submitted first.
5. **World update, collapse/recovery, treaty upkeep, control, income.**
6. **Map update and new round.** Diplomacy and chat are open throughout.

### Resolution phases

| Phase | Actions |
|---|---|
| 1 | Conceal, Counterintelligence |
| 2 | Investigate, Infiltrate, Covert disclosure |
| 3 | Stabilise, Develop, Outreach, Assistance, Research, Recovery |
| 4 | Organise, Agitate, Subvert, Raise resources |
| 5 | Internal investigation (accusation) |
| 6 | Cells add pressure (epoch II: 1.5 per cell, III–IV: 2.5 per cell +1), pressure spreads to calmer neighbours above 70 (II) or 60 (III–IV), stability drifts with pressure, intelligence decays (5 in epoch I, 10 after) |
| 7 | Collapse and recovery checks |
| 8 | Treaty transfers, leaks, expiry |
| 9 | Country alignment and region control recomputed |
| 10 | Income; next round or end |

## Action catalogue

| Action | Side | AP | Funds | Target | Effect |
|---|---|---|---|---|---|
| Investigate | Alliance | 1 | 0 | Region | Coverage +25 (WATO +35). At 50+ you see cells; detected networks gain exposure. With research 3+, pressure −5. |
| Counterintelligence | Alliance | 1 | 1 | Region | Network actions there are halved this round; removes one unconcealed cell per network. |
| Stabilise | Alliance | 1 | 2 | Region | Stability +12 (CEC +16), confidence +5; halved in a collapsed region. |
| Develop infrastructure | Alliance | 1 | 3 (EAC 2) | Region | Infrastructure +12. Infrastructure damps pressure growth (×(1 − infra/250)). Not in collapsed regions. |
| Diplomatic outreach | Alliance | 1 | 2 | Country | Your influence +10 (SCC +12) × (0.6 + reputation/125); other alliances −3 unless you share an accord. |
| International assistance | Alliance | 2 | 4 | Region | Stability +20, pressure −10, confidence +10, recovery +1 if collapsed; reputation +3 (+2 more in another alliance's region). |
| Research | Alliance | 1 | 2 | — | Shared countermeasure +1. At 16 total it deploys: pressure −10 everywhere, then −3 every round. |
| Recovery programme | Alliance | 1 | 2 | Collapsed region | Recovery +1. Free in emergency administration (as is Assistance). |
| Internal investigation | Alliance | 1 | 0 | Teammate | Exposes a double agent (reputation +5) or, if wrong, reputation −5. |
| Covert disclosure | Double agent | 1 | 0 | — | Passes your alliance's secret treaties and 3 funds to your network. 50% chance your team is warned. |
| Organise cell | Network | 1 | 1 (0 in epoch I) | Region | +1 cell (max 5). Must border an existing cell region. |
| Agitate | Network | 1 | 1 | Region with a cell | Pressure +(8 + 2×cells) (PLF +4 on trade routes), stability −(4 + cells), confidence −5, exposure +3. |
| Conceal | Network | 1 | 0 | Region | Hidden from detection and counterintelligence this round (FTM also covers its strongest adjacent region); exposure −5. |
| Subvert institutions | Network | 2 | 3 | Country (2 cells in region) | The leading alliance loses 12 influence there. |
| Infiltrate | Network | 1 | 1 | Alliance | Learn that alliance's secret treaties. |
| Raise resources | Network | 1 | 0 | — | Funds +3. |

**Income.** Alliances: 3 + half the economic value (2–10) of each controlled, uncollapsed region, max 20 (WATO +2; emergency administration: 3). Networks: 3 + 1 per region with 2+ cells (max +8). Networks gain +2 when a region holding their cells collapses.

## Territory

- **Countries** carry influence 0–100 for each alliance. A country is aligned with the leader if it has 40+ and leads by 10+; contested if the top two both have 30+.
- **Regions** are controlled by the alliance whose economic-weight-weighted influence is at least 25% of the region and leads by 8 points. Otherwise the region is contested (top two ≥ 20%) or uncontrolled. Political influence and formal control therefore differ.
- Region properties: stability, abstract pressure, infrastructure, public confidence, per-alliance intelligence coverage, network cells (hidden), economic value, recovery progress.
- Non-sovereign territories are neutral and cannot be owned (see `docs/GEOGRAPHY.md`).

## Collapse and recovery

- A region **collapses** at the end of a round when stability ≤ 15 (≤ 20 from epoch III) or pressure ≥ 90. Its controller loses 10 influence in every member country, confidence −10, income from it stops, outreach and development there are blocked. It becomes an emergency administration.
- A collapsed region **recovers** (from the next round) when recovery progress ≥ 2, stability ≥ 35 and pressure ≤ 60. Stability is then raised to at least 40.
- An **alliance** that controls no stable region enters **emergency administration**: 1 AP per delegate, income 3, but Assistance and Recovery cost no funds. Delegates are never eliminated and keep full diplomacy.
- A **network** whose exposure reaches 80 loses a cell and drops 20 exposure.

## Diplomacy

Channels: global, organisation-only, and one private channel for every pair of organisations. The server delivers each message only to members of its channel.

| Treaty | Effect |
|---|---|
| Non-aggression pact | Breached automatically if a party: does outreach in a country aligned to its alliance partner; agitates or subverts in a region its alliance partner controls; runs counterintelligence against its network partner's cells; organises or agitates where its network partner has 2+ cells. |
| Intelligence sharing | Each alliance party sees the higher of the two coverages. |
| Resource exchange | Agreed transfers (0–5 each way) every round; failure to pay is a breach. |
| Joint operation | Actions of both parties in the same region in the same round are 50% stronger. |
| Strategic accord | Outreach no longer erodes the partner; +3 final score each if active at the end. |

Every treaty has parties, terms text, duration (1–6 rounds), visibility (public or secret), benefits above and breach conditions. **Breach:** reputation −15, up to 3 funds to the victim, treaty ends; public breaches make the pair hostile on the diplomacy layer. **Denounce:** ends early, reputation −8. **Secret treaties** are visible only to their parties (and networks that infiltrate them). Each round a secret treaty leaks with probability 5% + 3% per round active (+15% during a data-breach event). A leaked alliance–network pact costs the alliance 10 reputation and 5 confidence in its regions. The diplomacy layer shows public relations to everyone and your own secret ones as dotted lines.

## Double agents and social deduction

With 7+ humans, one alliance delegate in a two-delegate alliance is secretly made a double agent for a random network. They keep their official seat and act normally, can use Covert disclosure, and win individually if their network's final score is at least their alliance's and they are never exposed. Teammates may accuse each other (Internal investigation). Correct accusations expose the agent (who loses their personal objective and an AP); wrong ones cost the accuser's alliance 5 reputation.

## Victory

**Global outcome** (after round 12, or immediately if 8 regions are collapsed):

- `coalition` — crisis index ≤ 40 with the countermeasure deployed, or ≤ 32 without.
- `crisis` — crisis index ≥ 55, or 5+ collapsed regions, or 8 collapsed at any time.
- `stalemate` — otherwise.

Crisis index = average regional pressure + 4 × collapsed regions.

**Organisation outcome** — every organisation gets a score on one scale:

| Alliances | Networks |
|---|---|
| Control 0–30 (regions held vs starting regions + 1) + 0–10 (value held vs starting value) | Reach 0–25 (regions with cells / 8) + 0–10 (regions with 2+ cells / 4) |
| Stability of held regions 0–15 | Average pressure where present 0–20 (60 = full) |
| Aligned countries vs start 0–10 | Collapsed regions with cells 0–10 |
| Reputation 0–10 | Secrecy (100 − exposure) 0–10 |
| Global outcome +10 coalition / −10 crisis | Global outcome +10 crisis / −10 coalition |
| Objective progress 0–15, accords +3 each, breaches −5 each | same |

**Winner selection** (`server/engine/victory.js`): sort by score, then regions held (networks: regions with 2+ cells), then reputation, then the fixed order WATO, EAC, SCC, CEC, FTM, PLF. The first is the single organisation winner. A negotiated co-winner is named only if the runner-up is within 2 points and has an active public accord with the winner. No other declarations exist, so contradictory victories are impossible.

**Organisation objectives (public):** WATO hold North America and Northern Europe and control 4 regions; EAC control 4 regions with average infrastructure 65+; SCC control 5 regions with average stability 50+; CEC hold Russia and Eastern Europe, the Caucasus and Central Asia, and Western Europe or the Middle East; FTM cells in 7 regions; PLF pressure 60+ in 4 trade-route regions with its cells.

**Individual outcome:** each human has a secret personal objective (hold or stabilise a region, win a country, take part in two unbroken treaties, investigate four regions, keep reputation 65 with no breaches; networks: spread to six regions, push a region to 70 pressure, stay below 30 exposure, broker alliance deals, see a region collapse; or the double-agent objective). Completed objectives are listed at the end.

## Balance notes

Measured with `tests` and 30 seeded all-AI matches (AI fills every seat, so this reflects the heuristics, not human play): organisation wins FTM 14, CEC 6, SCC 5, PLF 4, EAC 1, WATO 0; global outcomes stalemate 19, crisis 7, coalition 4. AI alliances do not coordinate, so networks are stronger here than they should be against humans. WATO is the weakest seat and is the first thing to watch in human playtests.
