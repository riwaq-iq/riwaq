import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const failures = new Rate('riwaq_request_failures');
const pageDuration = new Trend('riwaq_home_duration', true);
const base = (__ENV.RIWAQ_BASE_URL || '').replace(/\/$/, '');
if (!base) throw new Error('Set RIWAQ_BASE_URL to the staging site URL.');

export const options = {
  stages: [
    { duration: '2m', target: 100 },
    { duration: '3m', target: 300 },
    { duration: '3m', target: 600 },
    { duration: '3m', target: 600 },
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<2500'],
    riwaq_request_failures: ['rate<0.01'],
    riwaq_home_duration: ['p(95)<2500'],
  },
};

export default function () {
  const home = http.get(`${base}/`, { tags: { name: 'home' } });
  pageDuration.add(home.timings.duration);
  const ok = check(home, { 'home returns 200': (r) => r.status === 200 });
  failures.add(!ok);
  const config = http.get(`${base}/config.js`, { tags: { name: 'public_config' } });
  failures.add(!check(config, { 'config returns 200': (r) => r.status === 200 }));
  const css = http.get(`${base}/assets/css/site-footer.css?v=98`, { tags: { name: 'footer_css' } });
  failures.add(!check(css, { 'footer stylesheet returns 200': (r) => r.status === 200 }));
  sleep(Math.random() * 3 + 1);
}
