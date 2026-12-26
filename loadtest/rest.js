import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = (__ENV.BASE_URL || '').replace(/\/$/, '');
const TOKEN = __ENV.ACCESS_TOKEN || '';
const ROOM_ID = __ENV.ROOM_ID || '';

export const options = {
  scenarios: { room_list: { executor: 'constant-vus', vus: Number(__ENV.VUS || 5), duration: __ENV.DURATION || '1m' } },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<1000'] }
};

export default function () {
  if (!BASE) throw new Error('BASE_URL is required');
  if (!TOKEN) throw new Error('ACCESS_TOKEN is required (GET /api/rooms is authenticated)');
  const headers = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {};
  const r = http.get(`${BASE}/api/rooms`, { headers, tags: { route: 'room-list' } });
  check(r, { 'room list status is 200': (x) => x.status === 200 });
  if (ROOM_ID && TOKEN) {
    const voice = http.post(`${BASE}/api/rooms/${encodeURIComponent(ROOM_ID)}/voice`, '{}', {
      headers: { ...headers, 'Content-Type': 'application/json' }, tags: { route: 'voice-token' }
    });
    check(voice, { 'voice token request is not server error': (x) => x.status < 500 });
  }
  sleep(1);
}
