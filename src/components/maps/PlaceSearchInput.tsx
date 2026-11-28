import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Crosshair, MapPin, Search } from 'lucide-react';
import { LAHORE_CENTER, LAHORE_LANDMARKS, type PlaceLocation } from '../../types';

interface PlaceSearchInputProps {
  label: string;
  placeholder: string;
  value: PlaceLocation | null;
  onChange: (loc: PlaceLocation) => void;
  variant: 'pickup' | 'destination';
  onUseCurrentLocation?: () => void;
  geoLoading?: boolean;
  mapsEnabled: boolean;
}

export function PlaceSearchInput({
  label,
  placeholder,
  value,
  onChange,
  variant,
  onUseCurrentLocation,
  geoLoading,
  mapsEnabled,
}: PlaceSearchInputProps) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState(value?.address ?? '');
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value?.address ?? '');
  }, [value?.address]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!mapsEnabled || !placesLib || !focused) return;
    const trimmed = query.trim();
    if (trimmed.length < 2 || trimmed === value?.address) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        setLoadingSuggestions(true);
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['pk'],
          locationBias: {
            center: LAHORE_CENTER,
            radius: 35000,
          },
        });
        if (!cancelled) {
          setSuggestions(res.suggestions ?? []);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, focused, placesLib, mapsEnabled, value?.address]);

  const handleSelectPrediction = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      const loc = place.location;
      if (loc) {
        const address =
          place.formattedAddress ||
          place.displayName ||
          suggestion.placePrediction.text.text;
        onChange({
          address,
          lat: loc.lat(),
          lng: loc.lng(),
        });
        setQuery(address);
      }
      sessionTokenRef.current = null;
      setSuggestions([]);
      setFocused(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  const filteredLandmarks = LAHORE_LANDMARKS.filter(
    (l) =>
      !query.trim() ||
      query.trim() === value?.address ||
      l.address.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div ref={wrapperRef} className="relative">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs font-semibold text-neutral-700">{label}</span>
        {onUseCurrentLocation && (
          <button
            type="button"
            onClick={onUseCurrentLocation}
            disabled={geoLoading}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#111111] hover:underline cursor-pointer disabled:opacity-50"
          >
            <Crosshair className="w-3.5 h-3.5" />
            {geoLoading ? 'Locating…' : 'Use Current GPS'}
          </button>
        )}
      </div>

      <div className="relative flex items-center">
        <span className="absolute left-3.5 flex items-center justify-center pointer-events-none">
          {variant === 'pickup' ? (
            <span className="w-2.5 h-2.5 rounded-full bg-[#111111] block" />
          ) : (
            <span className="w-2.5 h-2.5 bg-[#b8f34a] border-[1.5px] border-[#111111] block" />
          )}
        </span>
        <input
          type="text"
          value={query}
          onFocus={() => setFocused(true)}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="w-full h-12 pl-9 pr-9 rounded-xl bg-[#f5f5f7] border border-transparent text-sm text-[#111111] placeholder:text-neutral-500 transition-colors focus:bg-white focus:border-[#111111] focus:outline-none"
        />
        <Search className="w-4 h-4 text-neutral-400 absolute right-3.5 pointer-events-none" />
      </div>

      {focused && (suggestions.length > 0 || filteredLandmarks.length > 0) && (
        <div className="absolute z-30 left-0 right-0 mt-1.5 bg-white rounded-xl border border-black/10 shadow-xl overflow-hidden max-h-64 overflow-y-auto">
          {loadingSuggestions && (
            <div className="px-3.5 py-2 text-xs text-neutral-500">Searching Lahore places…</div>
          )}

          {suggestions.map((sug, idx) => (
            <button
              key={`gmp-${idx}`}
              type="button"
              onClick={() => void handleSelectPrediction(sug)}
              className="w-full text-left px-3.5 py-2.5 hover:bg-[#f5f5f7] flex items-start gap-2.5 border-b border-black/[0.04] cursor-pointer"
            >
              <MapPin className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
              <span className="text-sm text-[#111111]">
                {sug.placePrediction?.text.text}
              </span>
            </button>
          ))}

          {suggestions.length === 0 && filteredLandmarks.length > 0 && (
            <div>
              <div className="px-3.5 py-1.5 text-[11px] font-semibold text-neutral-500 bg-[#f5f5f7]">
                Lahore Quick Locations
              </div>
              {filteredLandmarks.slice(0, 5).map((lm) => (
                <button
                  key={lm.address}
                  type="button"
                  onClick={() => {
                    onChange(lm);
                    setQuery(lm.address);
                    setFocused(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-[#f5f5f7] flex items-start gap-2.5 border-b border-black/[0.04] cursor-pointer"
                >
                  <MapPin className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" />
                  <span className="text-sm text-[#111111]">{lm.address}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
