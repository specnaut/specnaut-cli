import { CLOUD_LABEL, documented, fill } from "../scripts/backlog_doc.ts";

/**
 * cli#872 — the rows of `backlog.md`'s `## Backend: Specnaut Cloud`, each found there word for
 * word before it runs (`documented`): the doc is what the end-to-end run proves. `<key>`, `<d>`,
 * `<l>` and the rest are filled per call by `row`; `{project}` is `request.sh`'s own.
 */

const REQ = "bash .specnaut/scripts/backlog/request.sh";
const TASKS = "bash .specnaut/scripts/backlog/tasks.sh";
const PATCH = `> <d>/req.json && ${REQ} PATCH /tasks < <d>/req.json >/dev/null`;
const SCAN =
  '[ "$(bash .specnaut/scripts/backlog/secret-scan.sh --no-clean <d>/body.md)" = CLEAN ]';
const cloud = (command: string) => documented("cloud", command);

export const ROWS = {
  columns: cloud(
    `${REQ} GET '/columns?projectKey={project}' > <d>/columns.json && bash .specnaut/scripts/backlog/plan-check.sh --columns <d>`,
  ),
  list: cloud(String.raw`${TASKS} | jq -r '.tasks[] | "#\(.number)  \(.columnId)"'`),
  column: cloud(
    `${TASKS} | jq --arg c '<column id>' '.tasks[] | select(.columnId == $c) | .number'`,
  ),
  createRequest: cloud(
    `jq --arg k <key> --rawfile t <d>/title.txt --rawfile b <d>/body.md '{projectKey: $k, title: ($t | rtrimstr("\\n")), body: $b} + (if .parent then {parentNumber: .parent} else {} end)' <l> > <d>/req.json`,
  ),
  createSend: cloud(
    `${REQ} POST /tasks < <d>/req.json | jq .task.number | bash .specnaut/scripts/backlog/plan-check.sh --number <l>`,
  ),
  editTitle: cloud(
    `jq --arg k <key> --rawfile t <d>/title.txt '{projectKey: $k, number: .target, title: ($t | rtrimstr("\\n"))}' <l> ${PATCH}`,
  ),
  append: cloud(
    `set -o pipefail && ${REQ} GET "/tasks?projectKey={project}&number=$(jq -j .target <l>)" | jq -r '.task.body // ""' | tr -d '\\r' > <d>/old.md && cat <d>/old.md <d>/append.md > <d>/body.md && ${SCAN} && jq --arg k <key> --rawfile b <d>/body.md '{projectKey: $k, number: .target, body: $b}' <l> ${PATCH}`,
  ),
  classify: cloud(
    `jq --arg k <key> '{projectKey: $k, number: .target, ({Priority: "priority", Size: "size", IssueType: "type"}[.axis]): (.value | ascii_downcase)}' <l> ${PATCH}`,
  ),
  labels: cloud(`${REQ} GET '/labels?projectKey={project}' | jq -r '.labels[].name'`),
  label: cloud(CLOUD_LABEL),
  link: cloud(
    `jq --arg k <key> '{projectKey: $k, number: .target, parentNumber: .parent}' <l> ${PATCH}`,
  ),
  comment: cloud(
    `jq --arg k <key> --rawfile b <d>/comment.md '{projectKey: $k, number: .target, body: $b}' <l> > <d>/req.json && ${REQ} POST /comments < <d>/req.json >/dev/null`,
  ),
  move: cloud(`jq --arg k <key> '{projectKey: $k, number: .target, status}' <l> ${PATCH}`),
  openChildren: cloud(
    `${TASKS} "parentNumber=$(jq -j .target <l>)" | jq --arg done '<done id>' '.tasks[] | select(.columnId != $done) | .number'`,
  ),
  parent: cloud(
    `${REQ} GET '/tasks?projectKey={project}&number=<n>' | jq '.task.parentNumber // empty'`,
  ),
  close: cloud(
    `jq --arg k <key> --slurpfile c <d>/columns.json '{projectKey: $k, number: .target, status: ($c[0].columns | max_by(.order) | .name), closeReason: .reason}' <l> ${PATCH}`,
  ),
  activity: cloud(
    String
      .raw`${REQ} GET '/activity?projectKey={project}&limit=50' | jq -r '(.events[] | "\(.kind) #\(.number) \(.fromStage // "-") -> \(.toStage // "-")"), "cursor \(.cursor) hasMore \(.hasMore)"'`,
  ),
};
cloud("then again with `&cursor=<cursor>` while `hasMore` is true");
cloud("keep the last `cursor` in `.specnaut/.cloud-cursor-<key>`");

/** The Stage reconcile poll from `cursor`: the row as written, `&cursor=` added as it says. */
export const activityFrom = (cursor: string) =>
  ROWS.activity.replace("&limit=50'", `&limit=50&cursor=${cursor}'`);

/** A row filled for the run: the work directory `work`, the checked line `line-<k>.json`. */
export function row(command: string, key: string, values: Record<string, string> = {}): string {
  return fill(command, { "<key>": key, "<d>": "work", ...values });
}

/** The checked line `k` of the last plan, as a row names it. */
export const line = (k: number) => ({ "<l>": `work/line-${k}.json` });
