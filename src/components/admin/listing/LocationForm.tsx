'use client';

import { useRef, useState } from 'react';
import { useFormState } from 'react-dom';
import { Plus, Trash2 } from 'lucide-react';
import { saveLocationStep, type ListingActionState } from '@/app/admin/listing-actions';
import { NEARBY_TYPES } from '@/lib/listing';
import type { PlaceAddress } from '@/lib/geocode';
import { FormRow, FormSection, StepBody } from './parts';
import { PropertyMap, type Pin } from './PropertyMap';
import { StepFooter } from './StepFooter';
import { ErrorBanner } from './ScrollTop';

export interface LocationValues {
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;
  google_maps_url: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface Place {
  key: number;
  place_type: string;
  name: string;
  distance_km: number | null;
}

let nextKey = 1;

const ADDRESS_FIELDS = ['address_line1', 'address_line2', 'city', 'state', 'postal_code'] as const;

/** The pin the two coordinate boxes describe, or none while they are blank or half typed. */
function toPin(latitude: string, longitude: string): Pin | null {
  if (!latitude.trim() || !longitude.trim()) return null;
  const pin = { latitude: Number(latitude), longitude: Number(longitude) };
  return Math.abs(pin.latitude) <= 90 && Math.abs(pin.longitude) <= 180 ? pin : null;
}

export function LocationForm({
  hotelId,
  values,
  nearby,
  backHref,
}: {
  hotelId: string;
  values: LocationValues;
  nearby: { place_type: string; name: string; distance_km: number | null }[];
  backHref: string;
}) {
  const [state, action] = useFormState<ListingActionState, FormData>(saveLocationStep, {});
  const [places, setPlaces] = useState<Place[]>(() =>
    nearby.length
      ? nearby.map((p) => ({ ...p, key: nextKey++ }))
      : [
          { key: nextKey++, place_type: 'airport', name: '', distance_km: null },
          { key: nextKey++, place_type: 'railway', name: '', distance_km: null },
        ],
  );
  const [address, setAddress] = useState<PlaceAddress>(() => ({
    address_line1: values.address_line1 ?? '',
    address_line2: values.address_line2 ?? '',
    city: values.city ?? '',
    state: values.state ?? '',
    postal_code: values.postal_code ?? '',
  }));
  const [latitude, setLatitude] = useState(String(values.latitude ?? ''));
  const [longitude, setLongitude] = useState(String(values.longitude ?? ''));

  // What the map last filled in. Those fields and blank ones follow the pin;
  // anything typed by hand is left as it is.
  const fromMap = useRef<Partial<PlaceAddress>>({});
  function fillAddress(found: PlaceAddress) {
    const previous = fromMap.current;
    fromMap.current = found;
    setAddress((current) => {
      const next = { ...current };
      for (const field of ADDRESS_FIELDS) {
        if (!current[field].trim() || current[field] === previous[field]) next[field] = found[field];
      }
      return next;
    });
  }
  const addressInput = (name: keyof PlaceAddress) => ({
    id: name,
    name,
    className: 'input',
    value: address[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAddress((a) => ({ ...a, [name]: e.target.value })),
  });

  const err = (name: string) => state?.fieldErrors?.[name];

  return (
    <form action={action} noValidate>
      <input type="hidden" name="hotel_id" value={hotelId} />

      <StepBody title="Location" description="Where the property is. The website shows the address, a map and what is nearby.">
        <ErrorBanner state={state} />

        <FormSection
          title="Find your property"
          description="Search by property name, area and city, then set the pin on the exact spot. The address below is filled in for you."
        >
          <div className="py-4">
            <PropertyMap
              pin={toPin(latitude, longitude)}
              onPin={(pin) => {
                setLatitude(String(pin.latitude));
                setLongitude(String(pin.longitude));
              }}
              onAddress={fillAddress}
            />
          </div>
          <FormRow label="Map pin" hint="Set by the map. Type them only if you know the coordinates" error={err('latitude') ?? err('longitude')}>
            <div className="grid grid-cols-2 gap-3">
              <input name="latitude" className="input" inputMode="decimal" placeholder="Latitude" value={latitude} onChange={(e) => setLatitude(e.target.value)} aria-label="Latitude" />
              <input name="longitude" className="input" inputMode="decimal" placeholder="Longitude" value={longitude} onChange={(e) => setLongitude(e.target.value)} aria-label="Longitude" />
            </div>
          </FormRow>
          <FormRow
            label="Google Maps link"
            hint="Optional. Open the property in Google Maps, tap Share and paste the link"
            htmlFor="google_maps_url"
            error={err('google_maps_url')}
          >
            <input id="google_maps_url" name="google_maps_url" type="url" className="input" placeholder="https://maps.app.goo.gl/…" defaultValue={values.google_maps_url ?? ''} />
          </FormRow>
        </FormSection>

        <FormSection title="Address" description="Check it, and correct anything the map got wrong">
          <FormRow label="Street address" htmlFor="address_line1" error={err('address_line1')} required>
            <input {...addressInput('address_line1')} placeholder="Building, street" maxLength={200} />
          </FormRow>
          <FormRow label="Area / landmark" htmlFor="address_line2" error={err('address_line2')}>
            <input {...addressInput('address_line2')} placeholder="Near…" maxLength={200} />
          </FormRow>
          <FormRow label="City" htmlFor="city" error={err('city')} required>
            <input {...addressInput('city')} maxLength={80} />
          </FormRow>
          <FormRow label="State" htmlFor="state" error={err('state')} required>
            <input {...addressInput('state')} maxLength={80} />
          </FormRow>
          <FormRow label="PIN code" htmlFor="postal_code" error={err('postal_code')} required>
            <input {...addressInput('postal_code')} inputMode="numeric" maxLength={10} />
          </FormRow>
          <FormRow label="Country" htmlFor="country" error={err('country')}>
            <input id="country" name="country" className="input" defaultValue={values.country ?? 'India'} maxLength={80} />
          </FormRow>
        </FormSection>

        <FormSection title="What’s nearby" description="Airports, stations and sights, with their distance from the property">
          <div className="space-y-3 py-4">
            {places.map((place, i) => (
              <div key={place.key}>
                <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_8rem_auto]">
                  <select name="nearby_type" className="input" defaultValue={place.place_type} aria-label="Kind of place">
                    {NEARBY_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <input name="nearby_name" className="input" placeholder="Name, e.g. Goa International Airport" defaultValue={place.name} maxLength={120} aria-label="Place name" />
                  <input name="nearby_distance" className="input" inputMode="decimal" placeholder="km" defaultValue={place.distance_km ?? ''} aria-label="Distance in km" />
                  <button
                    type="button"
                    onClick={() => setPlaces((all) => all.filter((p) => p.key !== place.key))}
                    className="btn-ghost px-3"
                    aria-label="Remove this place"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                {err(`nearby.${i}`) ? <p className="mt-1 text-sm text-rose-600">{err(`nearby.${i}`)}</p> : null}
              </div>
            ))}
            {places.length < 12 ? (
              <button
                type="button"
                onClick={() => setPlaces((all) => [...all, { key: nextKey++, place_type: 'attraction', name: '', distance_km: null }])}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline"
              >
                <Plus className="h-4 w-4" /> Add a place
              </button>
            ) : null}
          </div>
        </FormSection>
      </StepBody>

      <StepFooter backHref={backHref} />
    </form>
  );
}
