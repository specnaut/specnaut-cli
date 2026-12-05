/** `s` as one single-quoted bash word: every byte literal, each `'` closed, escaped and reopened. */
const word = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/**
 * Runs `script` with bash in `cwd`, `args` as its positional parameters.
 *
 * Why a file: on Windows a native process's command line reaches bash through the MSYS runtime,
 * which brace- and glob-expands each argument (`{project}` arrives as `project`). Its `MSYS=noglob`
 * stops that, but also stops it reading the `\"` a native caller escapes a quote with, so a quoted
 * multi-word `bash -c` script splits on its spaces. So nothing but a plain file path crosses the
 * command line: the script and its arguments, quoted as bash words, are in the file bash reads.
 */
export async function bashFile(
  script: string,
  args: string[],
  opts: { cwd: string; env?: Record<string, string> },
): Promise<Deno.CommandOutput> {
  const file = await Deno.makeTempFile({ prefix: "bash-file-", suffix: ".sh" });
  try {
    await Deno.writeTextFile(file, `set -- ${args.map(word).join(" ")}\n${script}\n`);
    return await new Deno.Command("bash", {
      // `C:\…` as `C:/…`: bash reads a backslash in a path as an escape.
      args: [file.replaceAll("\\", "/")],
      cwd: opts.cwd,
      env: opts.env,
      stdout: "piped",
      stderr: "piped",
    }).output();
  } finally {
    await Deno.remove(file);
  }
}
