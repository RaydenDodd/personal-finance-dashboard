<script setup lang="ts">
import { ACCOUNT_CATEGORIES_TRANSLATION_KEYS } from '@/common/const/account-categories-verbose';
import BrandLogo from '@/components/common/brand-logo.vue';
import CardArtwork from '@/components/common/card-artwork.vue';
import { toLogoDisplayProps, toLogoSelection } from '@/components/common/logo-selection';
import { cn } from '@/lib/utils';
import {
  getAccountTypeIcon,
  getAccountTypeSolidChipClass,
  getAccountTypeTintedChipClass,
} from '@/pages/accounts/account-type-presentation';
import { ACCOUNT_CATEGORIES, type EntityLogoFields } from '@bt/shared/types';
import { computed, inject, ref, useAttrs } from 'vue';

import { accountArtworkSettings, getCardArtwork, getDisplayAccountCategory, type LogoAccount } from './account-artwork';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  account: LogoAccount & EntityLogoFields;
  category?: ACCOUNT_CATEGORIES;
  solid?: boolean;
  /** One small mark over the transaction category, with no nested badge. */
  asBadge?: boolean;
}>();

const attrs = useAttrs();
const settings = inject(accountArtworkSettings, null);
const category = computed(() => props.category ?? getDisplayAccountCategory(props.account));
const selection = computed(() => {
  if (
    props.asBadge &&
    category.value !== ACCOUNT_CATEGORIES.investment &&
    category.value !== ACCOUNT_CATEGORIES.creditCard
  )
    return null;
  return toLogoSelection(props.account);
});
const chipIcon = computed(() => getAccountTypeIcon({ category: category.value }));
const solidClass = computed(() => getAccountTypeSolidChipClass({ category: category.value }));
const failedArt = ref<string>();
const artwork = computed(() => {
  if (category.value !== ACCOUNT_CATEGORIES.creditCard || (!props.asBadge && selection.value)) return undefined;
  const art = getCardArtwork(props.account, settings?.value);
  return art !== failedArt.value ? art : undefined;
});
</script>

<template>
  <div
    v-if="artwork || selection"
    :class="
      cn(
        'relative flex shrink-0 items-center rounded-lg',
        asBadge && (artwork ? 'w-4.5' : 'size-3.5'),
        attrs.class as string | undefined,
      )
    "
    :title="$t(ACCOUNT_CATEGORIES_TRANSLATION_KEYS[category])"
    :data-account-badge="category"
  >
    <span v-if="artwork" class="@container relative aspect-[1.586] w-full overflow-hidden rounded-[12%/19%] shadow-xs">
      <CardArtwork :art="artwork" @error="failedArt = artwork" />
    </span>
    <BrandLogo
      v-else
      v-bind="toLogoDisplayProps({ selection })"
      :name="account.name"
      class="size-full rounded-[inherit]"
    />
    <span
      v-if="!asBadge"
      :class="
        cn(
          'ring-background absolute -right-0.5 bottom-0 grid size-[44%] max-h-5 min-h-3 max-w-5 min-w-3 place-items-center rounded-full ring-1',
          !artwork && '-bottom-0.5',
          solidClass,
        )
      "
      role="img"
      :aria-label="$t(ACCOUNT_CATEGORIES_TRANSLATION_KEYS[category])"
    >
      <component :is="chipIcon" class="size-[72%]" :stroke-width="2.5" aria-hidden="true" />
    </span>
  </div>
  <div
    v-else
    :class="
      cn(
        'flex shrink-0 items-center justify-center rounded-lg',
        asBadge && 'size-3.5',
        solid ? solidClass : getAccountTypeTintedChipClass({ category }),
        attrs.class as string | undefined,
      )
    "
    aria-hidden="true"
  >
    <component :is="chipIcon" :class="asBadge ? 'size-[72%]' : 'size-1/2'" stroke-width="2" />
  </div>
</template>
