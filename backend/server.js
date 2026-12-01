"use strict";
const { createApplication } = require("./application");
const { chmodSync, rmSync, lstatSync } = require("node:fs");
const { isAbsolute } = require("node:path");
if (require.main === module) {
  const instance = createApplication();
  instance.ready
    .then(() => {
      const socket = process.env.SOCKET_PATH;
      if (socket) {
        if (!isAbsolute(socket))
          throw new Error("Socket path must be absolute");
        try {
          const stat = lstatSync(socket);
          if (!stat.isSocket() || stat.uid !== process.getuid())
            throw new Error(
              "Refusing to replace a non-owned socket or data file",
            );
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        rmSync(socket, { force: true });
        instance.server.listen(socket, () => {
          chmodSync(socket, 0o660);
          console.log(JSON.stringify({ event: "ready", transport: "unix" }));
        });
        return;
      }
      instance.server.listen(
        Number(process.env.PORT || 3000),
        process.env.HOST || "127.0.0.1",
        () => {
          console.log(
            JSON.stringify({
              event: "ready",
              port: instance.server.address().port,
            }),
          );
        },
      );
    })
    .catch(() => {
      console.error(JSON.stringify({ event: "startup_failed" }));
      process.exit(1);
    });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => {
      const deadline = setTimeout(() => process.exit(1), 10000);
      deadline.unref();
      instance
        .close()
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
    });
}
module.exports = { createApplication };
