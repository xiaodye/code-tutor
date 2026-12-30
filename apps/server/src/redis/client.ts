import { Redis } from 'ioredis';

export interface RedisClient {
  client: Redis;
  ping: () => Promise<number>;
  close: () => Promise<void>;
}

export function createRedisClient(redisUrl: string): RedisClient {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 3000,
    lazyConnect: true,
  });

  return {
    client,
    async ping() {
      const start = performance.now();
      if (client.status === 'wait') {
        await client.connect();
      }
      const reply = await client.ping();
      if (reply !== 'PONG') {
        throw new Error(`Unexpected Redis ping reply: ${reply}`);
      }
      return Math.round(performance.now() - start);
    },
    async close() {
      await client.quit().catch(() => {
        client.disconnect();
      });
    },
  };
}
