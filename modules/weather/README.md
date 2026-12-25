# @qodalis/console-module-weather

The weather page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' weather plugins (Node `@qodalis/cli-server-plugin-weather`, .NET and Python alike)
embed its build and register it (id `weather`, group Data, order 30, widget `overview`); hosts install nothing else.

- **A place** (`?place=` in the URL; empty: the plugin's `defaultLocation` setting, linked to the Config page when you
  may read it): current conditions (condition, temperature, feels like, humidity, wind and its direction, visibility,
  pressure, when it was updated) and the forecast for 3 days (high, low, chance of rain). Metric units, as the API
  gives them.
- **Recent places**: the last 5 places looked up, remembered in this browser.
- **Overview card**: the default location's condition and temperature, opening the page.
- Texts in the Console's 11 languages.

It reads `GET /api/v1/qcli/weather/current?location=` and `GET /api/v1/qcli/weather/forecast?location=&days=` of the
weather plugin (data from wttr.in, cached by the server for 10 minutes); a failure upstream (502) shows the server's
message.

```bash
npm run build -w modules/weather   # dist/extension.js, dist/extension.css
```

The servers' packages copy `dist/` at build time from the npm package or, in a workspace checkout, from a sibling
`../qodalis-console/modules/weather/dist`.
