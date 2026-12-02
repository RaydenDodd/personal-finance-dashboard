import { ServiceUnavailableError } from '@js/errors';
import { createConnection } from 'node:net';
import { z } from 'zod';

const responseSchema = z.object({
  verified: z.boolean(),
  pending: z.boolean(),
  recipient: z.string().nullable(),
  retryAfter: z.number().int().nonnegative(),
  error: z.enum(['notEnabled', 'rateLimited', 'invalidCode', 'expired', 'sendFailed', 'unavailable']).optional(),
});

export type ReportVerificationStatus = z.infer<typeof responseSchema>;
export type ReportVerificationAction = 'status' | 'send' | 'confirm';

export const parseReportVerificationResponse = (value: string): ReportVerificationStatus =>
  responseSchema.parse(JSON.parse(value));

/** Only an authenticated controller supplies userId. SMTP credentials remain on the Pi. */
export async function requestReportVerification({
  userId,
  action,
  code,
}: {
  userId: number;
  action: ReportVerificationAction;
  code?: string;
}): Promise<ReportVerificationStatus> {
  const socketPath = process.env.FINANCE_REPORT_SOCKET;
  const unavailable = () => new ServiceUnavailableError({ message: 'Report verification service is unavailable.' });
  if (!socketPath) throw unavailable();
  try {
    return await new Promise<ReportVerificationStatus>((resolve, reject) => {
      const socket = createConnection({ path: socketPath });
      let received = '';
      const fail = () => {
        clearTimeout(deadline);
        socket.destroy();
        reject(unavailable());
      };
      const deadline = setTimeout(fail, 65000);
      socket.setEncoding('utf8');
      socket.once('error', fail);
      socket.once('end', fail);
      socket.once('connect', () => {
        socket.write(JSON.stringify({ userId, action, code }) + '\n');
      });
      socket.on('data', (chunk: string) => {
        received += chunk;
        if (received.length > 4096) return fail();
        const newline = received.indexOf('\n');
        if (newline < 0) return;
        try {
          const result = parseReportVerificationResponse(received.slice(0, newline));
          clearTimeout(deadline);
          socket.destroy();
          resolve(result);
        } catch {
          fail();
        }
      });
    });
  } catch {
    throw unavailable();
  }
}
