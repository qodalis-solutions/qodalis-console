import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import DockerPage from './DockerPage';
import { ContainersCard } from './OverviewCard';
import { SERVER_PLUGIN } from './serverPlugin';

/** The Docker page (`/x/docker`) and an Overview card for the default host's containers. */
export default defineExtension(DockerPage, {
  serverPlugin: SERVER_PLUGIN,
  overview: {
    cards: [{ id: 'docker-containers', size: 'stat', component: ContainersCard }],
  },
});
