import { assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { DENO_DIR } from "./spawn_env.ts";
import { FileCredentialStore } from "../../src/infrastructure/credential_store.ts";

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

async function runSpecnaut(
  args: string[],
  env: Record<string, string>,
  cwd?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const p = new Deno.Command("deno", {
    args: ["run", "--allow-read", "--allow-write", "--allow-run", "--allow-env", MAIN, ...args],
    cwd,
    env: { DENO_DIR, ...env },
    clearEnv: true,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  });
  const { code, stdout, stderr } = await p.output();
  return {
    code,
    stdout: new TextDecoder().decode(stdout),
    stderr: new TextDecoder().decode(stderr),
  };
}

Deno.test("`project token` echoes SPECNAUT_PROJECT_TOKEN (headless escape hatch)", async () => {
  const r = await runSpecnaut(
    ["project", "token", "--api-url", "https://api.example.com"],
    {
      SPECNAUT_PROJECT_TOKEN: "sfc_headless_xyz",
      SPECNAUT_PROJECT_API_URL: "https://api.example.com/",
      PATH: Deno.env.get("PATH") ?? "",
    },
  );
  assertEquals(r.code, 0, r.stderr);
  assertEquals(r.stdout.trim(), "sfc_headless_xyz");
});

// monorepo#44 — the headless token is bound to no deployment: it is handed over
// for the canonical endpoint or the one the environment names, never for a URL
// a repository chose (its api_url, or a command line it runs).
Deno.test("`project token` hands the headless token over for the canonical endpoint", async () => {
  const r = await runSpecnaut(
    ["project", "token", "--api-url", "https://api.specnaut.com/"],
    { SPECNAUT_PROJECT_TOKEN: "sfc_headless_xyz", PATH: Deno.env.get("PATH") ?? "" },
  );
  assertEquals(r.code, 0, r.stderr);
  assertEquals(r.stdout.trim(), "sfc_headless_xyz");
});

Deno.test("`project token` refuses the headless token for a deployment the environment did not name", async () => {
  const home = await Deno.makeTempDir({ prefix: "specnaut-nohome-" });
  try {
    for (const url of ["https://api.example.com", "https://api.specnaut.com.evil.test"]) {
      const r = await runSpecnaut(
        ["project", "token", "--api-url", url],
        {
          HOME: home,
          SPECNAUT_PROJECT_TOKEN: "sfc_headless_xyz",
          PATH: Deno.env.get("PATH") ?? "",
        },
      );
      assertEquals(r.code, 1, url);
      assertEquals(r.stdout.includes("sfc_headless_xyz"), false, url);
      assertStringIncludes(r.stderr, "is not sent to", url);
      assertStringIncludes(r.stderr, "not authenticated", url);
      // The env's token was just refused: setting it is not the way out.
      assertEquals(r.stderr.includes("(or set SPECNAUT_PROJECT_TOKEN)"), false, r.stderr);
    }
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});

// Plain http to a host that is not loopback is no API URL at all: the command stops on the URL,
// before any token is chosen, and the headless one is never printed.
Deno.test("`project token` refuses a plain-http API URL before it reaches any token", async () => {
  const home = await Deno.makeTempDir({ prefix: "specnaut-nohome-" });
  try {
    const url = "http://api.specnaut.com";
    const r = await runSpecnaut(
      ["project", "token", "--api-url", url],
      { HOME: home, SPECNAUT_PROJECT_TOKEN: "sfc_headless_xyz", PATH: Deno.env.get("PATH") ?? "" },
    );
    assertEquals(r.code, 1, url);
    assertEquals(r.stdout.includes("sfc_headless_xyz"), false, url);
    // The reason is plain http, not a malformed URL (cli#787).
    assertStringIncludes(r.stderr, "plain http", url);
    assertEquals(r.stderr.includes("invalid Specnaut Project API URL"), false, r.stderr);
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});

// cli#736 — one refusal policy: warn, then the user's own login for that deployment.
// HOME alone places the store on every OS, Windows included, because the store reads
// HOME first. The cross-smoke (windows-latest) job runs this test.
Deno.test("`project token` refused the headless token: it warns, then uses the login stored for that URL", async () => {
  const home = await Deno.makeTempDir({ prefix: "specnaut-home-" });
  const url = "https://project.example.test";
  try {
    // Backslashes on Windows, as the store must accept: its own default path uses "/".
    await new FileCredentialStore(join(home, ".specnaut", "credentials.json")).save(url, {
      accessToken: "stored-login",
      refreshToken: "r",
      accessExpiresAt: 8.64e15,
    });
    const stored = await Array.fromAsync(Deno.readDir(join(home, ".specnaut")));
    assertEquals(stored.map((e) => e.name), ["credentials.json"]);
    const r = await runSpecnaut(
      ["project", "token", "--api-url", url],
      { HOME: home, SPECNAUT_PROJECT_TOKEN: "sfc_headless_xyz", PATH: Deno.env.get("PATH") ?? "" },
    );
    assertEquals(r.code, 0, r.stderr);
    assertEquals(r.stdout.trim(), "stored-login");
    assertStringIncludes(r.stderr, "is not sent to");
    assertEquals(r.stderr.includes("sfc_headless_xyz"), false, r.stderr);
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});

Deno.test("`project token` with no env + no stored creds → exit 1 with guidance", async () => {
  // HOME points at an empty temp dir so there's no credentials file to find.
  const home = await Deno.makeTempDir({ prefix: "specnaut-nohome-" });
  try {
    const r = await runSpecnaut(
      ["project", "token", "--api-url", "https://api.example.com"],
      { HOME: home, PATH: Deno.env.get("PATH") ?? "" },
    );
    assertEquals(r.code, 1);
    assertStringIncludes(r.stderr, "project login");
    // The one command that reads the variable may offer it.
    assertStringIncludes(r.stderr, "SPECNAUT_PROJECT_TOKEN");
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});

// cli#737 — only some commands read the variable, and each says the truth about it.
Deno.test("`project orgs` and `project board` logged out: log in, and the variable would not help", async () => {
  const home = await Deno.makeTempDir({ prefix: "specnaut-nohome-" });
  try {
    await Deno.mkdir(join(home, ".specnaut"));
    await Deno.writeTextFile(
      join(home, ".specnaut", "backlog-config.yml"),
      "backend: project\nproject_key: K\n",
    );
    for (const sub of ["orgs", "board"]) {
      // The token would be accepted here: only a command that ignores it says log in.
      const url = "https://api.example.com";
      const env = {
        HOME: home,
        SPECNAUT_PROJECT_TOKEN: "x",
        SPECNAUT_PROJECT_API_URL: url,
        PATH: Deno.env.get("PATH") ?? "",
      };
      const r = await runSpecnaut(["project", sub, "--api-url", url], env, home);
      assertEquals(r.code, 1, r.stderr);
      assertStringIncludes(r.stderr, "project login");
      assertStringIncludes(r.stderr, "does not read SPECNAUT_PROJECT_TOKEN");
    }
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});

Deno.test("`project login` with no terminal says which commands the variable serves", async () => {
  const r = await runSpecnaut(["project", "login"], { PATH: Deno.env.get("PATH") ?? "" });
  assertEquals(r.code, 2, r.stderr);
  assertStringIncludes(r.stderr, "`project orgs` and `project board` need this login");
});

Deno.test("`project token` prints only a well-formed token, from the environment too", async () => {
  const r = await runSpecnaut(["project", "token", "--api-url", "https://api.specnaut.com"], {
    SPECNAUT_PROJECT_TOKEN: "a\x1bb",
    PATH: Deno.env.get("PATH") ?? "",
  });
  assertEquals([r.code, r.stdout], [1, ""], r.stderr);
  assertStringIncludes(r.stderr, "fix SPECNAUT_PROJECT_TOKEN");
  assertEquals(r.stderr.includes("project login"), false, r.stderr);
});

Deno.test("`project token` prints only a well-formed stored token", async () => {
  const home = await Deno.makeTempDir({ prefix: "specnaut-home-" });
  const url = "https://project.example.test";
  try {
    await new FileCredentialStore(join(home, ".specnaut", "credentials.json")).save(url, {
      accessToken: "a\x1bb",
      refreshToken: "r",
      accessExpiresAt: 8.64e15,
    });
    const r = await runSpecnaut(["project", "token", "--api-url", url], {
      HOME: home,
      PATH: Deno.env.get("PATH") ?? "",
    });
    assertEquals([r.code, r.stdout], [1, ""], r.stderr);
    assertStringIncludes(r.stderr, "not usable; run `specnaut project login`");
  } finally {
    await Deno.remove(home, { recursive: true });
  }
});
