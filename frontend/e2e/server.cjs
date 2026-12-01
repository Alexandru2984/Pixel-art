const { createApplication } = require("../../backend/application");
const { mkdtempSync, rmSync } = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const bcrypt = require("../../backend/node_modules/bcrypt");
const { sample } = {
  sample: () =>
    Array.from({ length: 1024 }, (_, i) =>
      i % 32 > 7 &&
      i % 32 < 24 &&
      Math.floor(i / 32) > 7 &&
      Math.floor(i / 32) < 25
        ? "#c9ff70"
        : null,
    ),
};
const dir = mkdtempSync(path.join(os.tmpdir(), "pixel-browser-"));
const app = createApplication({
  database: path.join(dir, "browser.sqlite"),
  origin: "http://127.0.0.1:19041",
  frontend: path.resolve(__dirname, "../../.preview-dist"),
  bcryptRounds: 4,
});
for (const name of ["test_artist", "test_friend"])
  app.store.run(
    "INSERT INTO users(username,password_hash) VALUES(?,?)",
    name,
    bcrypt.hashSync("correct horse battery", 4),
  );
app.domain.create(
  { id: 1 },
  {
    name: "A tiny green world",
    description: "Made for making.",
    width: 32,
    height: 32,
  },
  sample(),
);
app.ready.then(() => app.server.listen(19041, "127.0.0.1"));
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () =>
    app.close().then(() => {
      rmSync(dir, { recursive: true, force: true });
      process.exit(0);
    }),
  );
