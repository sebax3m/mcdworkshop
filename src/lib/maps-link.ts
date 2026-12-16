const MAPS_SEARCH_URL = "https://www.google.com/maps/search/?api=1&query=";

/**
 * Plain external Google Maps search link for an address. Only the address text
 * is sent, and only when the user clicks: the app itself makes no Maps request.
 */
export function googleMapsSearchUrl(address: string | null | undefined): string | null {
  const q = (address ?? "").replace(/\s+/g, " ").trim();
  if (!q) return null;
  return `${MAPS_SEARCH_URL}${encodeURIComponent(q)}`;
}
