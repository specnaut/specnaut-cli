#!/usr/bin/env bash

set -e

JSON_MODE=false
DRY_RUN=false
ALLOW_EXISTING=false
BRANCH_ONLY=false
SHORT_NAME=""
BRANCH_NUMBER=""
USE_TIMESTAMP=false
LINKED_ISSUE=""
EPIC_ISSUE=""
ARGS=()
# Digits whose value, leading zeros aside, is at most a signed 64-bit
# integer's maximum (cli#764). Past it bash arithmetic wraps
# silently and `[ -lt ]` fails open, so the bound is checked on the digits.
_fits_long() {
    local n="${1#"${1%%[!0]*}"}"
    [[ "$1" =~ ^[0-9]+$ ]] && { [ ${#n} -lt 19 ] || { [ ${#n} -eq 19 ] && [[ ! "$n" > 9223372036854775807 ]]; }; }
}
i=1
while [ $i -le $# ]; do
    arg="${!i}"
    case "$arg" in
        --json)
            JSON_MODE=true
            ;;
        --dry-run)
            DRY_RUN=true
            ;;
        --branch-only)
            BRANCH_ONLY=true
            ;;
        --allow-existing-branch)
            ALLOW_EXISTING=true
            ;;
        --short-name)
            i=$((i + 1))
            next_arg="${!i}"
            # Missing, or the next option (starts with --)
            if [ $i -gt $# ] || [[ "$next_arg" == --* ]]; then
                echo 'Error: --short-name requires a value' >&2
                exit 1
            fi
            SHORT_NAME="$next_arg"
            ;;
        --number)
            if [ $((i + 1)) -gt $# ]; then
                echo 'Error: --number requires a value' >&2
                exit 1
            fi
            i=$((i + 1))
            next_arg="${!i}"
            if ! _fits_long "$next_arg"; then
                echo "Error: --number requires a whole number up to 9223372036854775807" >&2
                exit 1
            fi
            BRANCH_NUMBER=$((10#$next_arg))
            ;;
        --timestamp)
            USE_TIMESTAMP=true
            ;;
        --issue)
            i=$((i + 1))
            next_arg="${!i}"
            if [ $i -gt $# ] || [[ "$next_arg" == --* ]]; then
                echo 'Error: --issue requires a value' >&2
                exit 1
            fi
            if ! _fits_long "$next_arg" || [ "$next_arg" -lt 1 ]; then
                echo "Error: --issue must be a positive integer up to 9223372036854775807 (got '$next_arg')" >&2
                exit 1
            fi
            # Its value, never its text: 042 is no JSON number.
            LINKED_ISSUE=$((10#$next_arg))
            ;;
        --epic)
            i=$((i + 1))
            next_arg="${!i}"
            if [ $i -gt $# ] || [[ "$next_arg" == --* ]]; then
                echo 'Error: --epic requires a value' >&2
                exit 1
            fi
            if ! _fits_long "$next_arg" || [ "$next_arg" -lt 1 ]; then
                echo "Error: --epic must be a positive integer up to 9223372036854775807 (got '$next_arg')" >&2
                exit 1
            fi
            EPIC_ISSUE=$((10#$next_arg))
            ;;
        --help|-h)
            echo "Usage: $0 [--json] [--dry-run] [--branch-only] [--allow-existing-branch] [--short-name <name>] [--number N] [--timestamp] [--issue <id>] [--epic <id>] <feature_description>"
            echo ""
            echo "Options:"
            echo "  --json              Output in JSON format"
            echo "  --dry-run           Compute branch name and paths without creating branches, directories, or files"
            echo "  --branch-only       Create ONLY the git branch — skip the spec directory + spec file."
            echo "                      Used by /task implement on the project spec backend: the spec lives on"
            echo "                      Specnaut Project and the branch is created at implement (not specify)."
            echo "  --allow-existing-branch  Switch to branch if it already exists instead of failing"
            echo "  --short-name <name> Provide a custom short name (2-4 words) for the branch"
            echo "  --number N          Specify branch number manually (overrides auto-detection)"
            echo "  --timestamp         Use timestamp prefix (YYYYMMDD-HHMMSS) instead of sequential numbering"
            echo "  --issue <id>        Link this feature to a backlog issue (id is a positive integer);"
            echo "                      surfaces in JSON output and is persisted to .specnaut/feature.json"
            echo "                      so /task merge can close the loop on the project board."
            echo "  --epic <id>         The epic the issue belongs to, or the issue itself when it is an epic"
            echo "                      with open children: the branch is the epic's, reused when it exists."
            echo "  --help, -h          Show this help message"
            echo ""
            echo "Examples:"
            echo "  $0 'Add user authentication system' --short-name 'user-auth'"
            echo "  $0 'Implement OAuth2 integration for API' --number 5"
            echo "  $0 --timestamp --short-name 'user-auth' 'Add user authentication'"
            echo "  $0 --issue 42 'Fix the off-by-one in pagination'"
            exit 0
            ;;
        *)
            ARGS+=("$arg")
            ;;
    esac
    i=$((i + 1))
done

FEATURE_DESCRIPTION="${ARGS[*]}"
if [ -z "$FEATURE_DESCRIPTION" ]; then
    echo "Usage: $0 [--json] [--dry-run] [--allow-existing-branch] [--short-name <name>] [--number N] [--timestamp] <feature_description>" >&2
    exit 1
fi

# Trim whitespace and validate description is not empty (e.g., user passed only whitespace)
FEATURE_DESCRIPTION=$(echo "$FEATURE_DESCRIPTION" | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')
if [ -z "$FEATURE_DESCRIPTION" ]; then
    echo "Error: Feature description cannot be empty or contain only whitespace" >&2
    exit 1
fi

# The project root: the directory holding .specnaut (get_repo_root in common.sh)
SCRIPT_DIR="$(CDPATH="" cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=SCRIPTDIR/common.sh
source "$SCRIPT_DIR/common.sh"
# shellcheck source=SCRIPTDIR/branch-naming.sh
source "$SCRIPT_DIR/branch-naming.sh"

prime_repo_state
REPO_ROOT=$(get_repo_root)

# Whether the root is in a git work tree, asked of git at the root (has_git)
if has_git; then HAS_GIT=true; else HAS_GIT=false; fi

cd "$REPO_ROOT"

SPECS_DIR="$REPO_ROOT/.specnaut/specs"
if [ "$DRY_RUN" != true ]; then
    mkdir -p "$SPECS_DIR"
fi

# Generate branch name
if [ -n "$SHORT_NAME" ]; then
    # Use provided short name, just clean it up
    BRANCH_SUFFIX=$(clean_branch_name "$SHORT_NAME")
else
    # Generate from description with smart filtering
    BRANCH_SUFFIX=$(generate_branch_name "$FEATURE_DESCRIPTION")
fi

# --- One branch per epic, never one per child ------------------------------
# The caller says which epic an issue belongs to (`--epic`), from the board's
# own parent link: `/task plan` reads it with the backlog's commands. This
# file stays backend-agnostic and makes no tracker call.
EPIC_BRANCH=""
if [ -n "$EPIC_ISSUE" ]; then
    echo "# issue ${LINKED_ISSUE:-?} belongs to epic #$EPIC_ISSUE — the branch belongs to the epic" >&2
fi

# When this invocation belongs to an epic, reuse the epic's existing branch
# rather than minting a second one; epic-branch.sh is the lookup's one home.
if [ -n "$EPIC_ISSUE" ] && [ "$HAS_GIT" = true ]; then
    _cur=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "")
    # Read as "no branch yet", a failed lookup would mint the epic a second branch.
    EPIC_BRANCH=$(bash "$SCRIPT_DIR/epic-branch.sh" "$EPIC_ISSUE") || {
        >&2 echo "Error: the epic branch lookup failed (exit $?). Repair: exit 1, install jq, then run this again; exit 4, archive each branch it lists whose tip another listed branch contains (git merge-base --is-ancestor <b> <other>; then git tag specnaut-archive/<b> <b> && git branch -D <b>) and run this again; branches that diverge are reported, each with git log --oneline <other>..<b>, and none is picked."
        exit 1
    }
    if [ -n "$EPIC_BRANCH" ]; then
        if [ "$EPIC_BRANCH" = "$_cur" ]; then
            echo "# already on the epic's branch '$EPIC_BRANCH' — reusing it, no branch created" >&2
        else
            echo "# epic #$EPIC_ISSUE already has branch '$EPIC_BRANCH' — reusing it, no branch created" >&2
        fi
    else
        echo "# epic #$EPIC_ISSUE has no branch yet — creating one for it" >&2
    fi
fi

# Warn if --number and --timestamp are both specified
if [ "$USE_TIMESTAMP" = true ] && [ -n "$BRANCH_NUMBER" ]; then
    >&2 echo "[specify] Warning: --number is ignored when --timestamp is used"
    BRANCH_NUMBER=""
fi

# Determine branch prefix. An epic's second, third and ninth child all land
# on the branch the epic already has: no number is computed for it, and no
# remote is scanned for one.
if [ -n "$EPIC_BRANCH" ]; then
    FEATURE_NUM=""
    BRANCH_NAME="$EPIC_BRANCH"
elif [ "$USE_TIMESTAMP" = true ]; then
    FEATURE_NUM=$(date +%Y%m%d-%H%M%S)
    BRANCH_NAME="${FEATURE_NUM}-${BRANCH_SUFFIX}"
else
    # Determine branch number
    if [ -z "$BRANCH_NUMBER" ]; then
        if [ "$DRY_RUN" = true ] && [ "$HAS_GIT" = true ]; then
            # Dry-run: query remotes via ls-remote (side-effect-free, no fetch)
            BRANCH_NUMBER=$(check_existing_branches "$SPECS_DIR" true)
        elif [ "$DRY_RUN" = true ]; then
            # Dry-run without git: local spec dirs only
            HIGHEST=$(get_highest_from_specs "$SPECS_DIR")
            BRANCH_NUMBER=$((HIGHEST + 1))
        elif [ "$HAS_GIT" = true ]; then
            # Check existing branches on remotes
            BRANCH_NUMBER=$(check_existing_branches "$SPECS_DIR")
        else
            # Fall back to local directory check
            HIGHEST=$(get_highest_from_specs "$SPECS_DIR")
            BRANCH_NUMBER=$((HIGHEST + 1))
        fi
    fi

    # Force base-10 interpretation to prevent octal conversion (e.g., 010 → 8 in octal, but should be 10 in decimal)
    FEATURE_NUM=$(printf "%03d" "$((10#$BRANCH_NUMBER))")
    BRANCH_NAME="${FEATURE_NUM}-${BRANCH_SUFFIX}"
fi

# GitHub enforces a 244-byte limit on branch names. An epic's branch exists
# already: a truncated name would be another branch, so it is refused instead.
MAX_BRANCH_LENGTH=244
if [ -n "$EPIC_BRANCH" ] && [ ${#EPIC_BRANCH} -gt $MAX_BRANCH_LENGTH ]; then
    >&2 echo "Error: the epic's branch '$EPIC_BRANCH' is over GitHub's $MAX_BRANCH_LENGTH-byte limit. Repair: rename it under the limit (git branch -m), then run this again."
    exit 1
elif [ ${#BRANCH_NAME} -gt $MAX_BRANCH_LENGTH ]; then
    # Trim the suffix to what the prefix (timestamp 15, or sequential 3, plus a hyphen) leaves,
    # dropping a trailing hyphen the cut created.
    MAX_SUFFIX_LENGTH=$((MAX_BRANCH_LENGTH - ${#FEATURE_NUM} - 1))
    TRUNCATED_SUFFIX=$(echo "$BRANCH_SUFFIX" | cut -c1-$MAX_SUFFIX_LENGTH)
    TRUNCATED_SUFFIX="${TRUNCATED_SUFFIX%-}"
    ORIGINAL_BRANCH_NAME="$BRANCH_NAME"
    BRANCH_NAME="${FEATURE_NUM}-${TRUNCATED_SUFFIX}"
    >&2 echo "[specify] Warning: Branch name exceeded GitHub's 244-byte limit"
    >&2 echo "[specify] Original: $ORIGINAL_BRANCH_NAME (${#ORIGINAL_BRANCH_NAME} bytes)"
    >&2 echo "[specify] Truncated to: $BRANCH_NAME (${#BRANCH_NAME} bytes)"
fi

FEATURE_DIR="$SPECS_DIR/$BRANCH_NAME"
SPEC_FILE="$FEATURE_DIR/plan.md"

# A failed create or switch says so in fixed text with git's exit code, never in
# git's message: it quotes refs and paths a committer chose (cli#752).
_SWITCH_REPAIR="set the uncommitted changes aside (git stash push --include-untracked), run this again, and report the stash; a branch checked out in another worktree (git worktree list) is planned from there."
if [ "$DRY_RUN" != true ]; then
    _switch_rc=0
    if [ "$HAS_GIT" = true ] && [ -n "$EPIC_BRANCH" ]; then
        # The epic's branch exists: switch to it, or stay on it. Reuse is the
        # point of the lookup, so it needs no --allow-existing-branch.
        [ "$_cur" = "$EPIC_BRANCH" ] || git checkout -q "$EPIC_BRANCH" >/dev/null 2>&1 || _switch_rc=$?
        if [ "$_switch_rc" != 0 ]; then
            >&2 echo "Error: Failed to switch to the epic's branch '$EPIC_BRANCH' (git exit $_switch_rc). Repair: $_SWITCH_REPAIR"
            exit 1
        fi
    elif [ "$HAS_GIT" = true ]; then
        _create_rc=0
        git checkout -q -b "$BRANCH_NAME" >/dev/null 2>&1 || _create_rc=$?
        if [ "$_create_rc" != 0 ]; then
            current_branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
            # Check if branch already exists
            if git branch --list "$BRANCH_NAME" 2>/dev/null | grep -q .; then
                if [ "$ALLOW_EXISTING" = true ]; then
                    # Already on the branch: continue; otherwise switch to it instead of failing.
                    [ "$current_branch" = "$BRANCH_NAME" ] || git checkout -q "$BRANCH_NAME" >/dev/null 2>&1 || _switch_rc=$?
                    if [ "$_switch_rc" != 0 ]; then
                        >&2 echo "Error: Failed to switch to existing branch '$BRANCH_NAME' (git exit $_switch_rc). Repair: $_SWITCH_REPAIR"
                        exit 1
                    fi
                elif [ "$USE_TIMESTAMP" = true ]; then
                    >&2 echo "Error: Branch '$BRANCH_NAME' already exists. Repair: run this again - a new second is a new timestamp."
                    exit 1
                else
                    >&2 echo "Error: Branch '$BRANCH_NAME' already exists. Repair: run this again without --number, which takes the next free number."
                    exit 1
                fi
            else
                >&2 echo "Error: Failed to create git branch '$BRANCH_NAME' (git exit $_create_rc). Repair: once no other git command holds the repository (.git/index.lock), run this again."
                exit 1
            fi
        fi
    else
        >&2 echo "[specify] Warning: Git repository not detected; skipped branch creation for $BRANCH_NAME"
    fi

    # --branch-only: create the branch above but skip the spec directory + file.
    # On the project spec backend the spec lives on Specnaut Project, so /task implement
    # only needs the branch (the decoupling point — no local .specnaut/specs/ dir).
    if [ "$BRANCH_ONLY" != true ]; then
        mkdir -p "$FEATURE_DIR"

        if [ ! -f "$SPEC_FILE" ]; then
            TEMPLATE=$(resolve_template "plan-template" "$REPO_ROOT") || true
            if [ -n "$TEMPLATE" ] && [ -f "$TEMPLATE" ]; then
                cp "$TEMPLATE" "$SPEC_FILE"
            else
                echo "Warning: Spec template not found; created empty spec file" >&2
                touch "$SPEC_FILE"
            fi
        fi
    fi

    # Inform the user how to persist the feature variable in their own shell
    printf '# To persist: export SPECIFY_FEATURE=%q\n' "$BRANCH_NAME" >&2
fi

# Compute the LINKED_ISSUE JSON value: integer when set, JSON null otherwise.
if [ -n "$LINKED_ISSUE" ]; then
    LINKED_ISSUE_JSON="$LINKED_ISSUE"
else
    LINKED_ISSUE_JSON="null"
fi

if $JSON_MODE; then
    if command -v jq >/dev/null 2>&1; then
        if [ "$DRY_RUN" = true ]; then
            jq_lf -cn \
                --arg branch_name "$BRANCH_NAME" \
                --arg spec_file "$SPEC_FILE" \
                --arg feature_num "$FEATURE_NUM" \
                --argjson linked_issue "$LINKED_ISSUE_JSON" \
                '{BRANCH_NAME:$branch_name,SPEC_FILE:$spec_file,FEATURE_NUM:$feature_num,LINKED_ISSUE:$linked_issue,DRY_RUN:true}'
        else
            jq_lf -cn \
                --arg branch_name "$BRANCH_NAME" \
                --arg spec_file "$SPEC_FILE" \
                --arg feature_num "$FEATURE_NUM" \
                --argjson linked_issue "$LINKED_ISSUE_JSON" \
                '{BRANCH_NAME:$branch_name,SPEC_FILE:$spec_file,FEATURE_NUM:$feature_num,LINKED_ISSUE:$linked_issue}'
        fi
    else
        if [ "$DRY_RUN" = true ]; then
            printf '{"BRANCH_NAME":"%s","SPEC_FILE":"%s","FEATURE_NUM":"%s","LINKED_ISSUE":%s,"DRY_RUN":true}\n' "$(json_escape "$BRANCH_NAME")" "$(json_escape "$SPEC_FILE")" "$(json_escape "$FEATURE_NUM")" "$LINKED_ISSUE_JSON"
        else
            printf '{"BRANCH_NAME":"%s","SPEC_FILE":"%s","FEATURE_NUM":"%s","LINKED_ISSUE":%s}\n' "$(json_escape "$BRANCH_NAME")" "$(json_escape "$SPEC_FILE")" "$(json_escape "$FEATURE_NUM")" "$LINKED_ISSUE_JSON"
        fi
    fi
else
    echo "BRANCH_NAME: $BRANCH_NAME"
    echo "SPEC_FILE: $SPEC_FILE"
    [ -z "$FEATURE_NUM" ] || echo "FEATURE_NUM: $FEATURE_NUM"
    if [ -n "$LINKED_ISSUE" ]; then
        echo "LINKED_ISSUE: $LINKED_ISSUE"
    fi
    if [ "$DRY_RUN" != true ]; then
        printf '# To persist in your shell: export SPECIFY_FEATURE=%q\n' "$BRANCH_NAME"
    fi
fi
