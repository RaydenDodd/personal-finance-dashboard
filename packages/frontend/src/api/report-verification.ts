import { api } from '@/api/_api';

export interface ReportVerificationStatus {
  verified: boolean;
  pending: boolean;
  recipient: string | null;
  retryAfter: number;
  error?: 'notEnabled' | 'rateLimited' | 'invalidCode' | 'expired' | 'sendFailed' | 'unavailable';
}

const endpoint = '/user/settings/report-verification';

export const getReportVerification = (): Promise<ReportVerificationStatus> => api.get(endpoint, {}, { silent: true });
export const sendReportVerification = (): Promise<ReportVerificationStatus> =>
  api.post(`${endpoint}/send`, {}, { silent: true });
export const confirmReportVerification = (code: string): Promise<ReportVerificationStatus> =>
  api.post(`${endpoint}/confirm`, { code }, { silent: true });
