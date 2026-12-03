import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import WeatherPage from './WeatherPage';
import { CurrentWeatherCard } from './OverviewCard';
import { SERVER_PLUGIN } from './serverPlugin';

/** The weather page (`/x/weather`, the place in `?place=`) and an Overview card for the default location. */
export default defineExtension(WeatherPage, {
  serverPlugin: SERVER_PLUGIN,
  overview: {
    cards: [{ id: 'current-weather', size: 'stat', component: CurrentWeatherCard }],
  },
});
