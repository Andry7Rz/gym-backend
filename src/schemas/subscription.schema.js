const { z } = require('zod');

const dateString = (label) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} inválida (usa formato YYYY-MM-DD)`)
    .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00.000Z`).getTime()), `${label} inválida`);

// POST /api/subscriptions
const createSubscriptionSchema = z
  .object({
    client_id: z.coerce.number().int().positive('client_id es requerido'),
    start_date: dateString('start_date'),
    end_date: dateString('end_date'),
    amount: z.coerce.number().nonnegative('amount debe ser >= 0').max(999999.99),
    payment_notes: z.string().max(1000).optional(),
  })
  .refine((d) => new Date(d.end_date) > new Date(d.start_date), {
    message: 'end_date debe ser posterior a start_date',
    path: ['end_date'],
  });

module.exports = { createSubscriptionSchema };
