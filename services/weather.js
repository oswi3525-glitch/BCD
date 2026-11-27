// services/weather.js - Open-Meteo (miễn phí, không key) + icon OpenWeatherMap
import axios from 'axios';
import * as cache from './cache.js';

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';

// Mã WMO của Open-Meteo -> [mô tả, id icon OpenWeatherMap]
const WMO = {
  0: ['Trời quang', '01'], 1: ['Chủ yếu trong xanh', '02'], 2: ['Mây rải rác', '03'],
  3: ['Âm u', '04'], 45: ['Sương mù', '50'], 48: ['Sương mù đóng băng', '50'],
  51: ['Mưa phùn nhẹ', '09'], 53: ['Mưa phùn', '09'], 55: ['Mưa phùn dày', '09'],
  56: ['Mưa phùn đóng băng', '09'], 57: ['Mưa phùn đóng băng dày', '09'],
  61: ['Mưa nhỏ', '10'], 63: ['Mưa vừa', '10'], 65: ['Mưa to', '10'],
  66: ['Mưa đóng băng', '10'], 67: ['Mưa đóng băng dày', '10'],
  71: ['Tuyết nhỏ', '13'], 73: ['Tuyết vừa', '13'], 75: ['Tuyết dày', '13'], 77: ['Hạt tuyết', '13'],
  80: ['Mưa rào nhẹ', '09'], 81: ['Mưa rào', '09'], 82: ['Mưa rào dữ dội', '09'],
  85: ['Tuyết rào nhẹ', '13'], 86: ['Tuyết rào dày', '13'],
  95: ['Giông bão', '11'], 96: ['Giông kèm mưa đá', '11'], 99: ['Giông mưa đá dữ dội', '11'],
};

/** Mạng Pterodactyl đôi khi timeout: thử lại đúng một lần. */
async function request(url, options) {
  try {
    return await axios.get(url, options);
  } catch (error) {
    if (error?.code !== 'ECONNABORTED' && error?.code !== 'ETIMEDOUT' && error?.code !== 'ENETUNREACH') throw error;
    console.warn('[Weather] Thử lại request:', error?.message ?? error);
    return axios.get(url, { ...options, timeout: 15000 });
  }
}

export async function getWeather(city) {
  const name = String(city ?? '').trim();
  if (!name) throw new Error('Bạn chưa nhập tên thành phố.');
  return cache.wrap('weather', name.toLowerCase(), 10 * 60 * 1000, () => fetchWeather(name));
}

async function fetchWeather(name) {
  const { data: geo } = await request(GEO_URL, {
    params: { name, count: 1, language: 'vi', format: 'json' },
    timeout: 12000,
    family: 4,
  });
  const place = geo?.results?.[0];
  if (!place) throw new Error(`Không tìm thấy thành phố "${name}".`);

  const { data: weather } = await request(WEATHER_URL, {
    params: {
      latitude: place.latitude,
      longitude: place.longitude,
      current: [
        'temperature_2m', 'relative_humidity_2m', 'apparent_temperature',
        'weather_code', 'wind_speed_10m', 'is_day',
      ].join(','),
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      forecast_days: 3,
      timezone: 'auto',
    },
    timeout: 12000,
    family: 4,
  });

  const current = weather?.current ?? {};
  const [description, iconId] = WMO[current.weather_code] ?? ['Không rõ', '02'];
  const isDay = current.is_day !== 0;
  const daily = weather?.daily ?? {};

  return {
    city: place.name,
    country: place.country ?? place.country_code ?? '',
    temperature: current.temperature_2m,
    feelsLike: current.apparent_temperature,
    humidity: current.relative_humidity_2m,
    windSpeed: current.wind_speed_10m,
    description,
    iconUrl: `https://openweathermap.org/img/wn/${iconId}${isDay ? 'd' : 'n'}@2x.png`,
    observedAt: current.time,
    forecast: (daily.time ?? []).slice(0, 3).map((date, index) => ({
      date,
      max: daily.temperature_2m_max?.[index],
      min: daily.temperature_2m_min?.[index],
      rain: daily.precipitation_probability_max?.[index],
    })),
  };
}
