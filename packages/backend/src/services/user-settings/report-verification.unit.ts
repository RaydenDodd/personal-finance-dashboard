import { parseReportVerificationResponse } from './report-verification';

describe('report verification bridge response', () => {
  it('preserves verified destination and status', () => {
    const response = { verified: true, pending: false, recipient: 'person@example.test', retryAfter: 0 };
    expect(parseReportVerificationResponse(JSON.stringify(response))).toEqual(response);
  });

  it('rejects malformed or unrecognized bridge responses', () => {
    expect(() => parseReportVerificationResponse('{"verified":"true"}')).toThrow();
    expect(() => parseReportVerificationResponse('{')).toThrow();
    expect(() =>
      parseReportVerificationResponse(
        JSON.stringify({ verified: false, pending: false, recipient: null, retryAfter: -1 }),
      ),
    ).toThrow();
  });
});
