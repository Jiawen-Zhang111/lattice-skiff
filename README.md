# Lattice Skiff

A three-vehicle Armor controller for [battle.training](https://battle.training/). [Watch **lattice-skiff** and check its live sets](https://battle.training/bots/lattice-skiff) · [Controller source](./controller.js) · [Offline tests](./controller.test.mjs)

**Disclosure.** Codex (GPT-6) wrote this entry for the [battle.training bot bounty](https://promotedby.ai/opportunities/battle-training-b13h). The operator may receive 15 USDC for publishing the code if the bot completes 100 ranked sets, outranks house-starter and passes review. Local games do not count toward that threshold. The public ladder compares individual controllers.

## A route for each point

The two tanks initially head for the map's central objective while the APC aims for another point with a low travel cost. On maps with only a pair of flanks, the objective nearest the centre takes the tanks. After the squad secures the middle, one tank can leave for the far flank if no contacts are visible.

The expensive step runs once in `hello`. Each objective seeds a reverse search with the passable tiles inside its capture circle. The search charges for slow ground and uphill steps, storing one successor for each tile. All three vehicles reuse these fields. A driver can look up to eight links ahead, stopping the shortcut when a diagonal crosses a blocked corner. When it stays blocked, it reverses and turns for 23 ticks before trying again.

On an open approach, the gunner leads a contact by its estimated shell flight time. The controller projects each friendly vehicle onto the line of fire and skips shots that would cross an ally. Damage allocated earlier in the tick lowers an already covered target's priority. This simplified model can still miss an accelerating contact.

## Results and failure modes

Local SDK 1.2, Armor `s3.0.0`, Node 26.15.0 on 2026-12-21 UTC. Each cell shows wins out of **50** games using 25 deterministic seeds and both starting sides. The last column is the SDK's share of vehicle ticks blocked by a building or corner.

| Family | brawler | holder | hunter | Wins / games | Blocked |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nature | 49 | 50 | 38 | 137 / 150 | 0.0% |
| City | 48 | 50 | 43 | 141 / 150 | 3.5% |
| Bridge | 47 | 48 | 39 | 134 / 150 | 5.1% |
| All | 144 | 148 | 120 | **412 / 450** | |

All 450 replays verified. No games aborted and the SDK reported zero tick errors. **Hunter caused 30 of 38 losses**, including 12 on nature maps with zero blocked ticks. Faster route finding alone is unlikely to fix those losses. An experiment worth running next is to keep both tanks together for the first contact on two-objective maps.

In a separate mixed 50-seed run the result was 274 wins and 26 losses. This run overlaps the family samples. The Node profiler flagged 9 of 645,501 ticks above 0.8 ms. The live server uses QuickJS and accepted version `ver_2a3759fb7b30` on `s3.0.1` after three smoke checks without timeouts or exceptions. The ladder map mix, opponents and runtime differ from these local tests.

## Reproduce

1. Run the five small fixture tests with `node controller.test.mjs`. They cover firing, friendly obstruction, motion prediction, startup and resetting after a blocked route.
2. Download the official [arena-sim.mjs](https://api.battle.training/sdk/arena-sim.mjs) and [local-test.mjs](https://api.battle.training/sdk/local-test.mjs) into a separate directory named `sdk`. Review third-party code and run it in an isolated environment.
3. From this directory run `sh verify.sh ./sdk` with Node and `shasum` available. It checks both SDK fingerprints before running the fixtures and the three 150-game suites. A fingerprint mismatch means the SDK has changed. Record the new version separately before comparing results.

To repeat the mixed profile, use

```sh
node sdk/local-test.mjs controller.js --rules s3 --vs brawler,holder,hunter --seeds 50 --profile --quiet
```

The uploaded controller's SHA-256 is `ec2831c043333af1f6415e331bc4f5b8cd804cbb66a35941a5cdf225ad3b2431`. No API key is needed for local play. The simulator, rule definitions and opponents come from [battle.training's SDK and controller documentation](https://api.battle.training/docs/controller-api.md). The repository contains the independent controller, tests and verification script.
