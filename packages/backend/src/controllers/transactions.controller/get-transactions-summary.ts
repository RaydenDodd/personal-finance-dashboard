import { createController } from '@controllers/helpers/controller-factory';
import { getTransactionsSummary } from '@services/transactions/matching-transactions';
import { z } from 'zod';

import { toServiceFilters, transactionFiltersSchema } from './transaction-filters';

export default createController(z.object({ query: transactionFiltersSchema }), async ({ user, query }) => {
  return { data: await getTransactionsSummary({ ...toServiceFilters(query), userId: user.id }) };
});

export const searchTransactionsSummary = createController(
  z.object({ body: transactionFiltersSchema }),
  async ({ user, body }) => {
    return { data: await getTransactionsSummary({ ...toServiceFilters(body), userId: user.id }) };
  },
);
