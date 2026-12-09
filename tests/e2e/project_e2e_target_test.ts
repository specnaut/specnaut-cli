import { assertEquals } from "@std/assert";
import { redactor } from "./project_e2e_harness.ts";
import { API_VAR, gate, OPT_IN_VAR, TOKEN_VAR } from "./project_e2e_target.ts";

/**
 * cli#872 — the gate in front of the end-to-end run against a real Specnaut Project: it runs only
 * when asked through its own task, skips naming what is missing, and refuses the production API
 * however its address is spelled. It runs in every `deno task test`, with no instance.
 */

const env = (vars: Record<string, string>) => (k: string) => vars[k];
const asked = (api?: string, token = "tok-e2e") =>
  env({
    [OPT_IN_VAR]: "1",
    ...(api === undefined ? {} : { [API_VAR]: api }),
    ...(token ? { [TOKEN_VAR]: token } : {}),
  });

Deno.test("project e2e gate: outside its own task it is skipped, whatever the environment sets", () => {
  const g = gate(env({ [API_VAR]: "http://localhost:8080", [TOKEN_VAR]: "tok-e2e" }));
  assertEquals(
    "skip" in g && g.skip.includes("deno task test:project-e2e"),
    true,
    JSON.stringify(g),
  );
});

Deno.test("project e2e gate: a missing variable is a skip naming it, never a run", () => {
  for (
    const [vars, missing] of [
      [asked(undefined, ""), `${API_VAR}, ${TOKEN_VAR}`],
      [asked("http://localhost:8080", ""), TOKEN_VAR],
      [asked(undefined), API_VAR],
      [asked("  "), API_VAR],
    ] as const
  ) {
    const g = gate(vars);
    assertEquals("skip" in g && g.skip.endsWith(`not set: ${missing}`), true, JSON.stringify(g));
  }
});

Deno.test("project e2e gate: the production API is refused in every spelling, its address never echoed", () => {
  for (
    const api of [
      "https://api.specnaut.com",
      "https://api.specnaut.com/",
      "HTTPS://API.SPECNAUT.COM",
      "https://Api.Specnaut.Com:443//",
      "https://api.specnaut.com./",
      " https://api.specnaut.com ",
      "https://api.specnaut.com/api/v1",
      "https://someone@api.specnaut.com",
      "http://api.specnaut.com",
      // `URL` reads the host as `x`; curl reads `x\` as user info and the host as production.
      "https://x\\@api.specnaut.com",
    ]
  ) {
    const g = gate(asked(api));
    assertEquals("refuse" in g, true, `${api}: ${JSON.stringify(g)}`);
    assertEquals(JSON.stringify(g).toLowerCase().includes("api.specnaut.com"), false, api);
  }
});

Deno.test("project e2e gate: a production address the CLI itself would use is refused as production", () => {
  for (
    const api of [
      "https://api.specnaut.com",
      "https://Api.Specnaut.Com:443//",
      " https://api.specnaut.com/api/v1 ",
    ]
  ) {
    const g = gate(asked(api));
    assertEquals(
      "refuse" in g && g.refuse.includes("production"),
      true,
      `${api}: ${JSON.stringify(g)}`,
    );
  }
});

Deno.test("project e2e gate: no URL, or plain http to another host, is refused before the token leaves", () => {
  for (const api of ["not a url", "ftp://localhost", "http://project.example.com"]) {
    const g = gate(asked(api));
    assertEquals("refuse" in g, true, `${api}: ${JSON.stringify(g)}`);
    assertEquals(JSON.stringify(g).includes(api), false, api);
  }
});

Deno.test("project e2e gate: an address curl would read apart from the check is refused", () => {
  for (
    const api of [
      "https://x\\@project.example.com",
      "https://project.example.com.",
      "HTTP://LOCALHOST:1",
    ]
  ) {
    const g = gate(asked(api));
    assertEquals("refuse" in g, true, `${api}: ${JSON.stringify(g)}`);
  }
});

Deno.test("project e2e gate: a non-production instance runs, with the address the CLI normalises it to", () => {
  for (
    const [api, want] of [
      ["http://localhost:8080", "http://localhost:8080"],
      ["http://127.0.0.1:8080/", "http://127.0.0.1:8080"],
      ["http://[::1]:1", "http://[::1]:1"],
      ["https://project.example.com ", "https://project.example.com"],
    ]
  ) {
    const g = gate(asked(api));
    assertEquals("run" in g && g.run.apiUrl === want && g.run.token === "tok-e2e", true, api);
  }
});

Deno.test("project e2e redactor: the address, in every form curl prints it, and the token are hidden", () => {
  const redact = redactor({ apiUrl: "http://127.0.0.1:38771/", token: "tok-e2e-secret" });
  const out = redact(
    "curl: (7) Failed to connect to 127.0.0.1 port 38771 after 0 ms\n" +
      "GET http://127.0.0.1:38771/api/v1/tasks with tok-e2e-secret, ids 38771 and 200",
  );
  for (const s of ["127.0.0.1", "port 38771", ":38771", "tok-e2e-secret"]) {
    assertEquals(out.includes(s), false, `${s} in ${out}`);
  }
  assertEquals(out.includes("ids 38771 and 200"), true, "a bare number is not the address");
});

Deno.test("project e2e redactor: the address is hidden in any case, and read as text, not a pattern", () => {
  const redact = redactor({ apiUrl: "https://project.example.com:8443", token: "tok-e2e-secret" });
  const out = redact(
    "Could not resolve host: PROJECT.Example.COM\n" +
      "GET HTTPS://Specnaut Project.Example.Com:8443/x TOK-E2E-SECRET\n" +
      "projectXexampleYcom stays",
  ).toLowerCase();
  for (const s of ["project.example.com", "8443", "tok-e2e-secret"]) {
    assertEquals(out.includes(s), false, `${s} in ${out}`);
  }
  assertEquals(out.includes("projectxexampleycom stays"), true, "a dot is not a wildcard");
});
