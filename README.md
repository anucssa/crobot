# CRObot

The new CRObot, now in ~~JavaScript~~ TypeScript ✨

![img.png](img.png)

## Dependency updates

Use a supported Node.js release (Node 24 LTS recommended) and `npm ci` to install the patched npm lockfile. Run `npm run build` and `npm audit --omit=dev` before deploying.

The existing lint configuration is unchanged. The remaining moderate, development-only lint-tool advisories need a separate tooling upgrade; there are no known runtime, high or critical advisories in the refreshed lockfile.
