# GLOBAL CRISIS — rules specification (v0.6.0)

All numbers live in `shared/rules.js` and `server/engine/*`. All organisations and threat mechanics are fictional. The two strains are invented and described only by abstract game statistics (spread, stealth, resilience, disruption); there are no real organisms, methods or attack details.

## Outbreak (v0.3)

The networks are the "Plague Inc" players. Each runs one rival strain; the alliances race to detect, contain and cure them.

Each network picks a **parody strain** in the lobby (or gets a random one nobody else has). They are satirical takes on famous outbreaks, historical and modern, aimed at how the world responded rather than at the people affected. Each is described only by game statistics plus one quirk.

| Strain | Parody of | Quirk |
|---|---|---|
| The Bleak Death | the Black Death (1347) | Spreads 50% faster along trade routes. |
| The Russian Flew | the 'Russian' flu (1889) | Twice as likely to hop between air hubs. |
| The Great British Sweat | the English sweating sickness (1485) | Starts with Stealth 1. |
| Strasbourg Disco Fever | the Strasbourg dancing plague (1518) | Starts with Disruption 1. |
| Justinian's Pledge | the Plague of Justinian (541) | Starts with Resilience 1. |
| Cholerical | the cholera pandemics (1817) | Crosses land borders 40% faster. |
| Smallfox | smallpox (1520) | Grows 15% faster inside countries. |
| The Antonine Plaque | the Antonine Plague (165) | Earns 25% more evolution points. |
| CORVID-19 | COVID-19 (2019) | Quarantines are 30% less effective against it: nobody follows the rules. |
| Ebolero | Ebola (1976) | Grows 20% slower, but panic makes its damage to stability and crisis pressure 50% worse. |
| HIVeto | HIV/AIDS (1981) | Needs twice as many infected countries before anyone admits it exists. |

- **Release.** A network seeds its strain with *Seed outbreak* in a country of a region where it holds a cell (first seeding free, then 3 funds). Unseeded strains are released automatically after round 1 in the network's strongest region.
- **Continuous spread.** The world advances every 5 seconds between turns; each round totals exactly one step of the model (resolution applies whatever the ticks have not). Per round: growth inside a country is logistic at 0.6 + 0.15 × Transmission (shared capacity with the rival strain, slowed by infrastructure); land borders pass 8 × infection% × (1 + 0.3 × Transmission); every country in a region receives 2 × the region's average; trade routes carry 3 × a region's average (more for The Bleak Death) to the largest country of the next region; the 25 largest economies are air hubs with a random chance of flights to other hubs. A country counts as infected at 0.5%.
- **Effects.** Infection lowers stability (0.10 + 0.05 × Disruption per point of regional infection) and raises crisis pressure (0.12 + 0.05 × Disruption). Pressure eases back towards 20 by 10% a round when nothing feeds it.
- **Evolution.** Strains earn evolution points continuously (2 + infected countries / 4 + 2 per collapsed region with the strain, per round) and spend them instantly on four traits (levels 1–4 cost 4, 7, 11, 16): Transmission, Stealth, Resilience, Disruption.
- **Detection.** A strain is detected when it reaches 5 + 4 × Stealth countries, or when an alliance investigation reaches 50% coverage in a region with cases. Undetected strains are invisible to everyone but their network (no infection data is sent to other players).
- **Cure race.** *Cure research* (1 AP, 2 funds) on a detected strain adds 7.2 × (1 − 0.1 × Resilience) × (1 + min(1, infected countries / 80)) to its cure — the wider a strain spreads, the harder the world works on it; 100 deploys it worldwide (pressure −10 in affected regions). Cured strains recede 22 − 3 × Resilience points a round until eradicated. Each alliance's research credit counts for its score.
- **Quarantine.** An alliance that controls a region, or holds 20%+ influence there, can quarantine it (1 AP, 1 fund): spread inside, into and out of it is cut by 70%, the region's income is halved and confidence falls 2 a round. The imposing alliance or the controller can lift it.
- **Assistance** also cuts infection in the region by 20% (less against resilient strains).


## Match structure

