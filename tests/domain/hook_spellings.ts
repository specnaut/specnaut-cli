/** How Specnaut spells a hook command, for the tests that read a user's settings. */

import { codexHookCommand } from "../../src/domain/hook_command.ts";

/** A Claude registration, spelled as `templates/harness-specific/claude/settings.json` spells it. */
export const claude = (script: string, args = "") =>
  `bash "$CLAUDE_PROJECT_DIR/.specnaut/hooks/${script}.sh"${args === "" ? "" : ` ${args}`}`;

/** A Codex registration of `<script>.sh`, its pinned hash `hash` repeated to 64 digits. */
export const codex = (script: string, hash: string, args = "codex", onChanged: 0 | 2 = 2) =>
  codexHookCommand({ script: `${script}.sh`, args, onChanged }, hash.repeat(64 / hash.length));
