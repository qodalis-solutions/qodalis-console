// @qodalis/console-kit: the Console's shared components, theme and extension API.

// Extensions
export { useQueryParams } from './extension/useQueryParams';
export { useQueryPaging, useClampPage } from './extension/useQueryPaging';
export { fetchAllPages } from './extension/fetchAllPages';
export { pageOrSlice, type PagedAnswer } from './extension/localPage';
export { numberFormat, dateFormat } from './components/intlCache';
export { default as SearchBox } from './components/SearchBox';
export * from './form';
// Connections and secrets
export { default as connectionMessages } from './connections/messages';
export {
  CONNECTIONS_API, listConnectionTypes, loadConnectionTypes, listConnectionChoices, listConnections, createConnection, updateConnection,
  deleteConnection, setDefaultConnection, testConnection, getConnection,
} from './connections/api';
export type { KitApi, NewConnection, ConnectionChange, RestartNeeded } from './connections/api';
export type {
  Connection, ConnectionChoice, ConnectionField, ConnectionFieldType, ConnectionOrigin, ConnectionSecretState, ConnectionSettings,
  ConnectionTestResult, ConnectionType, ConnectionUsage, ConnectionUsedByCounts, LastTest, Paged, SecretFieldValue,
} from './connections/types';
export { ConnectionSelect, NO_CONNECTION } from './connections/ConnectionSelect';
export type { ConnectionSelectProps } from './connections/ConnectionSelect';
export { ConnectionDialog, ConnectionFieldInput, addressChanged, fieldProblem, fieldKey } from './connections/ConnectionDialog';
export { StepList } from './connections/StepList';
export { TestResultPanel } from './connections/TestResultPanel';
export { isAdvancedField, differsFromDefault } from './connections/typeCatalog';
export type { ConnectionDialogProps, ConnectionDialogThen, ConnectionThenControls } from './connections/ConnectionDialog';
export { useCan, useKitApi } from './connections/useKitApi';
export { kindName } from './connections/typeCatalog';
export { parseConnectionString } from './connections/connectionString';
export type { ParsedConnectionString } from './connections/connectionString';
export {
  SECRETS_API, SECRET_TYPES, secretPath, listSecrets, getSecretsStatus, getSecret, putSecret, deleteSecret, revealSecret, migrateSecrets, rekeySecrets,
  getSecretsOverview, listSecretFolders, revealSecretField, listSecretVersions, revealSecretVersion, restoreSecretVersion, deleteSecretVersion,
  generateSecret, rotateSecret, ACCESS_SUBJECT_KINDS, ACCESS_ACTIONS, getSecretAccess, setSecretRules, checkSecretAccess, getSecretActivity, getSecretFolder, putSecretFolder,
  renameSecretFolder, deleteSecretFolder, createSecretFolder, ROOT_FOLDER, getSecretEnvironments, environmentsOfOverview, previewImport, runImport, exportSecrets, previewRestore, runRestore,
  listSecretBackends, listSecretMounts, getSecretMount, createSecretMount, updateSecretMount, deleteSecretMount, testSecretMountDraft, testSecretMount, refreshSecretMount,
} from './secrets/api';
export type {
  SecretSummary, SecretUsage, SecretsStatus, SecretWrite, SecretType, SecretStatus, OnExpiry, SecretsOverview, SecretFolder, SecretVersion,
  GenerateOptions, ListSecretsParams, AccessSubjectKind, AccessAction, AccessSubject, AccessRule, EffectiveRule, ActivityKind, SecretActivityItem, SecretFolderRecord,
  SecretEnvironments, TransferRow, TransferResult, TransferCounts, TransferPreview, RestorePreview, ImportRequest, SecretAccess, AccessDecision, AccessReason, SecretFolderRename,
  SecretBackend, SecretBackendField, SecretBackendCapabilities, SecretMount, SecretMountState, SecretMountOrigin, SecretMountSummary, SecretMountTest, SecretMountBody,
} from './secrets/api';
export { NewSecretDialog } from './secrets/NewSecretDialog';
export { SecretInput, secretEditPayload } from './secrets/SecretInput';
export type { SecretEdit, SecretInputProps } from './secrets/SecretInput';
export { ExtensionLink, useExtensionHref } from './extension/ExtensionLink';
export { registerSiteBuilderExtension, getSiteBuilderExtensions, useSiteBuilderExtensions } from './extension/siteBuilder';
export type { SiteBuilderBlock, SiteBuilderExtension, SiteBuilderField, SiteBuilderInspectorProps } from './extension/siteBuilder';
export { MissingServerPlugin, RequireServerPlugin } from './extension/serverPlugin';
export { PluginRequired, INSTALL_PLUGINS_PERMISSION } from './extension/PluginRequired';
export type { PluginRequiredProps } from './extension/PluginRequired';
export { isMissingApi, serverPluginMarketplaceHref, watchMissingApi } from './extension/serverPluginApi';
export type { ServerPluginPackages, ServerPluginRequirement } from './extension/serverPluginApi';
export { formatBytes, shortDuration } from './format';
export { tagStyle, tagColorDeclarations } from './theme/tagColors';
export { defineExtension, mountConfigEditor, useConsole, useOptionalConsole, useApi, useServerEvents, useLiveReload, useExtensionConfig, useOpenSocket, createApi, ApiError } from './extension/defineExtension';
export { usePageContext } from './extension/pageContext';
export { streamEvents } from './extension/streamEvents';
export type { StreamEvent } from './extension/streamEvents';
export { Markdown } from './components/Markdown';
export type { MarkdownProps } from './components/Markdown';
export { OutputBlocks } from './components/OutputBlocks';
export type { OutputBlock } from './components/OutputBlocks';
export { openSocket, openServerSocket, socketUrl, SocketTicketError, WS_TICKET_PATH } from './extension/socket';
export type { ApiCallOptions, ExtensionApi, ExtensionOptions, OverviewCardComponent } from './extension/defineExtension';
export type {
  AttentionItem,
  ConfigEditorEntry,
  ConfigEditorHandle,
  ConfigEditorMount,
  ConfigEditorProps,
  ConsoleExtension,
  ConsoleExtensionConfig,
  ConsoleExtensionContext,
  ConsoleExtensionInfo,
  ConsoleMount,
  ConsoleOverview,
  ConsolePanel,
  ConsolePanelMount,
  PageContextValue,
  ConsolePluginConfig,
  ConsolePluginConfigEntry,
  ConsolePluginConfigType,
  ConsolePluginConfigValue,
  ConsoleTheme,
  OverviewCard,
  OverviewCardSize,
  PaletteEntry,
  SocketParams,
  // Deprecated names from before the rename to Qodalis Console
} from './extension/types';