| | |
|---|---|
| Players | 6–10 humans. With AI fill on (default), the host can start with fewer and AI delegates take empty organisations. |
| Organisations | Four alliances (WATO, EAC, SCC, CEC) and two networks (FTM, PLF). Max two delegates per organisation. |
| Length | Real time. 12 cycles in 4 epochs of 3 cycles. Standard speed: 150-second cycles (about 35 minutes with ceasefires); Blitz: 90-second cycles (about 20 minutes). All durations below are for Standard and scale with speed. |
| Command points (CP) | Per delegate. Start with 2, refill 1 every 45 seconds, cap 6. Half speed in emergency administration. |
| Funds | Shared by the organisation, paid when an operation starts. WATO starts with 14, EAC 12, SCC and CEC 10, networks 8. |

**Allocation.** Delegates who picked an organisation keep it. Others fill empty organisations first (alliances, then networks), then join alliances with a single delegate. With 6 players there is one per organisation; players 7–10 become the second delegate of WATO, EAC, SCC, CEC in that order. Two-delegate organisations have a Director and an Envoy.

## The real-time loop (v0.4)

There are no turns. The server ticks once a second and everything below runs continuously.

- **Operations.** Starting an operation pays its CP and funds at once; it then runs for its duration (10–45 s) and lands when its bar fills. Each delegate runs at most **3 operations at a time**. Cancelling within the first 5 seconds refunds everything; later cancels refund nothing. Operations in progress are visible on the map: your own, and the public operations of every alliance (assistance, stabilisation, infrastructure, quarantine, research, recovery). Network operations stay hidden.
- **Joint operations.** An operation lands at +50% if a partner under an active joint-operation treaty acted in the same region within the last 60 seconds.
- **Cycle end** (every 150 s): outbreak catch-up, first automatic release at the end of cycle 1, world update (cell pressure, spread to calmer neighbours, stability drift, intelligence decay), collapse and recovery, treaty upkeep, country alignment and region control, income. Operations still running carry over into the next cycle.
- **Ceasefires** before cycles 4, 7 and 10: 60 seconds in which operations, teams, flashpoints, command points and the outbreak are frozen. Diplomacy is open; treaties signed during a ceasefire give both parties +2 reputation. Everything resumes with its remaining time.
- **Pause.** The host can pause and resume at any time (Space). The match pauses itself when every human delegate is disconnected and resumes when one returns. The host can also skip to the end of a cycle (running operations land at once) or end a ceasefire early.
- **Outbreak** advances every 5 seconds.
- **AI delegates** act every 4–7 seconds: they move teams, answer flashpoints and start one operation when they have a command point.

### Field teams

Every alliance fields an **Intelligence**, a **Medical**, a **Stabilisation** and a **Rapid response** team; every network fields **three agents**. Teams travel border to border (18 s per region crossed) and work wherever they stand:

| Team | Effect while standing in a region (per cycle) | On arrival |
|---|---|---|
| Intelligence | Your coverage +35 | Detects hidden strains with 1%+ infection there; spots network agents (their exposure +6) |
| Medical | Infection −25% per cycle (less against Resilience) | — |
| Stabilisation | Stability +10, pressure −6 | — |
| Rapid response | None (moves twice as fast: 9 s per region) | Answers any flashpoint, whatever team it asks for |
| Agent (network) | Pressure +3, own exposure +1.5 | Lets you organise a cell in that region even without a bordering cell; shields local cells from counterintelligence |

An operation started where **your own team stands** runs 40% faster and lands 25% stronger. Alliance teams are visible to everyone. Agents are visible only to their own network, to alliances with 50+ intelligence in that region, and to anyone with a team in the same region.

### After a cure: rollout, variants, puppet regimes (v0.6)

A finished cure no longer wipes a strain out at once. It **rolls out region by region**: each region's coverage starts at 30 (controlled) or 10, then rises by 14 per cycle plus 1 per 10 infrastructure (half as fast where a network agent stands, 30% as fast in a collapsed region). International assistance adds 35, a medical team standing there 20 per cycle; a network's **Disinformation campaign** (1 CP, 2 funds, 20 s, needs a cell) takes 25 off every cured strain there. Infection in a covered country falls by 6 + 30 × coverage per cycle; below 25% coverage the strain can flare up again.

**Engineer a variant** (network, 2 CP, 8 funds, 45 s, once per match, from the cycle after the cure): the strain is uncured again with cure progress at 80%, coverage everywhere cut by 40%, +1 random trait, +4 evolution points, and it re-emerges near an agent or the strongest cell if it had been wiped out. The variant's growth is reduced by up to 60% where the old cure reached.

