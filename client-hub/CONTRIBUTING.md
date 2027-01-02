# Contributing a client plugin

1. Run `yarn plugin:new` from the repository root. [Optimal Quest Guide](../plugins/optimal-quest-guide/client) is an example. Keep runtime files and styles at the root, images and data in `assets/`, and test files in `tests/`. Include a README, licences and credits. Document external services and data sent.
2. Set the entry class and stable config key under `client` in the root plugin manifest. Choose one or more relevant `tags` from the list in [the allowed tags](scripts/tags.mjs). Put specific search terms such as RuneLite’s original tags in the optional `keywords` array. Catalogue order determines startup order. Place integrations after the plugins they use.
3. Optionally include a root `icon.png` up to 48 by 72 pixels, set `icon` to true and document its origin and licence in `ICON.md`. Otherwise set `icon` to false. The client uses the shared placeholder.
4. Follow the local test steps below and open a pull request. Include the gameplay steps you tried. Changes using the existing client API ship from this repository alone.

## Test locally

Use Node 24 and a compatible TSPS checkout with its client dependencies installed.
Start that checkout with `yarn start` from the TSPS root. Use the port in that checkout’s
`.env`. In a second terminal, from the plugin repository, run

```sh
yarn plugin:dev <id>
```

Open the local client at its usual URL. For standalone plugins, choose
**Configuration → Plugin hub**, install and enable the plugin. Check settings,
disabling, re-enabling and removing. Preview uses your browser’s saved settings.
Press Ctrl+C in the watcher to return to the published catalogue.
See the [local setup guide](../README.md#try-it-in-game) for custom paths.

Use `yarn plugin:test <id>` for plugin tests. CI stages a disposable checkout,
checks TypeScript and loads all compiled classes. Coordinate changes to
`client-hub/scripts/client-api.json` with the client’s generated registry
(`node client-hub/scripts/client-api.mjs ../tsps/client`). Changes to renderer-owned
helpers, worker entry points or client hooks still require a client release.

For a sidebar button, import a small PNG directly in the plugin and pass it to `imageIcon`. Use `./icon.png` and set `sidebarIcon` to true to reuse a hub icon, or import `./sidebar.png` for a different image. The bundler includes the sidebar image with the plugin. The grid uses GitHub URLs and shares a single fallback.