// Language of the components
export { KitProvider, useKitLocale, useKitText } from './i18n/text';
export type { KitTextKey, KitTextParams } from './i18n/text';
export { default as kitMessages } from './i18n/messages';
export { LOCALES, isLocale, defineMessages } from './i18n/locales';
// An extension's own texts (each plugin ships its messages)
export { useTranslations, createTranslations } from './i18n/translations';
export type { TranslationKey, TranslationParams, Translations } from './i18n/translations';
export type { Locale, NamespaceMessages, PluralSuffix, StripPlural } from './i18n/locales';

// Theme
export * from './theme/tokens';
export { TERMINAL_FONT, terminalTokenColors } from './theme/terminalColors';

// Components
export { default as Badge } from './components/Badge';
export { default as ButtonGroup } from './components/ButtonGroup';
export { default as SplitButton } from './components/SplitButton';
export type { SplitButtonProps } from './components/SplitButton';
export type { ButtonGroupItem, ButtonGroupLabels, ButtonGroupTone } from './components/ButtonGroup';
export { PermissionSelect, PermissionMultiSelect } from './components/PermissionSelect';
export { isPermissionName } from './components/permissionName';
export type { PermissionSelectProps, PermissionMultiSelectProps } from './components/PermissionSelect';
export { TimeZoneSelect } from './components/TimeZoneSelect';
export { CreatableMultiSelect, CreatableSelect } from './components/CreatableSelect';
export type { CreatableMultiSelectProps, CreatableSelectProps } from './components/CreatableSelect';
export { ActorsPicker, GROUPS_PATH } from './components/ActorsPicker';
export type { Actors } from './components/ActorsPicker';
export type { TimeZoneSelectProps } from './components/TimeZoneSelect';
export { listTimeZones, browserTimeZone, utcOffsetMinutes, formatUtcOffset } from './components/timeZones';
export { usePermissionCatalog, resetPermissionCatalog, permissionCatalogPath } from './hooks/usePermissionCatalog';
export type { CliPermission, PermissionCatalogResult } from './hooks/usePermissionCatalog';
export { useUserOptions, USERS_PATH } from './hooks/useUserOptions';
export type { UserOptionsResult } from './hooks/useUserOptions';
export { default as ChipList, CHIP_CLASS } from './components/ChipList';
export type { ChipListItem, ChipListLinkProps, ChipListProps } from './components/ChipList';
export { default as ConfirmDialog } from './components/ConfirmDialog';
export type { ConfirmDialogProps } from './components/ConfirmDialog';
export { useConfirm } from './components/useConfirm';
export type { ConfirmOptions } from './components/useConfirm';
export { default as DataTable } from './components/DataTable';
export { sortRows } from './components/sortRows';
export type { SortState, SortValue } from './components/sortRows';
export { PAGE_SIZES, API_PAGE_SIZES, DEFAULT_PAGE_SIZE, parsePageSize, pageCount, clampPage, pageRange, pageSlice } from './components/paging';
export { default as Pagination } from './components/Pagination';
export { default as DropdownMenu, MENU_SEPARATOR } from './components/DropdownMenu';
export type { DropdownMenuItem, MenuEntry } from './components/DropdownMenu';
export { default as ContextMenu } from './components/ContextMenu';
export type { ContextMenuProps } from './components/ContextMenu';
export { default as Tabs, tabId } from './components/Tabs';
export type { TabsItem, TabsProps } from './components/Tabs';
export { default as SplitPane } from './components/SplitPane';
export type { SplitPaneProps } from './components/SplitPane';
export { default as Tree } from './components/Tree';
export type { TreeNode, TreeProps } from './components/Tree';
export { default as SidePanel } from './components/SidePanel';
export type { SidePanelProps } from './components/SidePanel';
export { default as DataGrid, MIN_COLUMN_WIDTH, DEFAULT_COLUMN_WIDTH } from './components/DataGrid';
export type { DataGridColumn, DataGridProps } from './components/DataGrid';
export { useIsPhone, PHONE_QUERY } from './components/select/useIsPhone';
export { useShortcuts, shortcutLabel } from './shortcuts';
export { default as ShortcutSheet } from './components/ShortcutSheet';
export type { ShortcutBinding } from './shortcuts';
export { copyText } from './clipboard';
export { downloadBlob } from './download';
export { default as ErrorBoundary } from './components/ErrorBoundary';
export { default as Modal } from './components/Modal';
export { EMBED_PARAM, consoleBase, embedUrl, isEmbedded, postToHost, readEmbedded, resetEmbedded } from './embed';
export type { EmbedMessage } from './embed';
export { EmbeddedRouteDialog } from './components/EmbeddedRouteDialog';
export type { EmbeddedRouteDialogProps } from './components/EmbeddedRouteDialog';
export { ScaledPreview } from './components/ScaledPreview';
export type { PreviewDevice, ScaledPreviewProps } from './components/ScaledPreview';
export type { ModalProps, ModalSize } from './components/Modal';
export { default as MonoPanel } from './components/MonoPanel';
export { default as PageHeader } from './components/PageHeader';
export { default as Panel, CARD_CLASS } from './components/Panel';
export { default as Tile } from './components/Tile';
export type { TileProps, TileLinkProps } from './components/Tile';
export { Select, MultiSelect } from './components/Select';
export type { SelectOption, SelectGroup, SelectItem, SelectProps, MultiSelectProps, SelectSize, SelectWidth } from './components/Select';
export { default as StatCard } from './components/StatCard';
export { default as Spinner } from './components/Spinner';
export {
    Skeleton,
    SkeletonGroup,
    SkeletonText,
    SkeletonStatCards,
    SkeletonStatCard,
    SkeletonTable,
    SkeletonChartCard,
    SkeletonList,
    SkeletonPage,
} from './components/Skeleton';
export { EmptyState, ErrorState, NoAccessState } from './components/States';
export { accessDenied, errorText, refusalText, htmlErrorText, httpStatusText, isHtml, responseErrorText, HTTP_REASON_PHRASES } from './components/errorText';
export { default as Tooltip } from './components/Tooltip';
export { DetailsIcon, LogsIcon, RunAgainIcon, DeleteIcon, DownloadIcon, RevokeIcon } from './components/actionIcons';
export { EXTENSION_ID_ATTRIBUTE, extensionScope } from './extensionScope';
export {
    EXTENSION_SCOPE,
    overlayRoot,
    useOverlayRoot,
    OverlayScopeContext,
    scopeOverlays,
    usePopoverPosition,
    useDismiss,
    useBodyScrollLock,
    useTypeahead,
    nextEnabled,
    firstEnabled,
    lastEnabled,
    isTypeaheadKey,
} from './components/overlay';
export type { PopoverPosition } from './components/overlay';
export { focusableIn, trapFocusTarget, SWIPE_CLOSE_DISTANCE, isSwipeLeft } from './components/drawerGestures';

