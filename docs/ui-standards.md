# SmartResolve interface standards

Use the shared emerald and theme tokens in `src/styles/app.css`. Extend existing primitives in `src/components/ui.tsx` for actions, cards, dialogs, status badges, notifications, tables and empty states. Use the shell navigation and theme controls consistently across portals. For authentication, reuse `AuthScreen`, `AuthInput` and `AuthFeedback`.

- Give each authentication task its own heading, short description and one primary action. Navigate to other tasks using labeled buttons or links. Keep access rules on the server and design the interface around waiting, errors and denied access.
- Start at a 360 CSS-pixel viewport. Prefer single-column forms, flexible padding and 44-pixel touch targets. Use visible labels, accessible names for icons, native input modes and autocomplete, and programmatically associated help.
- Maintain a visible keyboard focus indicator, put focus on the new heading after screen changes, and announce loading, errors and success. Respect reduced motion and verify contrast in light, dark and system modes.
- Organize dashboards around the next action. Keep navigation stable, place high-value metrics first and show labels alongside status colors. Use compact tables for comparison and responsive rows for narrow viewports. Include empty, loading and failure states.
- Before release, verify the changed workflow with a keyboard and at phone and desktop widths. Preserve existing authorization checks and progressive disclosure of sensitive information.

References: [Vercel sign-in](https://vercel.com/login), [Linear sign-in](https://linear.app/login), [Material Design 3 text fields](https://m3.material.io/components/text-fields/overview), [shadcn Field](https://ui.shadcn.com/docs/components/field), [WCAG 2.2 target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
