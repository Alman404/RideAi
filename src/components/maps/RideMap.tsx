import React, { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Bike, Navigation } from 'lucide-react';
import { apiFetch, haversineKm } from '../../lib/api';
import { LAHORE_CENTER, type PlaceLocation } from '../../types';

export interface NearbyDriverPin {
  user_id: string;
  full_name: string;
  motorcycle_model: string;
  current_latitude: number;
  current_longitude: number;
  distance_from_pickup_km?: number;
  is_demo?: boolean;
}

export interface RouteMetrics {
  distanceKm: number;
  durationMinutes: number;
  source: 'google_routes_sdk' | 'google_routes_server' | 'haversine_fallback';
}

interface RideMapProps {
  pickup: PlaceLocation | null;
  destination: PlaceLocation | null;
  driverLocation?: { lat: number; lng: number; label?: string } | null;
  nearbyDrivers?: NearbyDriverPin[];
  selectionMode?: 'pickup' | 'destination' | null;
  onMapSelectPoint?: (lat: number, lng: number) => void;
  onRouteCalculated?: (metrics: RouteMetrics) => void;
  mapsEnabled: boolean;
}

function RoutePolylineEffect({
  pickup,
  destination,
  onRouteCalculated,
}: {
  pickup: PlaceLocation | null;
  destination: PlaceLocation | null;
  onRouteCalculated?: (metrics: RouteMetrics) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const callbackRef = useRef(onRouteCalculated);
  callbackRef.current = onRouteCalculated;

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (!map || !pickup || !destination) return;

    let cancelled = false;

    const fitFallbackBounds = () => {
      const bounds = new google.maps.LatLngBounds();
      bounds.extend({ lat: pickup.lat, lng: pickup.lng });
      bounds.extend({ lat: destination.lat, lng: destination.lng });
      map.fitBounds(bounds, 70);
    };

    const drawDirectFallback = (source: 'google_routes_server' | 'haversine_fallback', encoded?: string | null) => {
      if (cancelled) return;
      if (encoded && routesLib && (routesLib.Route as unknown as { decode?: (s: string) => google.maps.LatLng[] }).decode) {
        const path = (routesLib.Route as unknown as { decode: (s: string) => google.maps.LatLng[] }).decode(encoded);
        const poly = new google.maps.Polyline({
          path,
          strokeColor: '#111111',
          strokeWeight: 5,
          strokeOpacity: 0.9,
          map,
        });
        polylinesRef.current = [poly];
      } else {
        const poly = new google.maps.Polyline({
          path: [
            { lat: pickup.lat, lng: pickup.lng },
            { lat: destination.lat, lng: destination.lng },
          ],
          strokeColor: '#111111',
          strokeWeight: 4,
          strokeOpacity: 0.7,
          geodesic: true,
          map,
        });
        polylinesRef.current = [poly];
      }
      fitFallbackBounds();
      if (source === 'haversine_fallback') {
        const roadEstKm = Math.max(0.8, Math.round(haversineKm(pickup.lat, pickup.lng, destination.lat, destination.lng) * 1.28 * 100) / 100);
        const estMin = Math.max(4, Math.round(roadEstKm * 2.6));
        callbackRef.current?.({
          distanceKm: roadEstKm,
          durationMinutes: estMin,
          source: 'haversine_fallback',
        });
      }
    };

    const computeViaSdk = async () => {
      if (!routesLib) return;
      try {
        const request = {
          origin: { lat: pickup.lat, lng: pickup.lng },
          destination: { lat: destination.lat, lng: destination.lng },
          travelMode: 'TWO_WHEELER',
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        };

        let response: { routes?: Array<Record<string, unknown>> };
        try {
          response = await (routesLib.Route as unknown as {
            computeRoutes: (r: unknown) => Promise<{ routes?: Array<Record<string, unknown>> }>;
          }).computeRoutes(request);
        } catch {
          response = await (routesLib.Route as unknown as {
            computeRoutes: (r: unknown) => Promise<{ routes?: Array<Record<string, unknown>> }>;
          }).computeRoutes({ ...request, travelMode: 'DRIVING' });
        }

        if (cancelled) return;
        const primary = response.routes?.[0] as
          | {
              distanceMeters?: number;
              durationMillis?: number;
              viewport?: google.maps.LatLngBounds;
              createPolylines?: () => google.maps.Polyline[];
            }
          | undefined;

        if (!primary) {
          throw new Error('No route returned from SDK.');
        }

        if (typeof primary.createPolylines === 'function') {
          const lines = primary.createPolylines();
          lines.forEach((p) => {
            p.setOptions({ strokeColor: '#111111', strokeWeight: 5, strokeOpacity: 0.95 });
            p.setMap(map);
          });
          polylinesRef.current = lines;
        }
        if (primary.viewport) {
          map.fitBounds(primary.viewport, 60);
        } else {
          fitFallbackBounds();
        }

        const distanceKm = Math.max(
          0.5,
          Math.round(((primary.distanceMeters ?? 1000) / 1000) * 100) / 100
        );
        const durationMinutes = Math.max(
          2,
          Math.round((primary.durationMillis ?? 300000) / 60000)
        );
        callbackRef.current?.({
          distanceKm,
          durationMinutes,
          source: 'google_routes_sdk',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        // Fallback to server Routes proxy, then Haversine
        try {
          const proxyRes = await apiFetch<{
            distanceKm: number;
            durationMinutes: number;
            encodedPolyline: string | null;
          }>('/api/routes/compute', {
            method: 'POST',
            body: JSON.stringify({
              origin: { lat: pickup.lat, lng: pickup.lng },
              destination: { lat: destination.lat, lng: destination.lng },
            }),
          });
          if (!cancelled) {
            drawDirectFallback('google_routes_server', proxyRes.encodedPolyline);
            callbackRef.current?.({
              distanceKm: proxyRes.distanceKm,
              durationMinutes: proxyRes.durationMinutes,
              source: 'google_routes_server',
            });
          }
        } catch {
          drawDirectFallback('haversine_fallback');
        }
      }
    };

    void computeViaSdk();

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, routesLib, pickup, destination]);

  return null;
}

export function RideMap({
  pickup,
  destination,
  driverLocation,
  nearbyDrivers = [],
  selectionMode,
  onMapSelectPoint,
  onRouteCalculated,
  mapsEnabled,
}: RideMapProps) {
  const [mapLoadError, setMapLoadError] = useState(false);

  useEffect(() => {
    const onQuota = () => setMapLoadError(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Compute fallback route metrics if Google Maps isn't active
  useEffect(() => {
    if ((!mapsEnabled || mapLoadError) && pickup && destination) {
      const roadEstKm = Math.max(
        0.8,
        Math.round(haversineKm(pickup.lat, pickup.lng, destination.lat, destination.lng) * 1.28 * 100) / 100
      );
      const estMin = Math.max(4, Math.round(roadEstKm * 2.6));
      onRouteCalculated?.({
        distanceKm: roadEstKm,
        durationMinutes: estMin,
        source: 'haversine_fallback',
      });
    }
  }, [mapsEnabled, mapLoadError, pickup, destination, onRouteCalculated]);

  if (!mapsEnabled || mapLoadError) {
    // Clean, honest fallback coordinate view when Maps key is missing or quota exhausted
    return (
      <div className="w-full h-full min-h-[380px] rounded-2xl bg-[#f0eded] border border-black/[0.08] flex flex-col justify-between p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[#111111]">Lahore Coordinate Canvas (Maps Fallback)</p>
            <p className="text-xs text-neutral-600 mt-0.5">
              {mapLoadError
                ? 'Google Maps Platform quota reached or key unavailable. Distance uses road-adjusted Haversine estimate.'
                : 'Configure VITE_GOOGLE_MAPS_API_KEY to render interactive Google Maps tiles.'}
            </p>
          </div>
          <Navigation className="w-5 h-5 text-neutral-600 shrink-0" />
        </div>

        <div className="my-6 bg-white rounded-xl border border-black/[0.06] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="w-3 h-3 rounded-full bg-[#111111] mt-1 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-neutral-500">Pickup</p>
              <p className="text-sm font-medium text-[#111111]">
                {pickup ? `${pickup.address} (${pickup.lat.toFixed(4)}, ${pickup.lng.toFixed(4)})` : 'Not selected'}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="w-3 h-3 bg-[#b8f34a] border-[1.5px] border-[#111111] mt-1 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-neutral-500">Destination</p>
              <p className="text-sm font-medium text-[#111111]">
                {destination ? `${destination.address} (${destination.lat.toFixed(4)}, ${destination.lng.toFixed(4)})` : 'Not selected'}
              </p>
            </div>
          </div>
          {driverLocation && (
            <div className="flex items-start gap-3 pt-2 border-t border-black/[0.06]">
              <Bike className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-emerald-700">Assigned Driver GPS</p>
                <p className="text-sm font-mono tabular-nums text-[#111111]">
                  {driverLocation.lat.toFixed(4)}, {driverLocation.lng.toFixed(4)}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="text-xs text-neutral-500">
          Select locations using the Lahore Quick Locations dropdown or search inputs on the left.
        </div>
      </div>
    );
  }

  const center = pickup
    ? { lat: pickup.lat, lng: pickup.lng }
    : driverLocation
    ? { lat: driverLocation.lat, lng: driverLocation.lng }
    : LAHORE_CENTER;

  return (
    <div className="w-full h-full min-h-[380px] rounded-2xl overflow-hidden border border-black/[0.08] relative">
      {selectionMode && (
        <div className="absolute top-3 left-3 z-10 bg-[#111111] text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-md">
          Click anywhere on the map to set {selectionMode === 'pickup' ? 'Pickup' : 'Destination'}
        </div>
      )}

      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={center}
        defaultZoom={12}
        gestureHandling="greedy"
        disableDefaultUI={false}
        streetViewControl={false}
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%', minHeight: '380px' }}
        onClick={(ev) => {
          if (selectionMode && onMapSelectPoint && ev.detail.latLng) {
            onMapSelectPoint(ev.detail.latLng.lat, ev.detail.latLng.lng);
          }
        }}
      >
        {pickup && (
          <AdvancedMarker position={{ lat: pickup.lat, lng: pickup.lng }} title={`Pickup: ${pickup.address}`}>
            <div className="flex flex-col items-center">
              <div className="px-2 py-0.5 mb-1 rounded bg-[#111111] text-white text-[11px] font-semibold shadow-sm whitespace-nowrap">
                Pickup
              </div>
              <div className="w-4 h-4 rounded-full bg-[#111111] border-2 border-white shadow-md" />
            </div>
          </AdvancedMarker>
        )}

        {destination && (
          <AdvancedMarker position={{ lat: destination.lat, lng: destination.lng }} title={`Destination: ${destination.address}`}>
            <div className="flex flex-col items-center">
              <div className="px-2 py-0.5 mb-1 rounded bg-[#b8f34a] text-[#111111] border border-[#111111] text-[11px] font-bold shadow-sm whitespace-nowrap">
                Drop-off
              </div>
              <div className="w-4 h-4 bg-[#b8f34a] border-2 border-[#111111] shadow-md" />
            </div>
          </AdvancedMarker>
        )}

        {nearbyDrivers.map((drv) => (
          <AdvancedMarker
            key={drv.user_id}
            position={{ lat: drv.current_latitude, lng: drv.current_longitude }}
            title={`${drv.full_name} · ${drv.motorcycle_model}`}
          >
            <div className="w-8 h-8 rounded-full bg-white border-2 border-[#111111] flex items-center justify-center shadow-md">
              <Bike className="w-4 h-4 text-[#111111]" />
            </div>
          </AdvancedMarker>
        ))}

        {driverLocation && (
          <AdvancedMarker
            position={{ lat: driverLocation.lat, lng: driverLocation.lng }}
            title={driverLocation.label ?? 'Driver Location'}
          >
            <div className="flex flex-col items-center">
              <div className="px-2 py-0.5 mb-1 rounded bg-emerald-600 text-white text-[11px] font-semibold shadow-sm whitespace-nowrap">
                {driverLocation.label ?? 'Driver'}
              </div>
              <div className="w-9 h-9 rounded-full bg-[#b8f34a] border-2 border-[#111111] flex items-center justify-center shadow-lg">
                <Bike className="w-5 h-5 text-[#111111]" />
              </div>
            </div>
          </AdvancedMarker>
        )}

        <RoutePolylineEffect
          pickup={pickup}
          destination={destination}
          onRouteCalculated={onRouteCalculated}
        />
      </GoogleMap>
    </div>
  );
}
