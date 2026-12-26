<script setup lang="ts">
import ResizeHandle from '@/components/common/resize-handle.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useResizableWidth } from '@/composable/use-resizable-width';
import { useSupportButton } from '@/composable/use-support-button';
import { HeartIcon, PanelLeftIcon } from '@lucide/vue';

import AccountsView from './accounts-view/index.vue';
import HideAmountsButton from './hide-amounts-button.vue';
import ManageSidebarButton from './manage-sidebar-button.vue';
import NavigationLinks from './navigation-links.vue';
import UserMenu from './user-menu.vue';
import { useSidebarCollapsed } from './use-sidebar-collapsed';

defineProps<{ mobileView?: boolean }>();

const { isCollapsed } = useSidebarCollapsed();
const { width, startResize, resetWidth } = useResizableWidth({
  storageKey: 'sidebar:width',
  minWidth: 220,
  maxWidth: 420,
  defaultWidth: 300,
  edge: 'right',
});
const { isSupportButtonVisible, openSupport } = useSupportButton();
</script>

<template>
  <component
    :is="mobileView ? 'div' : Card"
    class="relative flex h-full flex-col rounded-none"
    :class="!mobileView && 'bg-background dark:bg-card'"
    :style="mobileView ? undefined : { width: `${width}px` }"
  >
    <ResizeHandle
      v-if="!mobileView"
      edge="right"
      :label="$t('sidebar.resize')"
      @start="startResize"
      @reset="resetWidth"
    />
    <CardHeader class="h-14 shrink-0 px-4 py-3">
      <div class="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <img src="/img/logo.svg" alt="" class="size-6 shrink-0" />
        MoneyMatter
      </div>
    </CardHeader>
    <CardContent class="flex max-h-[calc(100%-56px)] grow flex-col gap-3 px-3 pt-0 pb-3 sm:p-3 sm:pt-0">
      <!-- The phone menu scrolls as one list, keeping the profile and close control in reach. -->
      <div
        :class="
          mobileView
            ? 'finance-mobile-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain'
            : 'contents'
        "
      >
        <component
          :is="mobileView ? 'div' : ScrollArea"
          v-bind="mobileView ? {} : { class: '-mx-1 flex min-h-0 flex-col', viewportClass: 'min-h-0 px-1' }"
        >
          <nav class="relative isolate grid gap-0.5">
            <NavigationLinks />
          </nav>
        </component>

        <div class="bg-border/50 mx-1 h-px shrink-0" :class="mobileView && 'my-3'" />

        <AccountsView :mobile-view="mobileView" />
      </div>

      <div v-if="!mobileView" class="bg-border/50 mx-1 h-px shrink-0" />

      <UserMenu :elevated="mobileView">
        <template #actions>
          <HideAmountsButton />
          <ManageSidebarButton />
          <DesktopOnlyTooltip v-if="!mobileView" :content="$t('sidebar.collapse')">
            <UiButton
              variant="ghost"
              size="icon-sm"
              class="ml-auto"
              :aria-label="$t('sidebar.collapse')"
              @click="isCollapsed = true"
            >
              <PanelLeftIcon class="size-4" />
            </UiButton>
          </DesktopOnlyTooltip>
          <template v-else>
            <UiButton
              v-if="isSupportButtonVisible"
              variant="ghost"
              size="icon-sm"
              :aria-label="$t('header.support')"
              @click="openSupport"
            >
              <HeartIcon class="text-heart size-4 fill-current" />
            </UiButton>
          </template>
        </template>
      </UserMenu>
    </CardContent>
  </component>
</template>
