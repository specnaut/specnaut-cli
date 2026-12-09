import { bundledCredentialPatterns } from "../../src/application/credential_patterns.ts";

/** What a test of a client that writes to Specnaut Project needs: the patterns it is handed, and its types. */
export type { FetchFn, ProjectClient } from "../../src/domain/project/project_client.ts";

/** The credential patterns this build carries: what a client that writes is handed. */
export const PATTERNS = bundledCredentialPatterns();