// SQL editor (CodeMirror, loaded on demand) and its dialect helpers
export { SqlEditor } from './components/sql/LazySqlEditor';
export { CodeEditor } from './components/code/LazyCodeEditor';
export type { CodeEditorProps, CodeEditorCompletion, CodeEditorError, CodeEditorHandle, CodeEditorLanguage } from './components/code/CodeEditor';
export { languageForFile } from './components/code/fileLanguage';
export type { ParameterMark, ParameterMarks } from './components/code/parameterMarks';
export type { SqlEditorProps } from './components/sql/SqlEditor';
export { detectSqlDialect, quoteIdentifier, quoteQualified, toCompletionSchema } from './components/sql/sqlDialect';
export type { SqlCompletion, SqlDialectName, SqlNamespace, SqlSchemaLike, SqlSourceInfo } from './components/sql/sqlDialect';

// Files: the editor of a text file, the file picker and field, and the client of the filesystem API (`/api/qd/fs`)
export { FileEditor } from './files/FileEditor';
export type { FileEditorAdapter, FileEditorHandle, FileEditorProps } from './files/FileEditor';
export {
  FS_API, listRoots, listDir as listFiles, searchFiles, statEntry, readText, writeText, createDir as createFolder, renameEntry, transfer as transferFiles,
  removeEntries, fileUsage, uploadOne, fetchFileBlob, zipEntries, zipResponse, downloadResponse, failure as fileFailure, errorCode, etagOf, normalizePath, pathIn, parentOf, baseName, validName,
} from './files/api';
export { kindOf, matchesKind, extensionOf, isEditableKind } from './files/kinds';
export type { FileKindName, PickerKind } from './files/kinds';
export type { FsEntry, FsRoot, FsUsage, FsKind, FsSort, FsListQuery, FsPage, FsItemResult, FsConflict, PickedFile, FsFetch, FsUpload } from './files/types';
export { fileMessages } from './files/messages';
export { FilePicker, rootOf } from './files/FilePicker';
export type { FilePickerProps } from './files/FilePicker';
export { FileInput } from './files/FileInput';
export type { FileInputProps, FileValue } from './files/FileInput';
export { FileField, FileManyField } from './files/FileField';
export { FolderTree, ancestorsOf } from './files/FolderTree';
export type { FolderTreeProps } from './files/FolderTree';
export { NewFolderDialog } from './files/NewFolderDialog';
export { FileIcon } from './files/FileIcon';
export { Thumbnail, hasThumbnail } from './files/Thumbnail';
export { useFsListing } from './files/useFsListing';
export type { FsListing } from './files/useFsListing';
export { useUnsavedChanges } from './extension/useUnsavedChanges';
export { useFsFetch, useFsUpload } from './files/useFsFetch';
export { useFileUrl, getTicket, ticketUrl } from './files/tickets';

