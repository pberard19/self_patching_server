import { buildApp } from './app.js';

const app = buildApp({ logger: true });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => app.close());
}

// Local only by design: 127.0.0.1 is not reachable from other machines.
await app.listen({ host: '127.0.0.1', port: Number(process.env.PORT ?? 3000) });
