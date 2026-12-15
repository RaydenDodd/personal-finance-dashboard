import { getCardArtwork, getDisplayAccountCategory } from '@/components/common/account-artwork';
import AccountLogo from '@/components/common/account-logo.vue';
import BrandLogo from '@/components/common/brand-logo.vue';
import { ACCOUNT_CATEGORIES, ACCOUNT_TYPES, type AccountModel, type RecordId } from '@bt/shared/types';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

type LogoAccount = Pick<
  AccountModel,
  'name' | 'logoDomain' | 'logoInitials' | 'logoColor' | 'logoIcon' | 'logoImageId' | 'accountCategory'
>;

const buildAccount = (overrides: Partial<LogoAccount> = {}): LogoAccount => ({
  name: 'Everyday',
  logoDomain: null,
  logoInitials: null,
  logoColor: null,
  logoIcon: null,
  logoImageId: null,
  accountCategory: ACCOUNT_CATEGORIES.general,
  ...overrides,
});

const mountLogo = ({
  account,
  category,
  solid,
  attrs,
}: {
  account: LogoAccount;
  category?: ACCOUNT_CATEGORIES;
  solid?: boolean;
  attrs?: Record<string, unknown>;
}) =>
  mount(AccountLogo, { props: { account, category, solid }, attrs, global: { mocks: { $t: (key: string) => key } } });