// Charts (SVG, sized to their container)
export { default as LineChart } from './components/charts/LineChart';
export type { LineSeries } from './components/charts/LineChart';
export { default as ColumnChart } from './components/charts/ColumnChart';
export type { Column, ColumnSegment } from './components/charts/ColumnChart';
export { ChartCard, ChartLegend, ChartTooltip } from './components/charts/chartParts';
export type { LegendItem, TooltipRow } from './components/charts/chartParts';
export { niceScale, spreadTicks, useElementWidth } from './components/charts/chartUtils';

// Report blocks (the Reports plugin's runs): charts, stat blocks, typed tables and the value formatter
export type { ChartHit } from './components/reports';
export { Chart, StatBlock, ReportTable, formatReportValue, columnLabel, sparklinePath, seriesColor } from './components/reports';
export type {
  ReportBucket, ReportChartData, ReportChartKind, ReportChartOptions, ReportChartSeries, ReportColumn, ReportColumnType, ReportFormat,
} from './components/reports';

// Hooks shared by the Console and extensions
export { useStoredState, readStored, writeStored } from './hooks/useStoredState';
export { useStoredJson } from './hooks/useStoredJson';
export { usePaging } from './hooks/usePaging';
export { useAsync } from './hooks/useAsync';
export type { AsyncResult } from './hooks/useAsync';
export { useLiveReloadFrom, matchesEventPattern, LIVE_RELOAD_DELAY, JOB_STATE_RELOAD_DELAY } from './hooks/liveReload';
export type { ServerEvent, ServerEventSubscribe, LiveReloadOptions } from './hooks/liveReload';

// Sign-in with a provider (Identity plugin): shared by the sign-in page, the account page and the users page
export * from './identity';

export { CONSOLE_RUNTIME_API, RUNTIME_SPECIFIERS, provideConsoleRuntime, consoleRuntime, needsRuntimeMessage, KIT_VERSION } from './runtime';
export type { ConsoleRuntime, RuntimeSpecifier } from './runtime';
