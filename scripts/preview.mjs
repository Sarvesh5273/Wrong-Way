import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getRequestListener } from "@hono/node-server";
import { build } from "esbuild";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

export function createMemoryStore() {
  const storage = new Map();
  function hash(key) {
    if (!storage.has(key)) storage.set(key, new Map());
    return storage.get(key);
  }
  return {
    async hGet(key, field) {
      return storage.get(key)?.get(field);
    },
    async hGetAll(key) {
      return Object.fromEntries(storage.get(key) ?? []);
    },
    async hLen(key) {
      return storage.get(key)?.size ?? 0;
    },
    async hSet(key, fields) {
      const rows = hash(key);
      for (const [field, value] of Object.entries(fields))
        rows.set(field, value);
    },
    async hSetNX(key, field, value) {
      const rows = hash(key);
      if (rows.has(field)) return 0;
      rows.set(field, value);
      return 1;
    },
    async hIncrBy(key, field, amount) {
      const rows = hash(key);
      const value = Number(rows.get(field) ?? 0) + amount;
      rows.set(field, String(value));
      return value;
    },
    async expire() {},
  };
}

let apiModule;

export async function createPreviewApi(options = {}) {
  apiModule ??= build({
    entryPoints: [
      fileURLToPath(new URL("../src/server/api.ts", import.meta.url)),
    ],
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  }).then(({ outputFiles }) =>
    import(
      `data:text/javascript;base64,${Buffer.from(
        outputFiles[0].contents
      ).toString("base64")}`
    )
  );
  const { createGameApi } = await apiModule;
  return createGameApi({
    store: createMemoryStore(),
    async identity(c) {
      // This header is only interpreted by the loopback preview server.
      const tester = c.req.header("X-Wrong-Way-Tester");
      const username =
        tester === "alice" || tester === "bob"
          ? `u/${tester}`
          : "u/local_tester";
      return { postId: "local-preview", username };
    },
    ...options,
  });
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const root = resolve("dist/client");
  const port = Number(process.env.PORT ?? 4188);
  const api = await createPreviewApi();
  const handleApi = getRequestListener(api.fetch);
  createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (url.pathname.startsWith("/api/")) return handleApi(req, res);

    const file = join(root, url.pathname === "/" ? "index.html" : url.pathname);
    const type = mime[extname(file)];
    if (
      !file.startsWith(root + sep) ||
      !type ||
      !(await stat(file).catch(() => null))?.isFile()
    ) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    createReadStream(file).pipe(res);
  }).listen(port, "127.0.0.1", () => {
    console.log(`Wrong Way Devvit local preview: http://127.0.0.1:${port}/`);
  });
}
