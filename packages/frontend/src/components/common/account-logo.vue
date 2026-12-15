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
  /** Tuck the badge into the reserved gutter in dense transaction lists. */
  inlineBadge?: boolean;
}>();

const attrs = useAttrs();
const settings = inject(accountArtworkSettings, null);
const selection = computed(() => toLogoSelection(props.account));
const category = computed(() => props.category ?? getDisplayAccountCategory(props.account));
const chipIcon = computed(() => getAccountTypeIcon({ category: category.value }));
const solidClass = computed(() => getAccountTypeSolidChipClass({ category: category.value }));
const failedArt = ref<string>();
const artwork = computed(() => {
  if (category.value !== ACCOUNT_CATEGORIES.creditCard || selection.value) return undefined;
  const art = getCardArtwork(props.account, settings?.value);
  return art !== failedArt.value ? art : undefined;
});
</script>

<template>
  <div
    v-if="artwork || selection"
    :class="cn('relative flex shrink-0 items-center rounded-lg', attrs.class as string | undefined)"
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
      :class="
        cn(
          'ring-background absolute -right-0.5 bottom-0 grid size-[44%] max-h-5 min-h-3 max-w-5 min-w-3 place-items-center rounded-full ring-1',
          !artwork && '-bottom-0.5',
          inlineBadge && '-right-1 -bottom-0.5 min-h-2.5 min-w-2.5',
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
        solid ? solidClass : getAccountTypeTintedChipClass({ category }),
        attrs.class as string | undefined,
      )
    "
    aria-hidden="true"
  >
    <component :is="chipIcon" class="size-1/2" stroke-width="2" />
  </div>
</template>
