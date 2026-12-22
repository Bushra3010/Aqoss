'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Map as LeafletMap, Marker } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Loader2, LocateFixed, MapPin } from 'lucide-react';
import { addressAt, searchPlaces, type MapPlace, type PlaceAddress } from '@/lib/geocode';
import { cn } from '@/lib/utils';

export interface Pin {
  latitude: number;
  longitude: number;
}

const INDIA: [number, number] = [22.8, 80];
const PIN_HTML =
  '<svg viewBox="0 0 24 32" width="36" height="48" aria-hidden="true"><path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.6 12 32 12 32s12-11.4 12-20.1C24 5.3 18.6 0 12 0z" fill="#dc2626" stroke="#fff" stroke-width="1.2"/><circle cx="12" cy="12" r="4.5" fill="#fff"/></svg>';

/** Six decimals is about 10 cm, and what the database keeps. */
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Search for the property, or click the map, to drop a pin that can then be
 * dragged into place. `onPin` hears every move; `onAddress` follows with
 * whatever address the map knows for that spot.
 */
export function PropertyMap({
  pin,
  onPin,
  onAddress,
}: {
  pin: Pin | null;
  onPin: (pin: Pin) => void;
  onAddress: (address: PlaceAddress) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const leaflet = useRef<typeof import('leaflet') | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const [ready, setReady] = useState(false);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MapPlace[] | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'search' | 'locate' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const listId = useId();

  function placePin(latitude: number, longitude: number, address?: PlaceAddress) {
    const next = { latitude: round(latitude), longitude: round(longitude) };
    setMessage(null);
    onPin(next);
    lookup.current?.abort();
    if (address) {
      onAddress(address);
      return;
    }
    const controller = new AbortController();
    lookup.current = controller;
    // The pin is what matters; without an address the owner types it.
    addressAt(next.latitude, next.longitude, controller.signal)
      .then((found) => found && !controller.signal.aborted && onAddress(found))
      .catch(() => {});
  }

  // Leaflet's listeners are attached once, so they reach the latest render here.
  const placePinRef = useRef(placePin);
  placePinRef.current = placePin;

  useEffect(() => {
    let cancelled = false;
    // Leaflet touches `window` as it loads, so it can't be imported on the server.
    import('leaflet').then((module) => {
      if (cancelled || !box.current) return;
      const L = module.default ?? module;
      leaflet.current = L;
      const created = L.map(box.current, { scrollWheelZoom: false, zoomControl: false }).setView(INDIA, 4);
      L.control.zoom({ position: 'bottomright' }).addTo(created);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(created);
      // The wheel scrolls the page until the map has been clicked.
      created.on('focus', () => created.scrollWheelZoom.enable());
      created.on('blur', () => created.scrollWheelZoom.disable());
      created.on('click', (e) => placePinRef.current(e.latlng.lat, e.latlng.lng));
      map.current = created;
      setReady(true);
    });
    return () => {
      cancelled = true;
      lookup.current?.abort();
      map.current?.remove();
      map.current = null;
      marker.current = null;
      setReady(false);
    };
  }, []);

  const latitude = pin?.latitude;
  const longitude = pin?.longitude;
  useEffect(() => {
    const L = leaflet.current;
    if (!ready || !L || !map.current) return;
    if (latitude === undefined || longitude === undefined) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (!marker.current) {
      const created = L.marker([latitude, longitude], {
        draggable: true,
        title: 'Drag to the exact spot',
        icon: L.divIcon({ html: PIN_HTML, className: '', iconSize: [36, 48], iconAnchor: [18, 48] }),
      }).addTo(map.current);
      created.on('dragend', () => {
        const at = created.getLatLng();
        placePinRef.current(at.lat, at.lng);
      });
      marker.current = created;
      // First pin on a map of the whole country: go to it.
      if (map.current.getZoom() < 12) map.current.setView([latitude, longitude], 16);
    }
    marker.current.setLatLng([latitude, longitude]);
    if (!map.current.getBounds().contains([latitude, longitude])) map.current.panTo([latitude, longitude]);
  }, [ready, latitude, longitude]);

  useEffect(() => {
    const text = query.trim();
    if (!open || text.length < 3) {
      setResults(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setBusy('search');
      try {
        const found = await searchPlaces(text, controller.signal);
        setResults(found);
        setHighlight(0);
        setMessage(null);
      } catch {
        if (controller.signal.aborted) return;
        setResults(null);
        setMessage('Search is not available right now. Click the map to place the pin instead.');
      } finally {
        if (!controller.signal.aborted) setBusy(null);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
      setBusy((b) => (b === 'search' ? null : b));
    };
  }, [query, open]);

  function choose(place: MapPlace) {
    setQuery(place.name);
    setOpen(false);
    map.current?.setView([place.latitude, place.longitude], place.isArea ? 14 : 17);
    placePin(place.latitude, place.longitude, place.address);
    if (place.isArea) setMessage('Now drag the pin, or click the map, to mark the property’s exact spot.');
  }

  function locate() {
    if (!navigator.geolocation) {
      setMessage('This browser cannot share its location.');
      return;
    }
    setBusy('locate');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setBusy(null);
        map.current?.setView([coords.latitude, coords.longitude], 17);
        placePin(coords.latitude, coords.longitude);
      },
      () => {
        setBusy(null);
        setMessage('Your location could not be read. Allow location access, or search instead.');
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Enter here picks a place; it must not submit the whole step.
    if (e.key === 'Enter') e.preventDefault();
    if (e.key === 'Escape') setOpen(false);
    if (!open || !results?.length) return;
    if (e.key === 'Enter') choose(results[highlight]);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    }
  }

  const showList = open && results !== null;

  return (
    <div>
      {/* `isolate` keeps Leaflet's own z-indexes from covering the CRM's top bar. */}
      <div className="relative isolate overflow-hidden rounded-xl border border-slate-200">
        <div ref={box} className="h-[420px] w-full bg-slate-100 sm:h-[500px]" role="application" aria-label="Map of the property" />

        <div className="absolute inset-x-3 top-3 z-[1000] sm:inset-x-4 sm:top-4">
          <div className="flex items-center gap-3 rounded-lg bg-white pl-4 pr-2 shadow-md ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-blue-600">
            <MapPin className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
            <input
              type="text"
              role="combobox"
              aria-label="Search for your property"
              aria-expanded={showList}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={showList && results.length ? `${listId}-${highlight}` : undefined}
              autoComplete="off"
              className="min-w-0 flex-1 border-0 bg-transparent py-3.5 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:ring-0"
              placeholder="Enter your property name, area, city"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
              onKeyDown={onKeyDown}
            />
            {busy === 'search' ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" aria-hidden="true" /> : null}
            <button
              type="button"
              onClick={locate}
              disabled={busy === 'locate'}
              className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
              aria-label="Use my current location"
            >
              {busy === 'locate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}
              <span className="hidden sm:inline">Use my location</span>
            </button>
          </div>

          <ul
            id={listId}
            role="listbox"
            aria-label="Places found"
            className={cn('mt-1.5 max-h-72 overflow-y-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200', !showList && 'hidden')}
          >
            {results?.map((place, i) => (
              <li
                key={`${place.id}-${i}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === highlight}
                // Before the input's blur, which closes the list.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(place);
                }}
                onMouseEnter={() => setHighlight(i)}
                className={cn('cursor-pointer px-4 py-2.5', i === highlight && 'bg-slate-100')}
              >
                <p className="truncate text-sm font-semibold text-slate-900">{place.name}</p>
                {place.detail ? <p className="truncate text-xs text-slate-500">{place.detail}</p> : null}
              </li>
            ))}
            {results?.length === 0 ? (
              <li className="px-4 py-2.5 text-sm text-slate-600">
                Couldn’t find it. Search for the area or city, then click the map where the property is.
              </li>
            ) : null}
          </ul>
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-500" role="status">
        {message ?? (pin ? 'Drag the pin to the property’s exact spot.' : 'Search, or click the map, to place the pin.')}
      </p>
    </div>
  );
}
