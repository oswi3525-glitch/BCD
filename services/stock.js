// services/stock.js - Chứng khoán VN qua vnstock-js, quốc tế qua Alpha/Sina + biểu đồ QuickChart
import axios from 'axios';
import QuickChart from 'quickchart-js';
import { config } from '../utils/config.js';
import * as cache from './cache.js';

const VN_SYMBOL = /^[A-Z]{3}$/;

function isVietnamSymbol(symbol) {
  return VN_SYMBOL.test(symbol) && !['USD', 'VND', 'BTC', 'ETH'].includes(symbol);
}

export async function getStock(rawSymbol) {
  const symbol = String(rawSymbol ?? '').trim().toUpperCase().replace(/^\./, '');
  if (!symbol) throw new Error('Bạn chưa nhập mã chứng khoán.');
  return cache.wrap('stock', symbol, 60 * 1000, () => fetchStock(symbol));
}

async function fetchStock(symbol) {
  if (isVietnamSymbol(symbol)) {
    try {
      return await getVietnamStock(symbol);
    } catch (error) {
      // vnstock-js đôi khi không lấy được danh sách mã: thử lại một lần
      console.warn(`[Stock] ${symbol} thất bại, thử lại:`, error?.message ?? error);
      return getVietnamStock(symbol);
    }
  }
  if (config.alphaKey) {
    try {
      return await getAlphaVantage(symbol);
    } catch (error) {
      console.warn('[Stock] Alpha Vantage lỗi, thử Sina:', error?.message ?? error);
    }
  }
  return getSinaStock(symbol);
}

/** Mã VN: dùng trực tiếp thư viện vnstock-js (không spawn tiến trình MCP/Python). */
async function getVietnamStock(symbol) {
  const { vn } = await import('vnstock-js');
  const stock = vn.stock(symbol);
  const [quote, history] = await Promise.all([
    stock.price(),
    stock.history('1mo').catch(() => []),
  ]);

  return {
    symbol: quote.symbol ?? symbol,
    name: quote.name ?? symbol,
    exchange: quote.exchange ?? '',
    price: quote.price,
    change: quote.change ?? 0,
    changePercent: quote.changePct ?? 0,
    open: quote.open || null,
    high: quote.high || null,
    low: quote.low || null,
    volume: quote.volume || quote.matchVolume || null,
    currency: 'VND',
    source: 'vnstock-js (HOSE/HNX/UPCOM)',
    history: (history ?? [])
      .slice(-30)
      .map((item) => ({ label: String(item.time ?? '').slice(5, 10), close: Number(item.close) }))
      .filter((item) => Number.isFinite(item.close)),
  };
}

async function getAlphaVantage(symbol) {
  const base = 'https://www.alphavantage.co/query';
  const [quoteRes, seriesRes] = await Promise.all([
    axios.get(base, { params: { function: 'GLOBAL_QUOTE', symbol, apikey: config.alphaKey }, timeout: 10000 }),
    axios.get(base, {
      params: { function: 'TIME_SERIES_DAILY', outputsize: 'compact', symbol, apikey: config.alphaKey },
      timeout: 10000,
    }).catch(() => null),
  ]);

  const q = quoteRes.data?.['Global Quote'];
  if (!q?.['05. price']) throw new Error(`Không lấy được giá ${symbol} từ Alpha Vantage.`);

  const series = seriesRes?.data?.['Time Series (Daily)'] ?? {};
  const history = Object.entries(series)
    .slice(0, 30)
    .reverse()
    .map(([date, values]) => ({ label: date.slice(5), close: Number(values['4. close']) }));

  return {
    symbol,
    name: symbol,
    price: Number(q['05. price']),
    change: Number(q['09. change'] ?? 0),
    changePercent: Number(String(q['10. change percent'] ?? '0').replace('%', '')),
    open: Number(q['02. open']) || null,
    high: Number(q['03. high']) || null,
    low: Number(q['04. low']) || null,
    volume: Number(q['06. volume']) || null,
    currency: 'USD',
    source: 'Alpha Vantage',
    history,
  };
}

/** Sina Finance: không cần key, hỗ trợ gb_AAPL / sh600000 / sz000001. */
async function getSinaStock(symbol) {
  const sinaSymbol = /^(sh|sz)\d{6}$/i.test(symbol)
    ? symbol.toLowerCase()
    : `gb_${symbol.toLowerCase()}`;

  const response = await axios.get(`https://hq.sinajs.cn/list=${sinaSymbol}`, {
    headers: { Referer: 'https://finance.sina.com.cn', 'User-Agent': 'Mozilla/5.0' },
    responseType: 'arraybuffer',
    timeout: 10000,
  });

  const text = new TextDecoder('gb18030').decode(response.data);
  const match = text.match(/="([^"]*)"/);
  if (!match?.[1]) throw new Error(`Không tìm thấy dữ liệu cho "${symbol}". Thử AAPL hoặc mã VN 3 chữ cái.`);

  const fields = match[1].split(',').map((value) => value.trim());
  const isUS = sinaSymbol.startsWith('gb_');
  const price = Number(isUS ? fields[1] : fields[3]);
  if (!Number.isFinite(price) || price <= 0) throw new Error(`Dữ liệu giá ${symbol} không hợp lệ.`);

  return {
    symbol,
    name: symbol,
    price,
    change: Number(isUS ? fields[4] : Number(fields[3]) - Number(fields[2])) || 0,
    changePercent: Number(isUS ? fields[2] : ((Number(fields[3]) - Number(fields[2])) / Number(fields[2] || 1)) * 100) || 0,
    open: Number(isUS ? fields[5] : fields[1]) || null,
    high: Number(isUS ? fields[6] : fields[4]) || null,
    low: Number(isUS ? fields[7] : fields[5]) || null,
    volume: Number(fields[isUS ? 11 : 8]) || null,
    currency: isUS ? 'USD' : 'CNY',
    source: 'Sina Finance',
    history: [],
  };
}

/** Tạo URL QuickChart từ lịch sử giá; nếu không có lịch sử thì vẽ OHLC. */
export function buildChartUrl(stock) {
  try {
    const chart = new QuickChart();
    const history = stock.history ?? [];

    if (history.length >= 2) {
      chart.setConfig({
        type: 'line',
        data: {
          labels: history.map((item) => item.label),
          datasets: [{
            label: `${stock.symbol} (${stock.currency})`,
            data: history.map((item) => item.close),
            borderColor: '#5865f2',
            backgroundColor: 'rgba(88,101,242,0.15)',
            fill: true,
            pointRadius: 0,
            tension: 0.25,
          }],
        },
        options: { plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 8 } } } },
      });
    } else {
      const values = [stock.open, stock.low, stock.high, stock.price].map((value) => Number(value) || 0);
      chart.setConfig({
        type: 'bar',
        data: {
          labels: ['Mở', 'Thấp', 'Cao', 'Hiện tại'],
          datasets: [{ data: values, backgroundColor: ['#5865f2', '#ed4245', '#57f287', '#faa61a'] }],
        },
        options: { plugins: { legend: { display: false } } },
      });
    }

    chart.setWidth(700).setHeight(320).setBackgroundColor('#ffffff');
    return chart.getUrl();
  } catch (error) {
    console.error('[Stock] Tạo biểu đồ thất bại:', error?.message ?? error);
    return null;
  }
}
