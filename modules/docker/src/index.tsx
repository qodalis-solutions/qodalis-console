import './styles.css';
import { defineExtension } from '@qodalis/console-kit';
import DockerPage from './DockerPage';
import { ContainersCard, dockerAttention } from './OverviewCard';
import { SERVER_PLUGIN } from './serverPlugin';

/** The Docker page (`/x/docker`) and an Overview card (containers, CPU and memory trends) and "Needs attention" items for the default host. */
export default defineExtension(DockerPage, {
  serverPlugin: SERVER_PLUGIN,
  overview: {
    cards: [{ id: 'docker-containers', size: 'half', component: ContainersCard }],
    attention: dockerAttention,
  },
});
