"use strict";
const { createApplication } = require("./application");
const { chmodSync, rmSync } = require("node:fs");
if (require.main === module) {
  const instance = createApplication();
  instance.ready
    .then(() => {
      const socket = process.env.SOCKET_PATH;
      if (socket) {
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
