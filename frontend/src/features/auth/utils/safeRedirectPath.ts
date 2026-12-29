/**
 * Where to go after login. `target` comes from the URL, so anyone can write it:
 * only a page of this site under the current language is accepted.
 *
 * The resolved path is checked and returned, never the raw text. The browser
 * would turn "/kh/..//evil.com" into "//evil.com", which is another site.
 */
export function safeRedirectPath(
  target: string | null,
  locale: string,
  fallback: string
): string {
  if (!target) return fallback;

  const origin = window.location.origin;
  let url: URL;
  try {
    url = new URL(target, origin);
  } catch {
    return fallback;
  }

  const home = `/${locale}`;
  const isInside = url.pathname === home || url.pathname.startsWith(`${home}/`);
  if (url.origin !== origin || !isInside) return fallback;

  return `${url.pathname}${url.search}${url.hash}`;
}
