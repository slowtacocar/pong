const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { after, before, test } = require("node:test");
const { setTimeout: sleep } = require("node:timers/promises");

let address;
let child;

before(async () => {
  if (process.env.PONG_TEST_URL) {
    address = process.env.PONG_TEST_URL;
  } else {
    const probe = createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const { port } = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    address = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ["server/index.js"], {
      env: { ...process.env, PORT: String(port) },
      stdio: "inherit",
    });
  }

  for (let attempt = 0; attempt < 300; attempt++) {
    if (child && child.exitCode !== null) throw new Error("Pong server exited");
    try {
      if ((await fetch(address, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {
      // The application may still be starting.
    }
    await sleep(100);
  }
  throw new Error("Pong server did not start");
});

after(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const stopped = once(child, "exit");
    child.kill("SIGTERM");
    await stopped;
  }
});

async function connect(t) {
  const url = new URL("/socket.io/?EIO=4&transport=websocket", address);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  t.after(() => socket.close());
  const queue = [];
  const waiters = [];

  socket.addEventListener("message", ({ data }) => {
    if (data === "2") {
      socket.send("3");
      return;
    }

    const waiter = waiters.find((w) => w.matches(data));
    if (waiter) {
      waiters.splice(waiters.indexOf(waiter), 1);
      clearTimeout(waiter.timer);
      waiter.resolve(data);
    } else {
      queue.push(data);
    }
  });

  function receive(matches) {
    const matching = queue.findIndex(matches);
    if (matching !== -1) return Promise.resolve(queue.splice(matching, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { matches, resolve };
      waiter.timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(waiter), 1);
        reject(new Error("Timed out waiting for Socket.IO frame"));
      }, 10000);
      waiters.push(waiter);
    });
  }

  await receive((frame) => frame.startsWith("0"));
  socket.send("40");
  await receive((frame) => frame.startsWith("40"));

  return { socket, receive };
}

test("serves the browser game and the matching Socket.IO client", async () => {
  const page = await fetch(address);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Pong<\/title>/);
  assert.equal((await fetch(new URL("/socket.io/socket.io.js", address))).status, 200);
});

test("starts a single-player game over Engine.IO 4", async (t) => {
  const connection = await connect(t);
  connection.socket.send('421["play"]');
  assert.equal(await connection.receive((frame) => frame.startsWith("431")), '431["player1"]');
  const frame = await connection.receive((frame) => frame.startsWith('42["ball"'));
  const [, ball] = JSON.parse(frame.slice(2));
  assert.equal(typeof ball.x, "number");
  assert.equal(typeof ball.y, "number");
});

test("lets two players join the same multiplayer room", async (t) => {
  const first = await connect(t);
  const second = await connect(t);
  const room = `smoke-${crypto.randomUUID()}`;
  first.socket.send(`421${JSON.stringify(["join", room])}`);
  assert.equal(await first.receive((frame) => frame.startsWith("431")), '431["player1"]');
  second.socket.send(`421${JSON.stringify(["join", room])}`);
  assert.equal(await second.receive((frame) => frame.startsWith("431")), '431["player2"]');
  assert.match(await first.receive((frame) => frame.startsWith('42["ball"')), /^42/);
  assert.match(await second.receive((frame) => frame.startsWith('42["ball"')), /^42/);
});
