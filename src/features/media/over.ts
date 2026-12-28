import type { Embed } from '../../format/embed';

/** Pictures that lie over a picture, such as ink: files of the same page, as big as the whole picture. Used wherever a
 *  picture is shown outside its page: in full view, when it is copied, and in an export. */
export const overPicture: ((e: Embed) => string | null)[] = [];
export const layersOf = (e: Embed): string[] => overPicture.map((f) => f(e)).filter((n): n is string => !!n);
