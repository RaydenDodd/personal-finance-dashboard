import { API_HTTP, API_VER } from '@/api/api-base-url';
import { config } from '@/common/config';

// Keep frequently used institutions local, including when the external logo service is disabled.
const institutionLogos = new Map([
  ['capitalone.com', 'capitalone.com.png'],
  ['wellsfargo.com', 'wellsfargo.com.png'],
  ['usbank.com', 'usbank.com.ico'],
  ['vanguard.com', 'vanguard.com.ico'],
  ['robinhood.com', 'robinhood.com.png'],
  ['public.com', 'public.com.png'],
  ['m1.com', 'm1.com.png'],
  ['collinsaerospace.com', 'collinsaerospace.com.png'],
  ['investor.vanguard.com', 'vanguard.com.ico'],
]);

/**
 * Builds a logo.dev CDN URL for a brand domain. Shared by every feature that
 * renders brand logos (subscriptions, bank institutions, payees), so it lives
 * in a feature-neutral util rather than under any one of them.
 *
 * Returns null when no logo.dev token is configured: without a token logo.dev
 * responds 401, so skipping the request avoids rendering an <img> that 401s for
 * every visible logo.
 */
export function getServiceLogoUrl({ domain }: { domain: string }): string | null {
  const local = institutionLogos.get(domain.toLowerCase().replace(/^www[.]/, ''));
  if (local) return `/institution-logos/${local}`;
  const token = config.logoDevToken;
  if (!token) return null;
  return `https://img.logo.dev/${domain}?token=${token}&format=png&size=64`;
}

/** Uploaded logo image, served behind session auth – the browser sends the cookie with the <img> request. */
export function getLogoImageUrl({ id }: { id: string }): string {
  return `${API_HTTP}${API_VER}/logo-images/${id}`;
}
