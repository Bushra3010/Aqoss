/**
 * Place search for the listing's map: Photon, a free geocoder over
 * OpenStreetMap data (no key; it allows search-as-you-type, which OSM's own
 * Nominatim does not). Called from the browser.
 */

const PHOTON = 'https://photon.komoot.io';

/** The address fields a map place can fill in; blank when it doesn't say. */
export interface PlaceAddress {
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
}

export interface MapPlace {
  id: string;
  name: string;
  /** Everything after the name, e.g. "Aurangabad, Bihar, 824113". */
  detail: string;
  latitude: number;
  longitude: number;
  /** A whole town or state rather than one building or street. */
  isArea: boolean;
  address: PlaceAddress;
}

interface PhotonFeature {
  properties: {
    osm_type?: string;
    osm_id?: number;
    type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    locality?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    countrycode?: string;
  };
  geometry: { coordinates: [number, number] };
}

const joinParts = (...parts: (string | undefined)[]) =>
  parts.filter((p, i) => p && parts.indexOf(p) === i).join(', ');

function toPlace({ properties: p, geometry }: PhotonFeature): MapPlace {
  const [longitude, latitude] = geometry.coordinates;
  const street = p.street ?? (p.type === 'street' ? p.name : undefined);
  const area = p.locality ?? p.district ?? (p.type === 'locality' || p.type === 'district' ? p.name : undefined);
  const city = p.city ?? (p.type === 'city' ? p.name : undefined) ?? p.county;
  const state = p.state ?? (p.type === 'state' ? p.name : undefined);
  const name = p.name ?? (joinParts(p.housenumber, street) || area || city || 'Unnamed place');

  return {
    id: `${p.osm_type}${p.osm_id}`,
    name,
    detail: [street, area, city, p.county, state, p.postcode].filter((v, i, all) => v && v !== name && all.indexOf(v) === i).join(', '),
    latitude,
    longitude,
    isArea: !['house', 'street'].includes(p.type ?? ''),
    address: {
      address_line1: joinParts(p.housenumber, street),
      address_line2: area ?? '',
      city: city ?? '',
      state: state ?? '',
      postal_code: p.postcode ?? '',
    },
  };
}

async function photon(path: string, params: Record<string, string>, signal: AbortSignal): Promise<PhotonFeature[]> {
  const res = await fetch(`${PHOTON}${path}?${new URLSearchParams({ lang: 'en', ...params })}`, { signal });
  if (!res.ok) throw new Error(`Photon answered ${res.status}`);
  return ((await res.json()) as { features: PhotonFeature[] }).features;
}

/** Places in India matching what was typed. */
export async function searchPlaces(query: string, signal: AbortSignal): Promise<MapPlace[]> {
  const found = await photon('/api/', { q: query, limit: '6', countrycode: 'IN' }, signal);
  return found.map(toPlace);
}

/** The address around a pin. A neighbour's house number is not the property's, so it is left out. */
export async function addressAt(latitude: number, longitude: number, signal: AbortSignal): Promise<PlaceAddress | null> {
  const [nearest] = await photon('/reverse', { lat: String(latitude), lon: String(longitude), limit: '1' }, signal);
  if (!nearest) return null;
  return toPlace({ ...nearest, properties: { ...nearest.properties, housenumber: undefined } }).address;
}
