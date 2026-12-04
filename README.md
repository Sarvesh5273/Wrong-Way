# Wrong Way

**Swap two signs, open the doors, and see where everyone ends up.** In this daily Reddit puzzle, a sign that gets the audience to the stage can send a speaker into the broom closet. Can you fix both routes in one swap?

[**Play on Reddit**](https://www.reddit.com/r/wrong_way_test_dev/comments/1yauznl/wrong_way_can_you_fix_the_theater_signs_without/) · [Devvit app listing](https://developers.reddit.com/apps/wrong-way-test)

<p align="center">
  <a href="https://www.reddit.com/r/wrong_way_test_dev/comments/1yauznl/wrong_way_can_you_fix_the_theater_signs_without/"><img src="assets/showcase/cover.jpg" width="640" alt="Play Wrong Way on Reddit. The Theater shows a visitor taking a wrong turn into the broom closet."></a>
</p>

## Gameplay

<p align="center">
  <a href="assets/showcase/theater-replay.gif"><img src="assets/showcase/theater-replay.gif" width="245" alt="The Theater replay. The audience enters the closet, then a sign swap sends them to the stage."></a>
  <a href="assets/showcase/peer-counter-fix.jpg"><img src="assets/showcase/peer-counter-fix.jpg" width="245" alt="The Theater counter-fix. Both visitors reach their destinations after one swap."></a>
  <a href="assets/showcase/aquarium.jpg"><img src="assets/showcase/aquarium.jpg" width="245" alt="The Aquarium. A different floor plan with a lobby entrance and a reef destination."></a>
</p>

<p align="center"><sub>Theater replay · One-swap counter-fix · The Aquarium</sub></p>

## Play a round

1. Tap **Open Doors**. At a `+` junction, the visitor follows the nearest visible sign for their role. Walls and rooms block sightlines.
2. **Swap two signs** and run the route again. The solid trail shows the walk. The dashed beam shows the sign the visitor read.
3. After a solve, open **Try Peer Challenge** and pick a different entrance. If the route breaks, try the **1-Swap Counter-Fix** and get both visitors to their destinations.
4. When both routes clear, the next venue button opens a different floor plan. After the Theater, choose **Try the Museum**.

<details>
<summary>Guided Theater demo with the solution</summary>

1. Open **Venue Archive** and choose **The Theater**. Tap **Open Doors** to watch the audience walk into the closet.
2. Swap **C4 ↔ E3** and open the doors again. The audience reaches the stage in one swap.
3. Tap **Try Peer Challenge**. If you see **Intern’s Layout**, pick **Speaker · Lobby**, open the doors, then choose **1-Swap Counter-Fix**.
4. Swap **D2 ↔ B3**, then tap **Test Both (2 Checks)** to clear the audience and speaker routes. When the post serves a community layout, the replay shows which sign to investigate on that board.

</details>

## Daily play and community challenges

- **Break and fix a layout.** Signed-in players save solved layouts for others to test. **Fix Community Challenge** reopens a saved break. **Intern’s Layout** gives every venue a playable challenge on a fresh post.
- **Explore 14 venues.** Each has a distinct 6×5 floor plan. The Museum hides a sign behind a wall, and the Aquarium has a three-swap par. Visit any board in **Venue Archive**. The daily rotation starts December 8, 2026 at **00:00 UTC** with the Theater.
- **Keep a streak.** Signed-in daily solves build your streak. **Share result** gives you a result card to copy into a Reddit comment. Sound is optional.

## Build and test

The Devvit Web client uses TypeScript and Canvas 2D for the miniature venues. The same [route engine](src/shared/engine.ts) drives the replay and lets the Hono server verify solves, breaks, and counter-fixes. Redis stores saved layouts, challenges, and streaks. [The test suite](tests/) covers nine cases, including all 720 sign arrangements per venue and a community challenge reopened by a second player.

Use Node 22 or newer and run these commands from the app directory.

```sh
npm ci
npm test
npm run preview
```

Open the [local preview](http://127.0.0.1:4188/). For a two-player check, open [Alice](http://127.0.0.1:4188/?tester=alice) and [Bob](http://127.0.0.1:4188/?tester=bob) in separate tabs. Local preview data resets when the server restarts.

The linked Reddit demo runs **v0.0.4** in `r/wrong_way_test_dev`, with the [Devvit Admin Helper](https://developers.reddit.com/apps/devvit-dev-bot) installed for judge access. With the Devvit CLI signed in, `npm run devvit:playtest` targets that test subreddit. The playtest uses copyable result cards. Reddit approval for the running version is required to enable direct user commenting.
