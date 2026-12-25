export function getStaticRouteUrl(currentHref: string): string | null {
  const current = new URL(currentHref);
  const route = current.searchParams.get('__quiz_route');
  if (!route || !route.startsWith('/') || route.startsWith('//')) return null;
  try {
    const restored = new URL(route, current.origin);
    if (restored.origin !== current.origin) return null;
    // Preserve redirect fragments without forwarding them to the server.
    return `${restored.pathname}${restored.search}${current.hash}`;
  } catch {
    return null;
  }
}
