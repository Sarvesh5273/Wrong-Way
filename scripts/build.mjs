import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import * as esbuild from "esbuild";

const distDir = resolve("dist");
const clientOut = resolve("dist/client");
const serverOut = resolve("dist/server");

await rm(distDir, { recursive: true, force: true });
await mkdir(clientOut, { recursive: true });
await mkdir(serverOut, { recursive: true });

// 1. Copy static HTML and minify CSS into dist/client
await copyFile(resolve("src/client/index.html"), resolve(clientOut, "index.html"));
await esbuild.build({
  entryPoints: [resolve("src/client/style.css")],
  bundle: true,
  minify: true,
  outfile: resolve(clientOut, "style.css"),
});

// 2. Bundle lightweight client ESM (unified Canvas2D diorama + engine, zero external deps)
await esbuild.build({
  entryPoints: [resolve("src/client/game.ts")],
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022"],
  outfile: resolve(clientOut, "game.js"),
});

// 3. Bundle Devvit Node server as self-contained CommonJS file
await esbuild.build({
  entryPoints: [resolve("src/server/index.ts")],
  bundle: true,
  minify: false,
  format: "cjs",
  platform: "node",
  target: ["node22"],
  outfile: resolve(serverOut, "index.cjs"),
});

const [htmlStat, cssStat, jsStat, srvStat] = await Promise.all([
  stat(resolve(clientOut, "index.html")),
  stat(resolve(clientOut, "style.css")),
  stat(resolve(clientOut, "game.js")),
  stat(resolve(serverOut, "index.cjs")),
]);

const clientKb = ((htmlStat.size + cssStat.size + jsStat.size) / 1024).toFixed(1);
const serverKb = (srvStat.size / 1024).toFixed(1);
console.log(
  `Built wrong-way-test: client=${clientKb} KB (html+css+js), server=${serverKb} KB (index.cjs)`,
);
