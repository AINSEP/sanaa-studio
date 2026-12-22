# Studio look: design reference

`look.js` is a temporary script that repaints the current Studio into the approved layout. It is a reference for sizes, colors and behavior, not code to ship, and this branch is never merged.

To see it: build Studio, copy `look.js` to `apps/studio/dist/assets/look-3.js`, add `<script src="/assets/look-3.js" defer></script>` before `</body>` in `apps/studio/dist/index.html`, start the built server and open any page.

Placeholders in it: the contents of Plugins, Agent Plugins, Skills, Connectors and Secrets, and the add, folder, model and effort buttons in the chat box.
