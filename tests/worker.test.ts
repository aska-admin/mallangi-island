import { describe, expect, it } from 'vitest';
import worker from '../worker/src/index';

function createMockEnv() {
  const store = new Map<string, string>();
  return {
    ISLAND_SAVES: {
      async get(key: string) {
        return store.get(key) ?? null;
      },
      async put(key: string, value: string) {
        store.set(key, value);
      },
    },
    ALLOWED_ORIGINS: 'https://mallangi-island.mallangi-island.workers.dev,http://127.0.0.1:4173',
  };
}

describe('세이브 서버 Worker (P1-2: 200/404/409/413/429 · P1-A: CORS 화이트리스트)', () => {
  it('허용된 Origin(게임 주소·127.0.0.1:4173)만 CORS 허용 헤더를 반환하고 다른 Origin은 차단한다', async () => {
    const env = createMockEnv();
    const key = 'test-key-cors-check-00';

    // 1. 게임 배포 주소 OPTIONS -> 204 + Access-Control-Allow-Origin 일치
    const optProd = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'OPTIONS',
        headers: { Origin: 'https://mallangi-island.mallangi-island.workers.dev' },
      }),
      env
    );
    expect(optProd.status).toBe(204);
    expect(optProd.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://mallangi-island.mallangi-island.workers.dev'
    );
    expect(optProd.headers.get('Vary')).toBe('Origin');

    // 2. 개발 주소 http://127.0.0.1:4173 GET -> 허용 헤더 반환
    const getDev = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'GET',
        headers: { Origin: 'http://127.0.0.1:4173', 'X-Island-Key': key },
      }),
      env
    );
    expect(getDev.status).toBe(404);
    expect(getDev.headers.get('Access-Control-Allow-Origin')).toBe('http://127.0.0.1:4173');

    // 3. 허용되지 않은 Origin OPTIONS -> 403 + 허용 헤더 없음
    const optEvil = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' },
      }),
      env
    );
    expect(optEvil.status).toBe(403);
    expect(optEvil.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(optEvil.headers.get('Access-Control-Allow-Methods')).toBeNull();

    // 4. 허용되지 않은 Origin GET -> 허용 헤더 없음
    const getEvil = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'GET',
        headers: { Origin: 'https://evil.example', 'X-Island-Key': key },
      }),
      env
    );
    expect(getEvil.status).toBe(404);
    expect(getEvil.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('GET 404 → PUT 200 → GET 200 → PUT 409(If-Match 충돌) 흐름을 처리한다', async () => {
    const env = createMockEnv();
    const key = 'test-key-conflict-flow-01';

    // 1. 초기 GET -> 404
    const res404 = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'GET',
        headers: {
          Origin: 'https://mallangi-island.mallangi-island.workers.dev',
          'X-Island-Key': key,
        },
      }),
      env
    );
    expect(res404.status).toBe(404);
    expect(res404.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://mallangi-island.mallangi-island.workers.dev'
    );

    // 2. 첫 PUT -> 200 (rev: 1 -> 2)
    const put1 = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Island-Key': key,
          'If-Match': '0',
        },
        body: JSON.stringify({ rev: 1, player: { coins: 200 } }),
      }),
      env
    );
    expect(put1.status).toBe(200);
    const saved1 = (await put1.json()) as { rev: number; player: { coins: number } };
    expect(saved1.rev).toBe(2);

    // 3. GET -> 200
    const get200 = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'GET',
        headers: { 'X-Island-Key': key },
      }),
      env
    );
    expect(get200.status).toBe(200);
    const fetched = (await get200.json()) as { rev: number };
    expect(fetched.rev).toBe(2);

    // 4. 잘못된 If-Match로 PUT -> 409 충돌 + 서버 세이브 반환
    const put409 = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Island-Key': key,
          'If-Match': '1',
        },
        body: JSON.stringify({ rev: 2, player: { coins: 999 } }),
      }),
      env
    );
    expect(put409.status).toBe(409);
    const conflictBody = (await put409.json()) as { rev: number; player: { coins: number } };
    expect(conflictBody.rev).toBe(2);
    expect(conflictBody.player.coins).toBe(200);
  });

  it('64KB를 초과하는 세이브 PUT은 413으로 거절하고 잘못된 JSON은 400을 반환한다', async () => {
    const env = createMockEnv();
    const key = 'test-key-payload-limit-02';

    const hugeBody = JSON.stringify({ rev: 1, pad: 'x'.repeat(65 * 1024) });
    const res413 = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Island-Key': key,
        },
        body: hugeBody,
      }),
      env
    );
    expect(res413.status).toBe(413);

    const res400 = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Island-Key': key,
        },
        body: '{invalid-json',
      }),
      env
    );
    expect(res400.status).toBe(400);
  });

  it('같은 섬 열쇠로 분당 30회를 초과하면 31번째 요청을 429로 제한한다', async () => {
    const env = createMockEnv();
    const key = 'test-key-rate-limit-03';

    for (let i = 1; i <= 30; i++) {
      const r = await worker.fetch(
        new Request('https://save.example/save', {
          method: 'GET',
          headers: { 'X-Island-Key': key },
        }),
        env
      );
      expect(r.status).toBe(404);
    }

    const r31 = await worker.fetch(
      new Request('https://save.example/save', {
        method: 'GET',
        headers: { 'X-Island-Key': key },
      }),
      env
    );
    expect(r31.status).toBe(429);
  });
});
