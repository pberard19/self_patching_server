import helmet from '@fastify/helmet';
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

/** Build the server without starting it. Each call gets its own in-memory quotes. */
export function buildApp(options = {}) {
  const app = Fastify(options);
  const quotes = [{ id: 1, text: 'Simplicity is prerequisite for reliability.', author: 'Edsger W. Dijkstra' }];

  app.register(helmet);

  app.get('/health', () => ({ status: 'ok' }));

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

  return app;
}
