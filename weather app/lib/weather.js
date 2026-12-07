import { toLocalDayKey, toLocalDayLabel, toLocalHourMinute } from './utils';

const API_KEY = process.env.NEXT_PUBLIC_OPENWEATHER_API_KEY;
const WEATHER_BASE_URL = 'https://api.openweathermap.org/data/2.5';
const OPEN_METEO_GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

const WMO_MAP = {
  0: { main: 'Clear', description: 'clear sky', day: '01d', night: '01n' },
  1: { main: 'Clouds', description: 'mainly clear', day: '02d', night: '02n' },
  2: { main: 'Clouds', description: 'partly cloudy', day: '02d', night: '02n' },
  3: { main: 'Clouds', description: 'overcast clouds', day: '04d', night: '04n' },
  45: { main: 'Mist', description: 'fog', day: '50d', night: '50n' },
  48: { main: 'Mist', description: 'depositing rime fog', day: '50d', night: '50n' },
  51: { main: 'Drizzle', description: 'light drizzle', day: '09d', night: '09n' },
  53: { main: 'Drizzle', description: 'moderate drizzle', day: '09d', night: '09n' },
  55: { main: 'Drizzle', description: 'dense drizzle', day: '09d', night: '09n' },
  61: { main: 'Rain', description: 'slight rain', day: '10d', night: '10n' },
  63: { main: 'Rain', description: 'moderate rain', day: '10d', night: '10n' },
  65: { main: 'Rain', description: 'heavy rain', day: '10d', night: '10n' },
  71: { main: 'Snow', description: 'slight snow', day: '13d', night: '13n' },
  73: { main: 'Snow', description: 'moderate snow', day: '13d', night: '13n' },
  75: { main: 'Snow', description: 'heavy snow', day: '13d', night: '13n' },
  80: { main: 'Rain', description: 'rain showers', day: '09d', night: '09n' },
  81: { main: 'Rain', description: 'moderate rain showers', day: '09d', night: '09n' },
  82: { main: 'Rain', description: 'violent rain showers', day: '09d', night: '09n' },
  95: { main: 'Thunderstorm', description: 'thunderstorm', day: '11d', night: '11n' },
  96: { main: 'Thunderstorm', description: 'thunderstorm with hail', day: '11d', night: '11n' },
  99: { main: 'Thunderstorm', description: 'thunderstorm with heavy hail', day: '11d', night: '11n' },
};

function mapWmoCode(code, isDay = 1) {
  const entry = WMO_MAP[code] || WMO_MAP[2];
  return {
    main: entry.main,
    description: entry.description,
    icon: isDay ? entry.day : entry.night,
  };
}

function toDailyForecast(forecastList = [], tzOffsetSeconds = 0) {
  const grouped = new Map();

  forecastList.forEach((item) => {
    const key = toLocalDayKey(item.dt, tzOffsetSeconds);
    if (!grouped.has(key)) {
      grouped.set(key, {
        dt: item.dt,
        min: item.main.temp_min,
        max: item.main.temp_max,
        icon: item.weather[0].icon,
        description: item.weather[0].main,
      });
      return;
    }

    const existing = grouped.get(key);
    existing.min = Math.min(existing.min, item.main.temp_min);
    existing.max = Math.max(existing.max, item.main.temp_max);
    grouped.set(key, existing);
  });

  return Array.from(grouped.values())
    .slice(0, 7)
    .map((day) => ({
      ...day,
      day: toLocalDayLabel(day.dt, tzOffsetSeconds),
      min: Number(day.min.toFixed(1)),
      max: Number(day.max.toFixed(1)),
    }));
}

function toHourlyForecast(forecastList = [], tzOffsetSeconds = 0) {
  return forecastList.slice(0, 24).map((item) => ({
    time: toLocalHourMinute(item.dt, tzOffsetSeconds),
    temp: Number(item.main.temp.toFixed(1)),
    icon: item.weather[0].icon,
    description: item.weather[0].description,
  }));
}

async function requestJson(url) {
  const response = await fetch(url, { cache: 'no-store' });

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.message || payload?.reason || 'Unable to fetch weather data.');
  }

  return response.json();
}

