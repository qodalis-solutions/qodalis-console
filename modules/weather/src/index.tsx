import './styles.css';
import { defineExtension, registerSiteBuilderExtension } from '@qodalis/console-kit';
import WeatherPage from './WeatherPage';
import { CurrentWeatherCard } from './OverviewCard';
import { SERVER_PLUGIN } from './serverPlugin';

/**
 * The Weather block of the site builder: a plugin adds a block with the kit's extension point. It is offered in the block picker (group "Weather") only on a server whose site plugin
 * has the `weather` block pack; nothing else of the site builder is needed here, the generic inspector draws the two settings.
 */
registerSiteBuilderExtension({
  pack: 'weather',
  name: 'Weather',
  blocks: [
    {
      type: 'weather:forecast',
      label: 'Weather',
      description: 'The weather of a city, updated on the page',
      group: 'Weather',
      fields: [
        { name: 'city', label: 'City', type: 'string', required: true, maxLength: 100 },
        {
          name: 'units',
          label: 'Units',
          type: 'select',
          default: 'metric',
          options: [{ value: 'metric', label: 'Celsius' }, { value: 'imperial', label: 'Fahrenheit' }],
        },
      ],
      defaults: { units: 'metric' },
      script: true,
    },
  ],
});

/** The weather page (`/x/weather`, the place in `?place=`) and an Overview card for the default location. */
export default defineExtension(WeatherPage, {
  serverPlugin: SERVER_PLUGIN,
  overview: {
    cards: [{ id: 'current-weather', size: 'stat', component: CurrentWeatherCard }],
  },
});