describe('AccountLogo', () => {
  describe('1. Brand branch', () => {
    it('renders the brand logo when the account has a custom domain', () => {
      const wrapper = mountLogo({ account: buildAccount({ logoDomain: 'monobank.ua' }) });

      const brandLogo = wrapper.findComponent(BrandLogo);
      expect(brandLogo.exists()).toBe(true);
      expect(brandLogo.props('domain')).toBe('monobank.ua');
      expect(brandLogo.props('name')).toBe('Everyday');
      expect(wrapper.get('[role="img"]').classes()).toContain('bg-account-checking');
      expect(wrapper.get('svg').classes()).toContain('lucide-wallet');
    });

    it('renders the brand logo when the account has custom initials', () => {
      const wrapper = mountLogo({ account: buildAccount({ logoInitials: 'EV', logoColor: '#7355be' }) });

      const brandLogo = wrapper.findComponent(BrandLogo);
      expect(brandLogo.exists()).toBe(true);
      expect(brandLogo.props('initials')).toBe('EV');
      expect(brandLogo.props('color')).toBe('#7355be');
    });

    it('sizes the branded account and badge together', () => {
      const wrapper = mountLogo({
        account: buildAccount({ logoDomain: 'monobank.ua' }),
        attrs: { class: 'size-12' },
      });

      expect(wrapper.classes()).toContain('size-12');
      expect(wrapper.findComponent(BrandLogo).classes()).toContain('size-full');
    });
  });

  describe('2. Account-type chip fallback', () => {
    it('renders the category chip when the account has no custom logo', () => {
      const wrapper = mountLogo({ account: buildAccount({ accountCategory: ACCOUNT_CATEGORIES.saving }) });

      expect(wrapper.findComponent(BrandLogo).exists()).toBe(false);
      expect(wrapper.classes()).toContain('bg-account-saving/15');
      expect(wrapper.find('svg').classes()).toContain('lucide-piggy-bank');
    });

    it('renders the credit-card chip for a credit card account', () => {
      const wrapper = mountLogo({ account: buildAccount({ accountCategory: ACCOUNT_CATEGORIES.creditCard }) });

      expect(wrapper.classes()).toContain('bg-account-credit/15');
      expect(wrapper.find('svg').classes()).toContain('lucide-credit-card');
    });

    it('renders an opaque chip when solid', () => {
      const wrapper = mountLogo({ account: buildAccount({ accountCategory: ACCOUNT_CATEGORIES.saving }), solid: true });

      expect(wrapper.classes()).toEqual(expect.arrayContaining(['bg-account-saving', 'text-background']));
      expect(wrapper.classes()).not.toContain('bg-account-saving/15');
    });

    it('passes the consumer class through to the chip', () => {
      const wrapper = mountLogo({ account: buildAccount(), attrs: { class: 'size-12' } });

      expect(wrapper.classes()).toEqual(expect.arrayContaining(['size-12', 'rounded-lg']));
    });
  });

  it('renders the wallet artwork and falls back to the category icon on image errors', async () => {
    const account = buildAccount({ name: 'AAA Travel Advantage Visa', accountCategory: ACCOUNT_CATEGORIES.creditCard });
    const wrapper = mountLogo({ account });
    expect(wrapper.get('img').attributes('src')).toBe('/card-art/aaa-travel.webp');
    expect(wrapper.get('img').classes()).toContain('-rotate-90');
    expect(wrapper.get('[role="img"]').classes()).toContain('bg-account-credit');
    await wrapper.get('img').trigger('error');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.get('svg').classes()).toContain('lucide-credit-card');
  });

  describe('transaction corner marks', () => {
    const mark = (account: LogoAccount) =>
      mount(AccountLogo, {
        props: { account, asBadge: true, solid: true },
        global: { mocks: { $t: (key: string) => key } },
      });

    it.each([
      [ACCOUNT_CATEGORIES.currentAccount, 'lucide-landmark'],
      [ACCOUNT_CATEGORIES.saving, 'lucide-piggy-bank'],
    ] as const)('uses a single symbol for %s even with a bank logo', (accountCategory, icon) => {
      const wrapper = mark(buildAccount({ accountCategory, logoDomain: 'example.com' }));
      expect(wrapper.findComponent(BrandLogo).exists()).toBe(false);
      expect(wrapper.get('svg').classes()).toContain(icon);
    });

    it('shows the uncropped card without another badge and falls back to its symbol on error', async () => {
      const wrapper = mark(
        buildAccount({ name: 'AAA Travel Advantage Visa', accountCategory: ACCOUNT_CATEGORIES.creditCard }),
      );
      expect(wrapper.get('img').attributes('src')).toBe('/card-art/aaa-travel.webp');
      expect(wrapper.find('svg').exists()).toBe(false);
      expect(wrapper.classes()).toContain('w-4.5');
      await wrapper.get('img').trigger('error');
      expect(wrapper.get('svg').classes()).toContain('lucide-credit-card');
    });

    it('keeps the brokerage logo without an overlay', () => {
      const wrapper = mark(buildAccount({ accountCategory: ACCOUNT_CATEGORIES.investment, logoDomain: 'public.com' }));
      expect(wrapper.getComponent(BrandLogo).props('domain')).toBe('public.com');
      expect(wrapper.find('[role="img"]').exists()).toBe(false);
      expect(wrapper.classes()).not.toContain('rounded-full');
    });
  });

  it('uses the assigned product for generic cards and preserves custom logos', () => {
    const account = {
      ...buildAccount({ name: 'Credit Card', accountCategory: ACCOUNT_CATEGORIES.creditCard }),
      id: 'sample' as RecordId,
    };
    expect(getCardArtwork(account, { creditCardPreferences: { sample: { product: 'altitudeGo' } } })).toBe(
      'altitude-go.png',
    );
    const wrapper = mountLogo({ account: { ...account, name: 'Attune', logoInitials: 'A' } });
    expect(wrapper.findComponent(BrandLogo).props('initials')).toBe('A');
    expect(wrapper.get('[role="img"]').classes()).toContain('bg-account-credit');
  });

  it('identifies checking, savings and brokerage products without recategorizing cash', () => {
    const cash = { ...buildAccount({ accountCategory: ACCOUNT_CATEGORIES.cash }), type: ACCOUNT_TYPES.simplefin };
    expect(getDisplayAccountCategory({ ...cash, name: 'Everyday Checking' })).toBe(ACCOUNT_CATEGORIES.currentAccount);
    expect(getDisplayAccountCategory({ ...cash, name: 'Performance Savings' })).toBe(ACCOUNT_CATEGORIES.saving);
    expect(getDisplayAccountCategory({ ...cash, name: 'Checking', type: ACCOUNT_TYPES.system })).toBe(
      ACCOUNT_CATEGORIES.cash,
    );
    expect(
      getDisplayAccountCategory({ ...cash, accountCategory: ACCOUNT_CATEGORIES.general, logoDomain: 'public.com' }),
    ).toBe(ACCOUNT_CATEGORIES.investment);
  });

  describe('3. Category prop', () => {
    it('overrides account.accountCategory for the chip', () => {
      const wrapper = mountLogo({
        account: buildAccount({ accountCategory: ACCOUNT_CATEGORIES.general }),
        category: ACCOUNT_CATEGORIES.saving,
      });

      expect(wrapper.classes()).toContain('bg-account-saving/15');
      expect(wrapper.classes()).not.toContain('bg-account-checking/15');
      expect(wrapper.find('svg').classes()).toContain('lucide-piggy-bank');
    });

    it('falls back to account.accountCategory when omitted', () => {
      const wrapper = mountLogo({ account: buildAccount({ accountCategory: ACCOUNT_CATEGORIES.cash }) });

      expect(wrapper.classes()).toContain('bg-account-cash/15');
      expect(wrapper.find('svg').classes()).toContain('lucide-banknote');
    });

    it('overrides the badge without replacing the brand', () => {
      const wrapper = mountLogo({
        account: buildAccount({ logoDomain: 'monobank.ua' }),
        category: ACCOUNT_CATEGORIES.saving,
      });

      expect(wrapper.findComponent(BrandLogo).exists()).toBe(true);
      expect(wrapper.get('[role="img"]').classes()).toContain('bg-account-saving');
      expect(wrapper.get('svg').classes()).toContain('lucide-piggy-bank');
    });
  });
});
