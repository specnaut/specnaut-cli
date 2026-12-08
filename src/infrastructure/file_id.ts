/**
 * Whether `info` carries a file id that names one file: reported, and exact. Deno reads Windows'
 * 64-bit file index into a number, and NTFS keeps a reuse count in its top 16 bits, so once a
 * record has been reused 32 times the index passes 2^53 and its low bits, the record, are rounded
 * away: files made one after the other then share one id (cli#880). A rounded id proves no more
 * than a missing one, and every comparison by file id asks this first.
 */
export const exactFileId = (info: Pick<Deno.FileInfo, "ino">): boolean =>
  Number.isSafeInteger(info.ino);
