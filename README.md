# Truss Lab: can you out-design an AI?

**Build a bridge, send a truck across, and race a genetic algorithm that learns to design the cheapest bridge that still holds.** Everything runs in the browser: a real structural physics engine and an evolutionary optimiser, written from scratch in plain JavaScript with zero dependencies.

**[Play the live demo →](https://truss-lab-eight.vercel.app)**

![Truss Lab: the AI evolving a bridge while the fitness curve drops below budget](docs/screenshot.png)

[![tests](https://github.com/Pritam-chavhan/truss-lab/actions/workflows/test.yml/badge.svg)](https://github.com/Pritam-chavhan/truss-lab/actions/workflows/test.yml)

---

## The problem

Designing a bridge is a search problem with a huge space and a hard constraint. Every beam you add costs money; every beam you leave out might be the one that fails. Engineers navigate this with intuition and a handful of textbook shapes (Pratt, Warren, Howe), refined over a century.

I wanted to answer two questions:

1. **Can a machine discover good structures from scratch**, given nothing but the physics and a price list, and how does it compare with the textbook shapes?
2. **Can that idea be made tangible for anyone**, not just engineers, in under a minute and without a manual?

Truss Lab is my answer to both: a game you understand in seconds, sitting on top of an optimisation engine you can inspect.

## Try it in 30 seconds

1. **Build.** Pick **Beam** and click from joint to joint (clicking empty space drops a new joint). Beams cost $100 per metre; the road is free.
2. **Test.** Press **Send the truck**. Beams glow orange when squeezed and blue when stretched, and thicken as they work harder. Push one past its strength and the bridge collapses, truck and all.
3. **Race.** Press **Let the AI design** and watch a genetic algorithm evolve its own bridge for the same level, generation by generation, while the cost curve falls towards and below the budget. Then send the truck over *its* bridge.

Stuck? **Load a textbook design** and try to trim it, **Undo** with Ctrl+Z, and when a bridge holds within budget, **Next level** takes you on. Keyboard: 1-6 pick tools, T sends the truck, B breaks it, A starts the AI.

There are five challenge levels (a short gap, a river, a heavy load, a middle pier, and a gorge with no supports at road level), a free-form **Sandbox** with parametric Pratt, Howe, Warren and bowstring trusses, a **Break it** mode that piles on load until the structure progressively collapses, and an optional **Engineer view** with forces, stresses, safety factor and static determinacy.

## How the AI works

| | |
|---|---|
| **Search space** | A *ground structure*: the level's fixed road joints and anchors, plus a candidate joint above (and, for the gorge, below) every road joint and panel midpoint. Candidate beams connect any two joints within one panel width, on one side of the road. Levels have 27 to 72 candidate beams, so 2^27 to 2^72 topologies before joint positions are even considered. |
| **Genome** | One bit per candidate beam (built or not) and one real number per candidate joint (its height). Unused joints are dropped when the genome is decoded. |
| **Fitness** | Steel cost (total beam length × $100/m). A design the truck overloads is penalised in proportion to how far past capacity it goes; a mechanism (a shape that can fold) gets a large penalty scaled by how many constraints it is missing. This keeps a gradient even among infeasible designs, so the search can climb out of them. |
| **Evaluation** | Each candidate is solved with the same stiffness solver the player's bridge uses, with the truck placed at every joint and at thirds of its length past each joint. A 0.92 utilisation margin covers truck positions between those probes, and the best design is always re-verified with a full step-by-step crossing. |
| **Operators** | Tournament selection (size 3), uniform crossover, bit-flip mutation, Gaussian nudges to joint heights, and a *pruning* mutation that removes a random beam half the time. Pruning matters: steel is the cost, so the fastest route to a cheaper bridge is usually one fewer beam. Elitism keeps the best three, so the best fitness never gets worse. |
| **Reproducibility** | A seeded PRNG (mulberry32), so every run in the tests and the benchmark is repeatable. |

### Results

Benchmark: 300 generations × 48 designs per level, best of 3 seeds, compared with a hand-built textbook truss for the same level (`node scripts/benchmark.mjs 300 3`). Every AI result below was re-verified with a full crossing simulation.

| Level | Budget | Textbook truss | AI best (of 3 runs) | AI vs textbook | Candidate beams | Time per run |
|---|---|---|---|---|---|---|
| Warm-up | $4000 | $2721 | $1950 | -28% | 27 | 2.0 s |
| River crossing | $7000 | $5206 | $4493 | -14% | 45 | 7.8 s |
| Heavy haul | $11000 | $7367 | $8375 | 14% | 54 | 11.4 s |
| Middle pier | $10000 | $9150 | $9016 | -1% | 72 | 23.4 s |
| Deep gorge | $9000 | $7613 | $8253 | 8% | 62 | 17.8 s |

What this shows: the GA beats the textbook design on 3 of 5 levels, by up to 28%, starting from nothing but random beams. On open spans it finds designs cheaper than the Warren truss (it learns to drop lightly loaded members and lower joints where the forces are small). On heavier or more constrained levels the hand design still wins at 300 generations, which is an honest result: a fixed budget of evaluations against a century of engineering intuition. Seeding the population with a textbook shape, or adding beam sizing to the genome, are the obvious next steps (see below).

## The physics engine

- **Direct stiffness method** for 2D pin-jointed trusses: element stiffness matrices assembled into a global matrix, supports applied, and the system solved with Gaussian elimination and partial pivoting. A singular matrix is reported as a *mechanism* in plain language ("it would fold").
- **Member checks**: tension yield (fy = 250 MPa) and, in compression, the lower of yield and **Euler buckling**, assuming tube sections whose radius of gyration follows from the area. Long struts really are weaker than short ones.
- **Moving loads**: a three-axle truck whose axle loads are split between the neighbouring deck joints by the lever rule, exactly as a stringer-and-floor-beam deck passes load to a truss.
- **Progressive collapse**: scale the load until the first member reaches capacity, remove it, redistribute, repeat until the structure becomes a mechanism.
- **Collapse animation**: surviving members become Verlet distance constraints with gravity, so a failed bridge falls the way it actually would.

The solver is tested against hand calculations: method of joints, method of sections (top chord force = M/h at midspan), virtual work deflection, PL/EA for a single bar, and joint equilibrium at every node of every preset.

## Design decisions and trade-offs

- **A game first, an engineering tool second.** The first screen asks one question ("Can you build a cheaper bridge than an AI?"). Words like *compression* and *tension* became *squeezed* and *stretched*; the numbers live behind an optional Engineer view. The audience I designed for is a curious visitor with 30 seconds, not a structural engineer, but nothing is dumbed down underneath.
- **Instant feedback over a submit button.** The bridge re-solves on every edit with the truck parked at midspan, so colours tell you where it is weak *before* you test it.
- **No dependencies, no build step.** The whole app is static files and ES modules. It loads instantly, deploys anywhere, and every line of the solver and the optimiser is readable in the repo. The cost is writing my own linear algebra, which for systems of a few hundred unknowns is the right call.
- **The AI plays by the player's rules.** Same joints, same price list, same physics, same truck. That makes the race fair and the comparison meaningful.
- **Watchable, not just fast.** In the browser the GA runs one generation per frame, so a run takes a few seconds and you see the design improve. The benchmark script runs it flat out.
- **Accessible by default.** Tools announce their state, the canvas carries a live text description of the bridge (beams, cost, hardest-working beam), results are read out through a live region, and every action has a keyboard shortcut.
- **Honest physics simplifications.** Pin joints, linear elasticity, one section size for every member, no self-weight. Each is a deliberate scope cut, listed here rather than hidden.

## What I'd build next

- **Sizing as well as topology**: let each beam choose its cross-section, the way real optimisation does, and show the cost/weight Pareto front.
- **Smarter search**: seed the population with textbook shapes, or compare the GA with simulated annealing and a gradient-based ground-structure method on the same levels.
- **Run the GA in a Web Worker** so larger levels evolve without touching the frame rate.
- **A shareable leaderboard** per level ("beat the AI by 12%") using the share links that already encode a whole bridge in the URL.
- **Self-weight and dynamic loads** (a truck braking, wind) for the Engineer view.

## Run it locally

```bash
git clone https://github.com/Pritam-chavhan/truss-lab
cd truss-lab
npm start            # http://localhost:5173, zero dependencies
npm test             # 55 tests, Node's built-in test runner
node scripts/benchmark.mjs 300 3
```

## Project layout

```
src/solver.js      direct stiffness solver, determinacy
src/design.js      yield and Euler buckling checks
src/moving.js      truck axle loads and force envelopes
src/crossing.js    step-by-step crossing simulation
src/evolve.js      genetic algorithm: ground structure, genome, fitness, operators
src/levels.js      challenge levels, costs, stars
src/collapse.js    progressive collapse
src/physics.js     Verlet collapse animation
src/presets.js     Pratt, Howe, Warren, bowstring generators
src/app.js         UI, interaction, game flow
src/share.js       share links: the whole bridge in the URL
scripts/benchmark.mjs  GA vs textbook trusses, every level
tests/             solver, presets, design, moving loads, GA, levels, collapse, physics, share links
```

---

Built by **Pritam Chavhan**, a civil engineering graduate studying AI/ML at IIT Gandhinagar, as a meeting point of the two. Built with help from AI coding tools. MIT licensed.
