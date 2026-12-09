**Specnaut Project shows which agent did the work.** On the Specnaut Project backend, `/task` names
the agent behind every board write, so a task's activity credits the developer, reviewer or product
owner instead of an anonymous user. While a phase runs, its agent shows as working on the task; when
it ends, as idle. A review posts each seat's verdict with its finding counts. The session sets the
agent in `SPECNAUT_AGENT`, and both the shipped scripts and the binary's own Specnaut Project calls
send it.

**Attribution never slows the chain down.** A status or a verdict is one attempt of at most five
seconds. When Specnaut Project refuses it or is slow, the phase says it was not sent and carries on.
On GitHub, GitLab and local backends nothing is sent and nothing changes.
