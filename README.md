# Wrong Way

**Swap two signs, open the doors, and see where everyone ends up.**

Wrong Way is a daily wayfinding puzzle inside a Reddit post. A sign change that gets the audience to the stage can send a speaker from the lobby straight into the broom closet. Can you fix both routes in one swap?

[**Play on Reddit**](https://www.reddit.com/r/wrong_way_test_dev/comments/1yauznl/wrong_way_can_you_fix_the_theater_signs_without/) · [Devvit app listing](https://developers.reddit.com/apps/wrong-way-test)

![Wrong Way cover featuring the playable Theater diorama and its signs](assets/showcase/cover.jpg)

## Play a round

1. Tap **Open Doors** to watch the visitor. At a `+` junction, they follow the nearest visible sign for their role. Walls and rooms block sightlines.
2. Tap two placards to swap them, then run the route again. The solid trail shows where the visitor walked. The dashed beam shows what they could see at the turn.
3. After a solve, open **Try Peer Challenge** and pick a different visitor or entrance. When a route breaks and can be repaired in one swap, try the **1-Swap Counter-Fix**. Both visitors must reach their destinations.

<img src="assets/showcase/theater-replay.gif" width="390" alt="The audience reaches the broom closet, then a sign swap sends it to the stage">

<details>
<summary>Guided Theater demo with the solution</summary>

1. Open **Venue Archive** and choose **The Theater**. Tap **Open Doors** to watch the audience walk into the closet.
2. Swap **C4 ↔ E3** and open the doors again. The audience reaches the stage in one swap.
3. Tap **Try Peer Challenge**. If you see **Intern’s Layout**, pick **Speaker · Lobby**, open the doors, then choose **1-Swap Counter-Fix**.
4. Swap **D2 ↔ B3**, then tap **Test Both (2 Checks)** to clear the audience and speaker routes. When the post serves a community layout, the replay shows which sign to investigate on that board.

</details>

## A route another player can break

Signed-in players leave solved layouts for other players to test from different entrances. A valid break becomes a saved challenge. **Fix Community Challenge** lets a later visitor reopen it and try the one-swap repair. The labeled **Intern’s Layout** gives every venue a challenge on a fresh post.

<img src="assets/showcase/peer-counter-fix.jpg" width="390" alt="Theater counter-fix result showing both visitors reached their destinations in one swap">

## A different venue each day

The featured venue changes at **00:00 UTC** starting December 8, 2026 with the Theater. All **14 venues** are playable from **Venue Archive**. Each has a distinct 6×5 floor plan, with different entrances, sign positions, and destinations. The Museum opens with a sign hidden behind a wall. The Aquarium takes three swaps to get guests from the lobby to the reef, then gives the marine keeper a different entrance to test.

Signed-in daily solves build a streak. **Share result** prepares text players can copy into a Reddit comment. Sound is optional.

<img src="assets/showcase/aquarium.jpg" width="390" alt="Aquarium board with a different floor plan, entrance, and set of destinations">

## Build and test

The Devvit Web client uses TypeScript and Canvas 2D for the miniature venues. The same [route engine](src/shared/engine.ts) drives the replay and lets the Hono server verify solves, breaks, and counter-fixes. Redis stores saved layouts, challenges, and streaks. [The test suite](tests/) covers nine cases, including all 720 sign arrangements per venue and a community challenge reopened by a second player.

Use Node 22 or newer and run these commands from the app directory.

```sh
npm ci
npm test
npm run preview
```

Open the [local preview](http://127.0.0.1:4188/). For a two-player check, open [Alice](http://127.0.0.1:4188/?tester=alice) and [Bob](http://127.0.0.1:4188/?tester=bob) in separate tabs. Local preview data resets when the server restarts.

The linked Reddit demo runs **v0.0.2** in `r/wrong_way_test_dev`, with the [Devvit Admin Helper](https://developers.reddit.com/apps/devvit-dev-bot) installed for judge access. With the Devvit CLI signed in, `npm run devvit:playtest` targets that test subreddit. The playtest uses copyable result cards. Reddit approval for the running version is required to enable direct user commenting.