async function getOpenMeteoBundle(city) {
  const geoUrl = `${OPEN_METEO_GEO_URL}?name=${encodeURIComponent(city.trim())}&count=1&language=en&format=json`;
  const geoPayload = await requestJson(geoUrl);
  const location = geoPayload?.results?.[0];

  if (!location) {
    throw new Error(`City "${city.trim()}" not found.`);
  }

  const forecastUrl =
    `${OPEN_METEO_FORECAST_URL}?latitude=${location.latitude}&longitude=${location.longitude}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,surface_pressure,wind_speed_10m` +
    `&hourly=temperature_2m,weather_code,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
    `&wind_speed_unit=ms&timezone=auto&forecast_days=7`;

  const data = await requestJson(forecastUrl);
  const currentMeta = mapWmoCode(data.current.weather_code, data.current.is_day);
  const timezoneOffset = data.utc_offset_seconds ?? 0;

  const current = {
    city: location.name,
    country: location.country_code || '',
    temp: Number(data.current.temperature_2m.toFixed(1)),
    feelsLike: Number(data.current.apparent_temperature.toFixed(1)),
    humidity: Math.round(data.current.relative_humidity_2m),
    pressure: Math.round(data.current.surface_pressure),
    windSpeed: Number(data.current.wind_speed_10m.toFixed(1)),
    icon: currentMeta.icon,
    description: currentMeta.description,
    timestamp: Date.now(),
    timezoneOffset,
  };

  const daily = (data.daily?.time || []).slice(0, 7).map((dateStr, idx) => {
    const meta = mapWmoCode(data.daily.weather_code[idx], 1);
    const dt = Math.floor(Date.parse(`${dateStr}T12:00:00Z`) / 1000);
    return {
      dt,
      day: new Date(`${dateStr}T12:00:00Z`).toLocaleDateString('en-US', {
        weekday: 'short',
        timeZone: 'UTC',
      }),
      min: Number(data.daily.temperature_2m_min[idx].toFixed(1)),
      max: Number(data.daily.temperature_2m_max[idx].toFixed(1)),
      icon: meta.icon,
      description: meta.main,
    };
  });

  const currentHourPrefix = (data.current.time || '').slice(0, 13);
  const times = data.hourly?.time || [];
  let startIdx = times.findIndex((t) => t.startsWith(currentHourPrefix));
  if (startIdx < 0) startIdx = 0;

  const hourly = times.slice(startIdx, startIdx + 24).map((timeStr, offset) => {
    const idx = startIdx + offset;
    const meta = mapWmoCode(data.hourly.weather_code[idx], data.hourly.is_day[idx]);
    return {
      time: timeStr.slice(11, 16),
      temp: Number(data.hourly.temperature_2m[idx].toFixed(1)),
      icon: meta.icon,
      description: meta.description,
    };
  });

  return { current, daily, hourly, source: 'live' };
}

export async function getWeatherBundle(city) {
  if (!city?.trim()) {
    throw new Error('Please enter a valid city.');
  }

  if (!API_KEY) {
    return getOpenMeteoBundle(city);
  }

  const currentUrl = `${WEATHER_BASE_URL}/weather?q=${encodeURIComponent(city)}&appid=${API_KEY}&units=metric`;
  const currentPayload = await requestJson(currentUrl);

  const forecastUrl = `${WEATHER_BASE_URL}/forecast?lat=${currentPayload.coord.lat}&lon=${currentPayload.coord.lon}&appid=${API_KEY}&units=metric`;
  const forecastPayload = await requestJson(forecastUrl);

  const current = {
    city: currentPayload.name,
    country: currentPayload.sys.country,
    temp: Number(currentPayload.main.temp.toFixed(1)),
    feelsLike: Number(currentPayload.main.feels_like.toFixed(1)),
    humidity: currentPayload.main.humidity,
    pressure: currentPayload.main.pressure,
    windSpeed: Number(currentPayload.wind.speed.toFixed(1)),
    icon: currentPayload.weather[0].icon,
    description: currentPayload.weather[0].description,
    timestamp: currentPayload.dt * 1000,
    timezoneOffset: currentPayload.timezone,
  };

  const timezoneOffset = currentPayload.timezone ?? 0;
  const daily = toDailyForecast(forecastPayload.list, timezoneOffset);
  const hourly = toHourlyForecast(forecastPayload.list, timezoneOffset);

  return { current, daily, hourly, source: 'live' };
}
