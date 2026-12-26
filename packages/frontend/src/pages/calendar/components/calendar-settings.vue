<script setup lang="ts">
import { isFundingAccount } from '@bt/shared/credit-cards/payment-schedule';
import ResponsivePopover from '@/components/common/responsive-popover.vue';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { Switch } from '@/components/lib/ui/switch';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { cn } from '@/lib/utils';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useAccountsStore } from '@/stores';
import { computed } from 'vue';
import { CALENDAR_EVENT_KINDS, type CalendarLayer } from '@bt/shared/types';
import {
  CalendarClockIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDollarSignIcon,
  RepeatIcon,
  SettingsIcon,
  TrendingUpIcon,
} from '@lucide/vue';
import type { Component } from 'vue';

import { EVENT_KIND_STYLE } from '../calendar-events';
import { useCalendarLayers } from '../use-calendar-layers';

interface LayerRow {
  layer: CalendarLayer;
  icon: Component;
  tint: string;
  iconClass: string;
  hasHint?: boolean;
}

const NEUTRAL = { tint: 'bg-muted', iconClass: 'text-muted-foreground' };
const eventRow = ({ layer, kind }: { layer: CalendarLayer; kind: keyof typeof EVENT_KIND_STYLE }): LayerRow => ({
  layer,
  icon: EVENT_KIND_STYLE[kind].glyph,
  tint: EVENT_KIND_STYLE[kind].tint,
  iconClass: EVENT_KIND_STYLE[kind].icon,
});

const SECTIONS: { titleKey: string; rows: LayerRow[] }[] = [
  {
    titleKey: 'calendar.settings.money',
    rows: [
      { layer: 'dividendIncome', icon: CircleDollarSignIcon, ...NEUTRAL },
      { layer: 'cardPayments', icon: CalendarClockIcon, ...NEUTRAL },
      { layer: 'pastTransactions', icon: CircleCheckIcon, ...NEUTRAL },
      { layer: 'recurringPayments', icon: RepeatIcon, ...NEUTRAL },
      { layer: 'plannedPayments', icon: CalendarClockIcon, ...NEUTRAL },
      { layer: 'expectedBalance', icon: TrendingUpIcon, ...NEUTRAL, hasHint: true },
      {
        layer: 'lowBalanceWarnings',
        icon: CircleAlertIcon,
        tint: 'bg-destructive/10',
        iconClass: 'text-destructive-text',
      },
    ],
  },
  {
    titleKey: 'calendar.settings.events',
    rows: [
      eventRow({ layer: 'goalDeadlines', kind: CALENDAR_EVENT_KINDS.goalDeadline }),
      { ...eventRow({ layer: 'trackers', kind: CALENDAR_EVENT_KINDS.tracker }), hasHint: true },
      { ...eventRow({ layer: 'reminders', kind: CALENDAR_EVENT_KINDS.reminder }), hasHint: true },
    ],
  },
];

defineProps<{ compact?: boolean }>();

const accounts = useAccountsStore();
const { data, patch, isPatching } = useUserSettings();
const choices = computed(() =>
  accounts.activeAccounts.filter((a) => (!a.share || a.share.isOwner) && isFundingAccount(a)),
);
const selected = computed(() => data.value?.calendarBalanceAccountIds ?? []);
const toggle = (id: import('@bt/shared/types').RecordId) =>
  patch({
    calendarBalanceAccountIds: selected.value.includes(id)
      ? selected.value.filter((value) => value !== id)
      : [...selected.value, id],
  });
const { layers, setLayer } = useCalendarLayers();
</script>

<template>
  <DesktopOnlyTooltip :content="$t('calendar.settings.title')">
    <span class="inline-flex shrink-0">
      <ResponsivePopover :title="$t('calendar.settings.title')" align="end" content-class="w-80 p-2">
        <template #trigger>
          <Button variant="outline" :size="compact ? 'icon-sm' : 'icon'" :aria-label="$t('calendar.settings.title')">
            <SettingsIcon class="size-4" />
          </Button>
        </template>

        <ScrollArea class="max-h-[70dvh]" viewport-class="max-h-[70dvh]">
          <div class="flex flex-col">
            <section v-for="section in SECTIONS" :key="section.titleKey" class="flex flex-col">
              <h3 class="text-muted-foreground px-2 pt-2 pb-1 text-xs font-semibold tracking-wide uppercase">
                {{ $t(section.titleKey) }}
              </h3>
              <label
                v-for="row in section.rows"
                :key="row.layer"
                class="hover:bg-hover flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5"
              >
                <span :class="cn('flex size-7 shrink-0 items-center justify-center rounded-md', row.tint)">
                  <component :is="row.icon" :class="cn('size-4', row.iconClass)" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm font-medium">{{ $t(`calendar.settings.layers.${row.layer}.label`) }}</span>
                  <span v-if="row.hasHint" class="text-muted-foreground text-xs">
                    {{ $t(`calendar.settings.layers.${row.layer}.hint`) }}
                  </span>
                </span>
                <Switch
                  :model-value="layers[row.layer]"
                  @update:model-value="(isShown) => setLayer({ layer: row.layer, isShown: !!isShown })"
                />
              </label>
            </section>
            <fieldset class="border-border mx-2 mt-2 border-t pt-2" :disabled="isPatching || !data">
              <legend class="text-sm font-medium">Balance accounts</legend>
              <p class="text-muted-foreground mb-1 text-xs">
                Pick which balances to project. Purchases and dividends stay visible. Leave empty to follow the calendar
                filter.
              </p>
              <label v-for="a in choices" :key="a.id" class="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" :checked="selected.includes(a.id)" @change="toggle(a.id)" />{{ a.name }}
              </label>
              <button
                v-if="selected.length"
                type="button"
                class="text-primary text-xs underline"
                @click="patch({ calendarBalanceAccountIds: [] })"
              >
                Use calendar filter
              </button>
            </fieldset>
            <p class="text-muted-foreground border-border mx-2 mt-2 border-t pt-2 text-xs">
              {{ $t('calendar.settings.savedNote') }}
            </p>
          </div>
        </ScrollArea>
      </ResponsivePopover>
    </span>
  </DesktopOnlyTooltip>
</template>
