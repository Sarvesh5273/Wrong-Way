import { serve } from "@hono/node-server";
import {
  context,
  createServer,
  getServerPort,
  reddit,
  redis,
  settings,
} from "@devvit/web/server";
import { Hono } from "hono";
import { createGameApi } from "./api.js";

const app = new Hono();

app.route(
  "/",
  createGameApi({
    store: redis,
    async identity() {
      const postId = context.postId ?? "default-post";
      const name = await reddit.getCurrentUsername().catch(() => undefined);
      const username = name && context.postId ? `u/${name}` : "Guest";
      const approvedVersion =
        username !== "Guest"
          ? await settings
              .get<string>("approvedCommentVersion")
              .catch(() => undefined)
          : undefined;
      const canPostComment = Boolean(
        approvedVersion && approvedVersion === context.appVersion
      );
      const postUrl =
        context.postId &&
        `https://www.reddit.com/comments/${context.postId.slice(3)}/`;
      return { postId, username, canPostComment, postUrl };
    },
    async postComment({ postId }, text) {
      if (!/^t3_[a-z0-9]+$/i.test(postId))
        throw new Error("Missing Reddit post");
      const comment = await reddit.submitComment({
        id: postId as `t3_${string}`,
        text,
        runAs: "USER",
      });
      const url = new URL(comment.permalink, "https://www.reddit.com");
      return url.toString();
    },
  })
);

app.post("/internal/menu/post-create", async (c) => {
  const subredditName = context.subredditName;
  if (!subredditName)
    return c.json({ showToast: "Missing subreddit context" }, 400);
  try {
    const post = await reddit.submitCustomPost({
      subredditName,
      title: "Wrong Way · The daily wayfinding puzzle",
      entry: "default",
      textFallback: {
        text: "Swap two signs, open the doors, and see where your visitors end up. Play Wrong Way on Reddit web or mobile.",
      },
    });
    return c.json({ navigateTo: post.url });
  } catch (err) {
    console.error("Wrong Way post creation failed", err);
    return c.json({ showToast: "Couldn't create the Wrong Way post." }, 500);
  }
});

serve({ fetch: app.fetch, createServer, port: getServerPort() });
