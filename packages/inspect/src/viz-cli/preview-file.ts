/** The suffix of a file that previews a machine file's states (`<stem>.preview.ts`); it is never a machine file. */
export const PREVIEW_SUFFIX = ".preview.ts";

/** True for a preview file: the Vite plugin's file list and `mantaq-viz` both skip it. */
export function isPreviewFile(file: string): boolean {
  return file.endsWith(PREVIEW_SUFFIX);
}