**Install a puppet government** (network, 2 CP, 6 funds, 45 s): needs 2 cells and stability under 50 (or a collapse). No alliance can control the region while it holds; the network earns +2 funds a cycle and 3 points per puppet at the end (max 9). A puppet falls to alliance counterintelligence in the region (reputation +3) or when the region reaches stability 70 at a cycle end.

### Match modes, AI rivals and difficulty

- **Full campaign:** 12 cycles, ceasefires before cycles 4, 7 and 10. **Skirmish:** 8 cycles, ceasefires before cycles 3 and 6; the four epochs stretch over the shorter match. "Play solo" on the landing page creates a skirmish.
- Empty organisations are run by **AI rivals with personalities**: Admiral Vance Hollister (WATO, hawk), Chairwoman Lin Mei-Ra (EAC, strategist), Presidente Aurelio Cruz (SCC, populist), Commissar Oleg Varn (CEC, strongman), The Conductor (FTM, zealot) and Comrade Ash (PLF, revolutionary). All are fictional archetypes. They greet, taunt the human in the lead, react to flashpoints, lost regions and cures in chat, send treaty proposals to human players, accept proposals according to temperament (less willingly from the leader), sometimes denounce a deal with a human who is pulling ahead, and contest the countries of a leading human alliance.
- **Difficulty:** easy (AI acts every 7–11 s, command points 75% speed), normal (4–7 s, 100%), hard (2.8–4.6 s, 130%).

### World events

From cycle 2, every 100–140 seconds a fictional world event interrupts the match with a full-screen card, breaking news and a map effect. Leaders are parody archetypes (the Strongman, the Tech Messiah, the Oil Prince, the Senile Superpower), never real people. Who decides:

- **Vote** (Emergency World Summit): every delegate votes within 35 s; majority carries, ties go to the default (a strongly worded statement).
- **Controller** (festival, Strongman's parade, Oil Prince's mega-city): the alliance controlling the region decides; with no controller the default applies.
- **Leader** (miracle cure rumour): the alliance with the most regions decides.
- **None** (attack, coup, solar flare, market crash, wellness guru, Senile Superpower naps, mass exodus): applies at once.

| Event | Effect |
|---|---|
| Mega festival | Cancel: decider −4 funds, stability −4, confidence −8. Let it play: +3 funds, infection there ×1.6, strains present +2 EP, pressure +4. |
| Attack | Stability −15, pressure +12, confidence −10; opens a double-reward flashpoint (stabilisation team or assistance). |
| Emergency summit | Sanctions on the most exposed network (exposure +15, funds −4) · relief fund (alliances +3 funds, all regions stability +3) · lockdown of the most infected region · statement (networks +2 funds). |
| Coup | Every alliance −15 influence in the region, stability −10; opens a triple-reward flashpoint (intelligence team or investigate, 75 s). |
| Solar flare | All alliance intelligence coverage halved. |
| Market crash | Alliances lose 25% of funds; networks +3. |
| Wellness guru | Every detected strain −6 cure; confidence −12 in the region. |
| Miracle cure rumour | Endorse: coin flip between every detected strain +10 cure and reputation +4, or reputation −8. Silence: nothing. |
| Strongman's parade | Attend: stability +10, pressure −6, reputation −4. Boycott: reputation +4, stability −6, pressure +5. |
| Oil Prince's mega-city | Accept: infrastructure +15, +5 funds, own influence there −8. Decline: confidence +6. |
| Senile Superpower naps | The oldest public treaty lapses; with none, confidence −4 everywhere. |
| Mass exodus | The most pressured region −8 pressure; its neighbours +6 pressure and imported infection. |

Decisions freeze during ceasefires and pauses. The old random global-event deck is retired.

### Flashpoints

Every 55–85 seconds a crisis opens in a region (weighted toward high pressure and low stability) with a 60-second countdown: unrest, case clusters, intelligence leaks, port strikes. The **first alliance** to answer — its matching team arriving or standing there, or the matching operation landing there — gains reputation +4, influence +6 in the region's two largest economies, and the region gains stability +8. If nobody answers, the region loses 10 stability and gains 8 pressure, and any network agent standing there earns +4 funds and +3 evolution points.

## Action catalogue

