import { ChangeDetectorRef, Component, inject } from '@angular/core';

export interface Screenshot {
    src: string;
    alt: string;
    caption: string;
    link: string;
}

export interface Feature {
    icon: string;
    title: string;
    description: string;
    /** A page of these docs, or an absolute URL (opened in a new tab). */
    link: string;
}

export type Server = 'node' | 'dotnet' | 'python';

@Component({
    standalone: false,
    selector: 'app-home',
    templateUrl: './home.component.html',
    styleUrls: ['./home.component.sass'],
})
export class HomeComponent {
    private readonly cdr = inject(ChangeDetectorRef);

    readonly installCommand = 'npm install @qodalis/cli-server-plugin-admin';

    copied = false;
    activeServer: Server = 'node';

    screenshots: Screenshot[] = [
        {
            src: 'assets/screenshots/overview-dark.webp',
            alt: 'The Console overview: server health, resources over time and the jobs that need attention',
            caption: 'home.screens.overview',
            link: '/docs/console',
        },
        {
            src: 'assets/console/flows-tasks-palette.webp',
            alt: 'The flow builder with its palette of steps',
            caption: 'home.screens.flows',
            link: '/docs/flows/overview',
        },
        {
            src: 'assets/console/reports-viewer-with-charts.webp',
            alt: 'A report with charts in the report viewer',
            caption: 'home.screens.reports',
            link: '/docs/reports/overview',
        },
        {
            src: 'assets/console/tasks-board.webp',
            alt: 'A project board of the Tasks page',
            caption: 'home.screens.tasks',
            link: '/docs/tasks/overview',
        },
        {
            src: 'assets/screenshots/data-explorer.webp',
            alt: 'The data explorer with a SQL query and its result',
            caption: 'home.screens.data',
            link: '/docs/connections/data-sources',
        },
        {
            src: 'assets/console/users.webp',
            alt: 'The Users page with the users, their groups and last sign-in',
            caption: 'home.screens.users',
            link: '/docs/console',
        },
    ];

    features: Feature[] = [
        { icon: '\u263A', title: 'home.features.console.title', description: 'home.features.console.description', link: '/docs/console' },
        { icon: '\u25A4', title: 'home.features.reports.title', description: 'home.features.reports.description', link: '/docs/reports/overview' },
        { icon: '\u21C4', title: 'home.features.flows.title', description: 'home.features.flows.description', link: '/docs/flows/overview' },
        { icon: '\u2611', title: 'home.features.tasks.title', description: 'home.features.tasks.description', link: '/docs/tasks/overview' },
        { icon: '\u23F1', title: 'home.features.jobs.title', description: 'home.features.jobs.description', link: '/docs/jobs/runtime' },
        { icon: '\u26A1', title: 'home.features.events.title', description: 'home.features.events.description', link: '/docs/events/how-it-works' },
        { icon: '\u25A6', title: 'home.features.cache.title', description: 'home.features.cache.description', link: '/docs/cache/overview' },
        { icon: '\u26D3', title: 'home.features.connections.title', description: 'home.features.connections.description', link: '/docs/connections/overview' },
        { icon: '\u26BF', title: 'home.features.secrets.title', description: 'home.features.secrets.description', link: '/docs/secrets/overview' },
        { icon: '\u2699', title: 'home.features.system.title', description: 'home.features.system.description', link: '/docs/system/health' },
        { icon: '\u29C9', title: 'home.features.store.title', description: 'home.features.store.description', link: 'https://plugins.qodalis.com' },
        { icon: '\u270E', title: 'home.features.extensions.title', description: 'home.features.extensions.description', link: '/docs/extensions' },
    ];

    serverSnippets: Record<Server, { label: string; code: string }> = {
        node: {
            label: 'Node.js',
            code: `npm install @qodalis/cli-server-node @qodalis/cli-server-plugin-users @qodalis/cli-server-plugin-admin

import { createCliServer } from '@qodalis/cli-server-node';
import { CliUsersBuilder } from '@qodalis/cli-server-plugin-users';
import { CliAdminBuilder } from '@qodalis/cli-server-plugin-admin';

const cli = createCliServer({ configure: (builder) => builder });
const users = new CliUsersBuilder().build(cli.eventBus);
const admin = new CliAdminBuilder()
    .setAuthProvider(users.serverAuth)    // sign in with the users plugin's accounts
    .build({ registry: cli.registry, eventSocketManager: cli.eventSocketManager, builder: cli.builder, executor: cli.executor });
cli.mountPlugin(admin);
cli.mountPlugin(users);

const server = cli.app.listen(8047);
cli.eventSocketManager.attach(server);`,
        },
        dotnet: {
            label: '.NET',
            code: `dotnet add package Qodalis.Cli.Plugin.Users
dotnet add package Qodalis.Cli.Plugin.Admin

builder.Services.AddControllers().AddCli(cli =>
{
    cli.AddUsers();
    cli.AddAdmin();
});

var app = builder.Build();
app.UseWebSockets();
app.UseQodalisUsers();
app.UseQodalisAdmin();
app.MapControllers();
app.UseCli();`,
        },
        python: {
            label: 'Python',
            code: `pip install qodalis-cli-server qodalis-cli-server-plugin-users qodalis-cli-server-plugin-admin

from qodalis_cli import CliServerOptions, create_cli_server
from qodalis_cli_users import CliUsersBuilder
from qodalis_cli_admin import CliAdminBuilder, AdminBuildDeps

result = create_cli_server(CliServerOptions())
users_plugin = CliUsersBuilder().build()
result.mount_plugin(users_plugin)
admin_plugin = CliAdminBuilder().set_users_plugin(users_plugin).build(AdminBuildDeps(
    registry=result.registry, event_socket_manager=result.event_socket_manager, builder=result.builder,
))
result.mount_plugin(admin_plugin)
# Start the users plugin with the app: await users_plugin.startup() in its lifespan`,
        },
    };

    isExternal(link: string): boolean {
        return link.startsWith('http');
    }

    setServer(server: Server): void {
        this.activeServer = server;
    }

    copyInstall(): void {
        navigator.clipboard.writeText(this.installCommand);
        this.copied = true;
        setTimeout(() => {
            this.copied = false;
            this.cdr.markForCheck();
        }, 2000);
    }
}
