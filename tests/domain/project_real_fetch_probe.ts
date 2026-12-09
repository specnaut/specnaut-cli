// Run in its own process by project_real_fetch_test.ts, which holds no network
// permission: one request per client, on the real `fetch`, each outcome printed.

import { ProjectClient } from "../../src/domain/project/project_client.ts";
import { SpecClient } from "../../src/domain/project/spec_client.ts";
import { PATTERNS } from "./project_patterns_fixture.ts";

const api = Deno.args[0];
const describe = (e: unknown) => {
  const { name, status, reason } = e as { name: string; status?: number; reason?: string };
  return { name, status, reason };
};
const outcomes = [];
for (
  const call of [
    () => new ProjectClient(api).refresh("r"),
    () => new ProjectClient(api).listProjects("t"),
    () => new SpecClient(api, fetch, PATTERNS).putSteps("t", "K", 1, []),
  ]
) {
  outcomes.push(await call().then(() => "no error", describe));
}
console.log(JSON.stringify(outcomes));
