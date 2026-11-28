import { randomUUID } from 'node:crypto';

export const name = 'fixture-kv';
export const inject = ['storage'];

export function apply(ctx) {
  const router = ctx.router();
  router.put('/record', async (req, res, next) => {
    try {
      if (typeof req.body?.value !== 'string') return res.sendStatus(400);
      const record = { id: randomUUID(), value: req.body.value };
      await ctx.storage.kv.set(`record:${record.id}`, record);
      res.json(record);
    } catch (error) { next(error); }
  });
  router.get('/record/:id', async (req, res, next) => {
    try {
      const record = await ctx.storage.kv.get(`record:${req.params.id}`);
      if (!record) return res.sendStatus(404);
      res.json(record);
    } catch (error) { next(error); }
  });
}
