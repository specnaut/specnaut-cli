// A stand-in for the Specnaut Project API, run as its own process through project_stub.ts by the project_*_test.ts
// beside it and by project_real_fetch_test.ts (the test suite itself holds no network permission).
// `/ok/…` answers; `/moved/…` sends a 307 to `/elsewhere/…`; `/status/<n>/…` answers n;
// `/partial/…` answers a body that is not the contract for a task or its children; `/dirty/…` and
// `/refused/…` answer strings that need normalizing, the second with `ok: false`; `/garbage/…`
// answers no JSON; `/created/<hex of a JSON value>/…` answers a task whose `createdAt` is that
// value and whose body holds a `created:` line; `/nocreated/…` answers a task without the field;
// `/limit/<status>/<n>/<retry-after>/…` answers <status> to the first <n> requests on any `/limit/`
// path, with a Retry-After of <retry-after> (none for `-`, an HTTP-date for `date`), then answers;
// `/slow/<ms>/…` answers after <ms> milliseconds.
// Every request is one JSON line in `<dir>/requests.log`.

const dir = Deno.args[0];
const ANSWER = {
  ok: true,
  columns: [{ id: "c1", name: "Todo", order: 1 }, { id: "c2", name: "Done", order: 2 }],
  task: {
    key: "K-1",
    number: 1,
    title: "t",
    columnId: "c1",
    parentNumber: 2,
    createdAt: "2026-01-02T03:04:05.123Z",
  },
  tasks: [{ number: 2, title: "child", columnId: "c1" }],
  events: [],
  hasMore: false,
  cursor: "",
};

const CONTROL =
  "\x00\x07\x08\x0b\x1b]0;x\r\x1f\x7f\u0080\u009b\u009f\u200e\u200f\u202e\u2066\u2069";
const DIRTY = {
  ok: true,
  columns: ANSWER.columns.map((c) => ({ ...c, name: `${c.name}${CONTROL}` })),
  task: {
    ...ANSWER.task,
    key: `K-1${CONTROL}`,
    title: `t\nnext${CONTROL}`,
    body: `first\nsecond\tthird\u2028fourth${CONTROL}`,
    parentNumber: `2${CONTROL}`,
    createdAt: `2026-01-02T03:04:05Z\nnext${CONTROL}`,
  },
  tasks: [{
    number: 2,
    title: `child\nnext\u2028café 日本 👩‍💻${CONTROL}`,
    columnId: "c1",
  }],
  events: [
    { kind: "created", number: 1, toStage: `Todo\nnext${CONTROL}` },
    { kind: "moved", number: "7 x", fromStage: "old -> extra", toStage: "new -> more" },
  ],
  hasMore: false,
  cursor: "",
};
const REFUSED = { ok: false, error: `no${CONTROL}`, [`key${CONTROL}`]: 1 };

/** The answer of the `/created/` and `/nocreated/` routes; null for any other path. */
function createdAnswer(pathname: string): Response | null {
  const hex = pathname.match(/^\/created\/([^/]+)\//)?.[1];
  if (hex) {
    const bytes = Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
    const createdAt = JSON.parse(new TextDecoder().decode(bytes));
    const body = "created:\t2000-01-01T00:00:00Z";
    return Response.json({ ...ANSWER, task: { ...ANSWER.task, body, createdAt } });
  }
  if (pathname.startsWith("/nocreated/")) {
    const { createdAt: _, ...task } = ANSWER.task;
    return Response.json({ ...ANSWER, task });
  }
  return null;
}

/** How many requests the `/limit/` route has refused so far. */
let refused = 0;

/** The `/limit/` route's refusal, while it lasts; null once spent or for any other path. */
function limitAnswer(pathname: string): Response | null {
  const m = pathname.match(/^\/limit\/(\d+)\/(\d+)\/([^/]+)\//);
  if (!m || refused >= Number(m[2])) return null;
  refused++;
  const value = m[3] === "date" ? new Date(Date.now() + 1000).toUTCString() : m[3];
  // A name in neither usual case: a reader must match it case-insensitively.
  const headers: Record<string, string> = value === "-" ? {} : { "retry-AFTER": value };
  return new Response('{"ok":false}', { status: Number(m[1]), headers });
}

const server = Deno.serve({
  hostname: "127.0.0.1",
  port: 0,
  onListen: ({ port }) => Deno.writeTextFileSync(`${dir}/port`, String(port)),
}, async (req) => {
  // The request's path, not a file path: `pathname` is right here on every OS.
  const { origin, pathname: path } = new URL(req.url);
  const line = {
    method: req.method,
    path,
    authorization: req.headers.get("authorization"),
    agent: req.headers.get("x-specnaut-agent"),
    extra: req.headers.get("x-from-user-config"),
    body: await req.text(),
  };
  await Deno.writeTextFile(`${dir}/requests.log`, JSON.stringify(line) + "\n", { append: true });
  if (path.startsWith("/moved/")) {
    const to = path.replace("/moved/", "/elsewhere/");
    return new Response("{}", { status: 307, headers: { Location: `${origin}${to}` } });
  }
  const slow = path.match(/^\/slow\/(\d+)\//)?.[1];
  if (slow) await new Promise((r) => setTimeout(r, Number(slow)));
  const limited = limitAnswer(path);
  if (limited) return limited;
  const status = path.match(/^\/status\/(\d+)\//)?.[1];
  if (status) return new Response(null, { status: Number(status) });
  if (path.startsWith("/partial/") && path.endsWith("/tasks")) {
    return Response.json({ ok: false });
  }
  if (path.startsWith("/garbage/")) {
    return new Response("<html>\x1b[31m", { status: 200 });
  }
  if (path.startsWith("/dirty/")) return Response.json(DIRTY);
  if (path.startsWith("/refused/")) return Response.json(REFUSED);
  return createdAnswer(path) ?? Response.json(ANSWER);
});

await server.finished;