| Action | Side | CP | Funds | Target | Effect |
|---|---|---|---|---|---|
| Investigate | Alliance | 1 | 0 | Region | Coverage +25 (WATO +35). At 50+ you see cells; detected networks gain exposure. With research 3+, pressure −5. |
| Counterintelligence | Alliance | 1 | 1 | Region | Network actions there are halved this round; removes one unconcealed cell per network. |
| Stabilise | Alliance | 1 | 2 | Region | Stability +12 (CEC +16), confidence +5; halved in a collapsed region. |
| Develop infrastructure | Alliance | 1 | 3 (EAC 2) | Region | Infrastructure +12. Infrastructure damps pressure growth (×(1 − infra/250)). Not in collapsed regions. |
| Diplomatic outreach | Alliance | 1 | 2 | Country | Your influence +10 (SCC +12) × (0.6 + reputation/125); other alliances −3 unless you share an accord. |
| International assistance | Alliance | 2 | 4 | Region | Stability +20, pressure −10, confidence +10, infection −20%, recovery +1 if collapsed; reputation +3 (+2 more in another alliance's region). |
| Cure research | Alliance | 1 | 2 | Detected strain | Cure +7.2 × (1 − 0.1 × Resilience) × reach bonus (up to ×2); credit to your alliance. |
| Quarantine region | Alliance | 1 | 1 | Region you control or hold 20%+ of | Spread cut 70%; half income; confidence −2/round. |
| Lift quarantine | Alliance | 1 | 0 | Quarantined region | Reopens it. |
| Recovery programme | Alliance | 1 | 2 | Collapsed region | Recovery +1. Free in emergency administration (as is Assistance). |
| Internal investigation | Alliance | 1 | 0 | Teammate | Exposes a double agent (reputation +5; they lose 2 CP) or, if wrong, reputation −5. |
| Covert disclosure | Double agent | 1 | 0 | — | Passes your alliance's secret treaties and 3 funds to your network. 50% chance your team is warned. |
| Seed outbreak | Network | 1 | 3 (first free) | Country in a region with your cell | Release your strain there (+3%, +1% under counterintelligence). |
| Evolve (instant, any time) | Network | — | evolution points | Trait | +1 level. |
| Organise cell | Network | 1 | 1 (0 in epoch I) | Region | +1 cell (max 5). Must border an existing cell region. |
| Agitate | Network | 1 | 1 | Region with a cell | Pressure +(8 + 2×cells) (PLF +4 on trade routes), stability −(4 + cells), confidence −5, exposure +3. |
| Conceal | Network | 1 | 0 | Region | Hidden from detection and counterintelligence this round (FTM also covers its strongest adjacent region); exposure −5. |
| Subvert institutions | Network | 2 | 3 | Country (2 cells in region) | The leading alliance loses 12 influence there. |
| Infiltrate | Network | 1 | 1 | Alliance | Learn that alliance's secret treaties. |
| Raise resources | Network | 1 | 0 | — | Funds +3. |

**Durations (Standard speed).** Investigate 25 s · Counterintelligence 15 s (2 CP) · Stabilise 20 s · Develop 40 s · Outreach 20 s · Assistance 30 s · Research 30 s · Quarantine/Lift 10 s · Recovery 30 s · Internal investigation 20 s · Covert disclosure 10 s · Seed 20 s · Organise 40 s · Agitate 15 s · Conceal 5 s · Subvert 45 s · Infiltrate 30 s · Raise resources 20 s. "This round" effects (counterintelligence, conceal) last until the end of the current cycle.

**Income** (paid at each cycle end). Alliances: 3 + half the economic value (2–10) of each controlled, uncollapsed region, max 20 (WATO +2; emergency administration: 3). Networks: 3 + 1 per region with 2+ cells (max +8). Networks gain +2 when a region holding their cells collapses.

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

**Global outcome** (after the last cycle: 12, or 8 in a skirmish; or immediately if 8 regions are collapsed or 65% of the world is infected):

- `coalition` — every seeded strain cured, or world infection 10% or less, **and** crisis index ≤ 46.
- `crisis` — world infection 35%+, crisis index ≥ 55, or 5+ collapsed regions.
- `stalemate` — otherwise.

Crisis index = average regional pressure + 4 × collapsed regions. World infection = population-weighted share of all playable countries.

**Organisation outcome** — every organisation gets a score on one scale:

| Alliances | Networks |
|---|---|
| Control 0–25 (regions held vs starting regions + 1, capped at 6) + 0–5 (value held vs starting value) | Spread 0–25 (peak countries infected / 140) |
| Stability of held regions 0–10 | Regions reached 0–10 (peak / 18) |
| Aligned countries vs start 0–10 | Cell regions 0–10 (/ 8) |
| Reputation 0–5 | Turmoil: regions with cells that collapsed or sit at 60+ pressure 0–10 (/ 3) |
| Cure credit 0–15 (share of all cure research) | Secrecy 0–5; strain still uncured at the end +8; puppet regimes held at the end 3 each, max 9 |
| Global outcome +10 coalition / −10 crisis | Global outcome +10 crisis / −4 coalition |
| Objective progress 0–15, missions 0–15, accords +3 each, breaches −5 each | same |

**Missions.** At the start of every cycle each organisation (AI ones too) gets two missions, worth 2–4 points each, scored at the end of the cycle (answering a flashpoint, installing or toppling a puppet regime and cure research pay out the moment they happen). Mission points count up to 15. Alliance missions: take or keep control of a region, raise a region to stability 60, answer a flashpoint first, contribute 8 cure research, win a country, topple a puppet regime. Network missions: open a cell in a region, push a region to pressure 55, spread the strain into a region, install a puppet government, keep the cure rollout in a region under 50%.

**The race.** Everyone sees every organisation's live score; rival networks' scores are rounded to the nearest 5. Each organisation also sees which score parts moved in the last cycle.

**Winner selection** (`server/engine/victory.js`): sort by score, then regions held (networks: regions with 2+ cells), then reputation, then the fixed order WATO, EAC, SCC, CEC, FTM, PLF. The first is the single organisation winner. A negotiated co-winner is named only if the runner-up is within 2 points and has an active public accord with the winner. No other declarations exist, so contradictory victories are impossible.

**Organisation objectives (public):** WATO hold North America and Northern Europe and control 4 regions; EAC control 4 regions with average infrastructure 65+; SCC control 5 regions with average stability 50+; CEC hold Russia and Eastern Europe, the Caucasus and Central Asia, and Western Europe or the Middle East; FTM: hold strongholds (2+ cells, or a puppet regime) in 6 regions at the end; PLF: half for its strain reaching 8 trade-route regions, half for running a puppet regime at the end.

**Individual outcome:** each human has a secret personal objective (hold or stabilise a region, win a country, take part in two unbroken treaties, investigate four regions, keep reputation 65 with no breaches, lead the research on a cure; networks: strain in 30 countries, push a region to 70 pressure, stay below 30 exposure, broker alliance deals, see a region collapse; or the double-agent objective). Completed objectives are listed at the end.

## Guidance

Guidance is on by default and can be switched off (and back on) with the **Guide** button in the top bar:

- **Briefing** at the start: organisation goal, secret objective, strain, double-agent role, how a round works.
- **First steps** checklist for rounds 1–3, with "Show me" buttons.
- **Recommended moves** every round: up to three valid orders for your position with the reason, one-click Queue. They come from the same candidate engine the AI uses (`server/engine/ai.js`), computed without touching the match's random numbers.
- **Advisor** notes: unused action points near the deadline, waiting proposals, summits, detections, collapses, quarantine opportunities, evolution points.
- **Round report** after each resolution: what your orders did, key events, score change and rank. Your live score and rank (never other organisations' scores) are shown in the top bar.

## Balance notes

Measured with 100 seeded all-AI matches (AI fills every seat, so this reflects the heuristics, not human play):

| | WATO | EAC | SCC | CEC | FTM | PLF |
|---|---|---|---|---|---|---|
| Organisation wins | 17 | 13 | 7 | 18 | 24 | 21 |

Global outcomes: coalition 54, crisis 43, stalemate 3. Average final scores sit within about 4 points of each other. Levers used: network starting regions are mirrored (one region each in the Americas, Africa and populous Asia, kept out of WATO's and CEC's core), AI alliances split cure research across strains, cure research speeds up with a strain's reach (up to ×2 at 80+ countries), alliance control is measured against each alliance's own start (capped at 6 regions), networks score breadth (countries and regions reached) rather than population share, and CEC and WATO get +2 funds a round. SCC is the seat to watch.
