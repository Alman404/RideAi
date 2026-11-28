import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { db } from './db.ts';

export interface PricingSettings {
  id: number;
  base_fare: number;
  per_km_rate: number;
  per_minute_rate: number;
  minimum_fare: number;
  maximum_fare: number;
  search_radius_km: number;
  gemini_model: string;
  updated_at: string;
}

export interface FareRecommendationInput {
  pickupAddress: string;
  destinationAddress: string;
  distanceKm: number;
  durationMinutes: number;
  trafficSummary?: string | null;
  pricingOverride?: Partial<PricingSettings> | null;
  onlineDriversCount?: number | null;
}

export interface FareRecommendationOutput {
  baseline_fare: number;
  recommended_fare: number;
  minimum_suggested_fare: number;
  maximum_suggested_fare: number;
  currency: 'PKR';
  reasoning: string;
  factors_considered: string[];
  confidence: 'high' | 'medium' | 'low';
  ai_available: boolean;
  model_used: string | null;
  context_snapshot: {
    local_time_lahore: string;
    online_drivers_count: number;
    active_searching_rides: number;
    historical_sample_size: number;
    historical_avg_pkr_per_km: number | null;
  };
}

export function getPricingSettings(): PricingSettings {
  return db.prepare('SELECT * FROM pricing_settings WHERE id = 1').get() as PricingSettings;
}

export function calculateBaselineFare(
  distanceKm: number,
  durationMinutes: number,
  settings: PricingSettings
): number {
  const raw =
    settings.base_fare +
    distanceKm * settings.per_km_rate +
    durationMinutes * settings.per_minute_rate;
  const clamped = Math.max(settings.minimum_fare, Math.min(settings.maximum_fare, raw));
  return Math.round(clamped / 5) * 5;
}

function getVerifiedContext(onlineDriversOverride?: number | null) {
  const dbOnlineDrivers = (
    db
      .prepare(
        "SELECT COUNT(*) as cnt FROM drivers WHERE verification_status = 'approved' AND availability_status = 'online'"
      )
      .get() as { cnt: number }
  ).cnt;
  const onlineDriversCount =
    typeof onlineDriversOverride === 'number' && onlineDriversOverride >= 0
      ? Math.round(onlineDriversOverride)
      : dbOnlineDrivers;

  const activeSearchingRides = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM rides WHERE ride_status IN ('requested', 'searching_driver')")
      .get() as { cnt: number }
  ).cnt;

  const history = db
    .prepare(
      `SELECT COUNT(*) as cnt, AVG(CASE WHEN distance_km > 0 THEN COALESCE(agreed_fare, baseline_fare) / distance_km ELSE NULL END) as avg_per_km
       FROM rides WHERE ride_status = 'completed'`
    )
    .get() as { cnt: number; avg_per_km: number | null };

  const lahoreTime = new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date());

  return {
    local_time_lahore: lahoreTime,
    online_drivers_count: onlineDriversCount,
    active_searching_rides: activeSearchingRides,
    historical_sample_size: history.cnt,
    historical_avg_pkr_per_km:
      history.cnt >= 3 && history.avg_per_km ? Math.round(history.avg_per_km) : null,
  };
}

