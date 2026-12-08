/**
 * A file id as Deno reports Windows' once it passes 2^53 (cli#880): an NTFS index, reuse count 40
 * in its top 16 bits and record `record` below, read into a number, which rounds the record away.
 */
export const ntfsIndex = (record: bigint) => Number((40n << 48n) | record);

/** The id every stat below reports: two neighbouring records' number. */
export const ROUNDED_INO = ntfsIndex(1000n);

/** `info` with its file id reported rounded, as Windows' is past 2^53. */
export const withRoundedIno = (info: Deno.FileInfo): Deno.FileInfo => ({
  ...info,
  ino: ROUNDED_INO,
});

/** `Deno.statSync`, every file id reported rounded. */
export const roundedStat = (path: string): Deno.FileInfo => withRoundedIno(Deno.statSync(path));
