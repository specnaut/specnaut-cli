**The merge's instruction check reads a branch's commands the way a shell does.** Redirects, arrays
that span lines, `case` branches, wrappers in any spelling, `path` arrays and PowerShell paths are
read for the program they start, and a form the check cannot pin down is asked about.

**A program Specnaut starts runs outside the project tree.** Its links are followed one folder at a
time, and on Windows it is started by name only when it is a native executable.

**The installer moves the binary only onto a free name or a regular file**, never through a link.
