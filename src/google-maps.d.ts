declare namespace google {
  namespace maps {
    interface LatLngLiteral {
      lat: number;
      lng: number;
    }

    class LatLng {
      constructor(lat: number, lng: number);
      lat(): number;
      lng(): number;
    }

    class LatLngBounds {
      constructor(sw?: LatLngLiteral | LatLng, ne?: LatLngLiteral | LatLng);
      extend(point: LatLngLiteral | LatLng): LatLngBounds;
    }

    class Polyline {
      constructor(opts?: Record<string, unknown>);
      setMap(map: unknown): void;
      setOptions(opts: Record<string, unknown>): void;
    }

    namespace places {
      class AutocompleteSessionToken {
        constructor();
      }

      interface Place {
        displayName?: string;
        formattedAddress?: string;
        location?: LatLng;
        fetchFields(opts: { fields: string[] }): Promise<void>;
      }

      interface AutocompleteSuggestion {
        placePrediction?: {
          text: { text: string };
          toPlace(): Place;
        };
      }

      const AutocompleteSuggestion: {
        fetchAutocompleteSuggestions(request: {
          input: string;
          sessionToken?: AutocompleteSessionToken;
          includedRegionCodes?: string[];
          locationBias?: unknown;
        }): Promise<{ suggestions: AutocompleteSuggestion[] }>;
      };
    }

    namespace routes {
      const Route: {
        computeRoutes(request: unknown): Promise<{ routes?: Array<Record<string, unknown>> }>;
        decode?: (encoded: string) => LatLng[];
      };
    }
  }
}
