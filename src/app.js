import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';

const quoteBody = {
  type: 'object',
  required: ['text', 'author'],
  additionalProperties: false,
  properties: {
    text: { type: 'string', minLength: 1, maxLength: 500 },
    author: { type: 'string', minLength: 1, maxLength: 100 },
  },
};

const quoteParams = {
  type: 'object',
  properties: { id: { type: 'integer', minimum: 1 } },
};

/**
 * Build the server without starting it. Each call gets its own in-memory quotes and request counts.
 * `rateLimit` overrides the default limit. Everything else goes to Fastify.
 */
export function buildApp({ rateLimit: limit, ...options } = {}) {
  const app = Fastify(options);
  const quotes = [{ id: 1, text: 'Simplicity is prerequisite for reliability.', author: 'Edsger W. Dijkstra' }];

  app.register(helmet);
  app.register(rateLimit, { max: 100, timeWindow: 60_000, ...limit });

  // The limiter only covers routes added after it has loaded, so they wait in their own plugin.
  app.register(async (app) => {
    // A health check that gets a 429 would make a healthy server look broken.
    app.get('/health', { config: { rateLimit: false } }, () => ({ status: 'ok' }));

    app.get('/quotes', () => quotes);

    app.get('/quotes/:id', { schema: { params: quoteParams } }, (request, reply) => {
      const quote = quotes.find(({ id }) => id === request.params.id);
      return quote ?? reply.code(404).send({ error: 'Quote not found' });
    });

    app.post('/quotes', { schema: { body: quoteBody } }, (request, reply) => {
      const quote = { id: quotes.length + 1, ...request.body };
      quotes.push(quote);
      return reply.code(201).send(quote);
    });

    // Unknown URLs aren't routes, so the limiter skips them unless asked.
    app.setNotFoundHandler({ preHandler: app.rateLimit() }, (request, reply) =>
      reply.code(404).send({ error: 'Route not found' }),
    );
  });

  return app;
}
