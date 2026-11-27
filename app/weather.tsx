'use client';

import { useEffect, useState } from 'react';
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, Sun } from 'lucide-react';
import { z } from 'zod';
import { isForecastDate } from './model';

const places = z.object({ results: z.array(z.object({
  name: z.string(), latitude: z.number(), longitude: z.number(),
})).default([]) });
const dailyValues = z.array(z.number().nullable());
const forecast = z.object({ daily: z.object({
  time: z.array(z.string()),
  weather_code: dailyValues,
  temperature_2m_max: dailyValues,
  temperature_2m_min: dailyValues,
  precipitation_probability_max: dailyValues,
}) });
type Daily = z.infer<typeof forecast>['daily'];
const cache = new Map<string, { expires: number; request: Promise<Daily | null> }>();
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function getJson(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Weather service unavailable');
  return response.json();
}

async function loadDaily(location: string) {
  const [city, state] = location.split(',').map(part => part.trim());
  const search = new URLSearchParams({ name: city + ', ' + state, countryCode: 'US', count: '20' });
  const { results } = places.parse(await getJson('https://geocoding-api.open-meteo.com/v1/search?' + search));
  const place = results.find(result => normalize(result.name) === normalize(city));
  if (!place) return null;

  const params = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    temperature_unit: 'fahrenheit',
    timezone: 'auto',
    forecast_days: '12',
  });
  return forecast.parse(await getJson('https://api.open-meteo.com/v1/forecast?' + params)).daily;
}

function getDaily(location: string, today: string) {
  const key = today + '|' + location.toLowerCase();
  const now = Date.now();
  for (const [cachedKey, value] of cache) {
    if (value.expires <= now) cache.delete(cachedKey);
  }
  const cached = cache.get(key);
  if (cached) return cached.request;
  const request = loadDaily(location);
  const record = { expires: now + 30 * 60_000, request };
  cache.set(key, record);
  void request.catch(() => { record.expires = Date.now() + 60_000; });
  return request;
}

function conditions(code: number) {
  if (code === 0) return { Icon: Sun, label: 'Clear' };
  if (code <= 2) return { Icon: Cloud, label: 'Partly cloudy' };
  if (code === 3) return { Icon: Cloud, label: 'Overcast' };
  if (code === 45 || code === 48) return { Icon: CloudFog, label: 'Fog' };
  if (code >= 95) return { Icon: CloudLightning, label: 'Thunderstorms' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { Icon: CloudSnow, label: 'Snow' };
  if ([56, 57, 66, 67].includes(code)) return { Icon: CloudRain, label: 'Freezing rain or drizzle' };
  if (code <= 55) return { Icon: CloudRain, label: 'Drizzle' };
  return { Icon: CloudRain, label: 'Rain' };
}

export function EntryWeather({ location, date, today }: { location: string; date: string; today: string }) {
  if (!location) return null;
  return (
    <span className="entry-weather">
      <span className="entry-location">{location}</span>
      {isForecastDate(date, today) && <Forecast key={location + '|' + today} location={location} date={date} today={today} />}
    </span>
  );
}

function Forecast({ location, date, today }: { location: string; date: string; today: string }) {
  const [daily, setDaily] = useState<Daily | null>();
  useEffect(() => {
    let active = true;
    const update = () => {
      void getDaily(location, today).then(
        data => { if (active) setDaily(data); },
        () => { if (active) setDaily(null); },
      );
    };
    update();
    const timer = setInterval(update, 30 * 60_000);
    return () => { active = false; clearInterval(timer); };
  }, [location, today]);

  const index = daily?.time.indexOf(date) ?? -1;
  const code = daily?.weather_code[index];
  const high = daily?.temperature_2m_max[index];
  const low = daily?.temperature_2m_min[index];
  const precipitation = daily?.precipitation_probability_max[index];
  if (code == null || high == null || low == null) {
    return <span className="forecast-card">{daily === undefined ? 'Loading forecast…' : 'Forecast unavailable'}</span>;
  }
  const { Icon, label } = conditions(code);
  return (
    <span className="forecast-card" aria-label="Weather forecast">
      <span className="forecast-condition"><Icon size={16} aria-hidden="true" />{label}</span>
      <span>High {Math.round(high)}°F / Low {Math.round(low)}°F</span>
      {precipitation != null && <span>{Math.round(precipitation)}% precipitation</span>}
    </span>
  );
}