export async function recommendFare(
  input: FareRecommendationInput
): Promise<FareRecommendationOutput> {
  const dbSettings = getPricingSettings();
  const ov = input.pricingOverride;
  const settings: PricingSettings = {
    ...dbSettings,
    base_fare: typeof ov?.base_fare === 'number' && ov.base_fare >= 0 ? ov.base_fare : dbSettings.base_fare,
    per_km_rate: typeof ov?.per_km_rate === 'number' && ov.per_km_rate >= 1 ? ov.per_km_rate : dbSettings.per_km_rate,
    per_minute_rate: typeof ov?.per_minute_rate === 'number' && ov.per_minute_rate >= 0 ? ov.per_minute_rate : dbSettings.per_minute_rate,
    minimum_fare: typeof ov?.minimum_fare === 'number' && ov.minimum_fare >= 10 ? ov.minimum_fare : dbSettings.minimum_fare,
    maximum_fare: typeof ov?.maximum_fare === 'number' && ov.maximum_fare >= 100 ? ov.maximum_fare : dbSettings.maximum_fare,
    search_radius_km: typeof ov?.search_radius_km === 'number' && ov.search_radius_km >= 1 ? ov.search_radius_km : dbSettings.search_radius_km,
    gemini_model: typeof ov?.gemini_model === 'string' && ov.gemini_model.trim() ? ov.gemini_model.trim() : dbSettings.gemini_model,
  };
  const baselineFare = calculateBaselineFare(input.distanceKm, input.durationMinutes, settings);
  const context = getVerifiedContext(input.onlineDriversCount);

  const minBound = Math.max(settings.minimum_fare, Math.round((baselineFare * 0.75) / 5) * 5);
  const maxBound = Math.min(settings.maximum_fare, Math.round((baselineFare * 1.45) / 5) * 5);

  const fallbackResponse = (reason: string): FareRecommendationOutput => ({
    baseline_fare: baselineFare,
    recommended_fare: baselineFare,
    minimum_suggested_fare: minBound,
    maximum_suggested_fare: Math.max(baselineFare + 20, maxBound),
    currency: 'PKR',
    reasoning: reason,
    factors_considered: ['distance_km', 'estimated_duration_minutes', 'configured_pricing_rules'],
    confidence: 'medium',
    ai_available: false,
    model_used: null,
    context_snapshot: context,
  });

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const hasOpenRouter = Boolean(openRouterKey && openRouterKey !== 'MY_OPENROUTER_API_KEY');
  const hasGemini = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');

  if (!hasOpenRouter && !hasGemini) {
    return fallbackResponse(
      'AI fare recommendation is temporarily unavailable. Showing deterministic baseline fare calculated from distance, estimated duration, and configured PKR pricing rates.'
    );
  }

  const promptPayload = {
    city: 'Lahore, Pakistan',
    currency: 'PKR',
    service_type: 'Motorcycle taxi (single passenger with driver)',
    pickup_address: input.pickupAddress,
    destination_address: input.destinationAddress,
    route_distance_km: input.distanceKm,
    estimated_duration_minutes: input.durationMinutes,
    traffic_information: input.trafficSummary ?? 'Not provided by routing source',
    local_time_lahore: context.local_time_lahore,
    verified_platform_supply_demand: {
      online_approved_drivers: context.online_drivers_count,
      active_searching_rides: context.active_searching_rides,
    },
    historical_completed_rides:
      context.historical_sample_size >= 3
        ? {
            completed_rides_count: context.historical_sample_size,
            average_pkr_per_km: context.historical_avg_pkr_per_km,
          }
        : 'Insufficient historical completed rides in database',
    configured_pricing_settings: {
      base_fare_pkr: settings.base_fare,
      per_km_rate_pkr: settings.per_km_rate,
      per_minute_rate_pkr: settings.per_minute_rate,
      minimum_fare_pkr: settings.minimum_fare,
      maximum_fare_pkr: settings.maximum_fare,
      deterministic_baseline_fare_pkr: baselineFare,
    },
  };

  const systemInstruction =
    'You are a fare pricing analyst for Ride AI, a motorcycle ride-hailing platform in Lahore, Pakistan. ' +
    'ONLY reference values explicitly present in the provided JSON payload. Never invent traffic, driver counts, or historical prices. ' +
    'Keep recommended_fare grounded near the deterministic_baseline_fare_pkr (typically within -15% to +25%), rounded to a clean multiple of 5 PKR, ' +
    'and strictly within [minimum_fare_pkr, maximum_fare_pkr]. Keep reasoning concise (1-2 factual sentences).';

  const normalizeAiPayload = (
    parsed: {
      recommended_fare: number;
      minimum_suggested_fare: number;
      maximum_suggested_fare: number;
      currency?: string;
      reasoning?: string;
      factors_considered?: string[];
      confidence?: string;
    },
    usedModel: string
  ): FareRecommendationOutput => {
    const clamp5 = (val: number, low: number, high: number) =>
      Math.round(Math.max(low, Math.min(high, Number(val) || baselineFare)) / 5) * 5;

    const recommended = clamp5(parsed.recommended_fare, settings.minimum_fare, settings.maximum_fare);
    const minSug = clamp5(parsed.minimum_suggested_fare, settings.minimum_fare, recommended);
    const maxSug = clamp5(parsed.maximum_suggested_fare, recommended, settings.maximum_fare);
    const confidence =
      parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
        ? parsed.confidence
        : 'medium';

    return {
      baseline_fare: baselineFare,
      recommended_fare: recommended,
      minimum_suggested_fare: Math.min(minSug, recommended),
      maximum_suggested_fare: Math.max(maxSug, recommended),
      currency: 'PKR',
      reasoning:
        typeof parsed.reasoning === 'string' && parsed.reasoning.length > 0
          ? parsed.reasoning
          : 'Recommendation based on route distance, estimated duration, and configured pricing settings.',
      factors_considered:
        Array.isArray(parsed.factors_considered) && parsed.factors_considered.length > 0
          ? parsed.factors_considered
          : ['distance', 'estimated_duration', 'base_fare'],
      confidence,
      ai_available: true,
      model_used: usedModel,
      context_snapshot: context,
    };
  };

  const extractJsonObject = (rawText: string) => {
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    return JSON.parse(cleaned);
  };

  if (hasOpenRouter && openRouterKey) {
    const configured = settings.gemini_model?.trim() || '';
    const openRouterModel = configured.includes('/') ? configured : 'google/gemini-2.5-flash';

    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.APP_URL || 'https://ride-ai.local',
          'X-Title': 'Ride AI',
        },
        body: JSON.stringify({
          model: openRouterModel,
          max_tokens: 450,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            {
              role: 'user',
              content:
                `Analyze these verified motorcycle ride parameters and return ONLY a JSON object with keys: ` +
                `recommended_fare (integer PKR), minimum_suggested_fare (integer PKR), maximum_suggested_fare (integer PKR), ` +
                `currency ("PKR"), reasoning (1-2 factual sentences), factors_considered (string array), confidence ("high"|"medium"|"low").\n\n` +
                JSON.stringify(promptPayload, null, 2),
            },
          ],
        }),
      });

      if (!resp.ok) {
        const errBody = await resp.text();
        throw new Error(`OpenRouter HTTP ${resp.status}: ${errBody}`);
      }

      const data = (await resp.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = data.choices?.[0]?.message?.content ?? '';
      const parsed = extractJsonObject(rawContent);
      return normalizeAiPayload(parsed, data.model || openRouterModel);
    } catch (error) {
      console.error('OpenRouter fare recommendation error:', error);
      if (!hasGemini) {
        return fallbackResponse(
          'AI fare recommendation is temporarily unavailable. Showing deterministic baseline fare calculated from route metrics and configured pricing settings.'
        );
      }
    }
  }

  if (hasGemini && geminiKey) {
    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const modelId = settings.gemini_model || 'gemini-4-hydrogen';

    try {
      const response = await ai.models.generateContent({
        model: modelId,
        contents: `Analyze these verified motorcycle ride parameters and recommend a fair fare in Pakistani Rupees (PKR).\n\n${JSON.stringify(promptPayload, null, 2)}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommended_fare: { type: Type.INTEGER, description: 'Recommended fare in PKR' },
              minimum_suggested_fare: { type: Type.INTEGER, description: 'Lower fair negotiation bound in PKR' },
              maximum_suggested_fare: { type: Type.INTEGER, description: 'Upper fair negotiation bound in PKR' },
              currency: { type: Type.STRING, description: 'Must be PKR' },
              reasoning: { type: Type.STRING, description: 'Concise factual explanation referencing only provided inputs' },
              factors_considered: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'List of verified input keys considered',
              },
              confidence: {
                type: Type.STRING,
                description: 'One of: high, medium, low',
              },
            },
            required: [
              'recommended_fare',
              'minimum_suggested_fare',
              'maximum_suggested_fare',
              'currency',
              'reasoning',
              'factors_considered',
              'confidence',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = extractJsonObject(rawText);
      return normalizeAiPayload(parsed, modelId);
    } catch (error) {
      console.error('Gemini fare recommendation error:', error);
    }
  }

  return fallbackResponse(
    'AI fare recommendation is temporarily unavailable. Showing deterministic baseline fare calculated from route metrics and configured pricing settings.'
  );
}
