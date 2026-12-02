import { createController } from '@controllers/helpers/controller-factory';
import { requestReportVerification } from '@services/user-settings/report-verification';
import { z } from 'zod';

export const reportVerificationStatus = createController(z.object({}), async ({ user }) => ({
  data: await requestReportVerification({ userId: user.id, action: 'status' }),
}));

export const sendReportVerification = createController(z.object({}), async ({ user }) => ({
  data: await requestReportVerification({ userId: user.id, action: 'send' }),
}));

export const confirmReportVerification = createController(
  z.object({ body: z.object({ code: z.string().regex(/^[0-9]{8}$/) }).strict() }),
  async ({ user, body }) => ({
    data: await requestReportVerification({ userId: user.id, action: 'confirm', code: body.code }),
  }),
);
