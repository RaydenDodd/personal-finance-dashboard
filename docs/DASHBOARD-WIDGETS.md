# Dashboard widget layout

Dashboard cards resize inside the grid. Use the widget's available width for content decisions. The same card can be narrow on a large screen and wide when resized. Keep the grid's existing layout, saved widget options, and per-instance settings.

## Header and controls

- Use `WidgetWrapper` from `components/widgets/components`. It provides the widget container and the standard header and content layout.
- Put the heading and icon in `title`. Put controls you use frequently, such as the FICO provider or date shortcuts, in `controls`. Use `header-bottom` for a separate value or detail that belongs beneath the title.
- Put the page link and settings gear in `action`. The wrapper keeps that group at the top right while the title and controls use the remaining width. Use `mobile-stack-header` for controls that benefit from a full second line in a narrow widget. This option uses a widget container query.
- In Investments widget headers, put the calendar beside the title and keep period shortcuts, chart modes, and the settings gear on the right. Use the shared investment date controls and size the header by widget width. Keep the calendar first when controls wrap.
- Use labelled, keyboard-accessible controls. Keep selected state and current data tied to the same widget instance after resizing or changing sources.

## Body and scrolling

- A bounded dashboard tile fills the row supplied by the grid. A natural-height tile grows with its contents. Read `useModuleLayout` for this distinction. Avoid using viewport width to decide how much space the card content has.
- For a widget with scrolling content, use `WidgetWrapper` with `styled-scroll` or place the existing `ScrollArea` around the specific list that scrolls. Keep a single vertical scroll region and leave the header accessible. Use `min-h-0` on the flex ancestors of the scroll area.
- Fill the available space with flexible content that has a readable minimum size. Use `useElementSize` for charts that need their actual width or height. A narrow chart must remain usable and a tall gauge can center in the available room.
- Register and configure widgets through the existing dashboard registry. Keep the original data hook or adapter and its cache keys as a widget is resized.

## Verification before release

Check a wide tile and the smallest supported tile on desktop, then check 390 px and 320 px mobile layouts. Exercise selectors, gears, links, scrolling, keyboard interactions, loading states, and empty states. Confirm that two copies of a widget keep their settings separate and the dashboard fits without horizontal page overflow. Use the focused tests and the existing component build workflow.
