# Local observability screen

Mount `ObservabilityPage` from `@jini-ai/observability/react` in the owner shell and load the package's `react/styles.css`. Use `createObservabilityClient({ baseUrl: '/api/observability', fetch }, { clear: true })` from `@jini-ai/observability/client` for the page's `data` prop. Use the normal same-origin shell fetch so requests carry the owner session. Pass `slots.confirm` to ask before Clear. Keep the existing browser event ingress at its current address.

Use the `tabs` prop to show `overview`, `comparison`, `pages`, `server`, `database`, `ai`, `jobs` and `errors`. Hide `outside`, `resources`, `startup`, `product-usage` and `export`. Studio records local work and launches, and its existing Memory screen handles live resources. Keep reporting, export settings, warning settings and saved version baselines disabled.

Built in `apps/studio/src/sections/observability/` (route `/observability`, above the bell).
