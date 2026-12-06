import { Dynamic, type JSX } from "@solidjs/web";
import { AppLogo, type AppLogoVariant, ProviderLogo } from "@starbot/brand";
import { usageTone } from "@starbot/team-client/plan-limits";
import { BriefcaseBusiness, Button, buttonVariants, ContextMenu, MotionTooltip, Plug, Waypoints } from "@starbot/ui";
import { AccountUsageDetails, AccountUsageWindowList } from "@starbot/ui/features/account/AccountUsageDetails";
import { type AccountUsageProviderRow, accountUsageRowKey } from "@starbot/ui/features/account/account-usage-view";
import { useText } from "@starbot/ui/text";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { CreditIcon } from "../credits/CreditIcon";
import {
  StarbotAgentsIcon,
  StarbotLibraryIcon,
  StarbotMarketplaceIcon,
  StarbotProvidersIcon,
  StarbotScheduleIcon,
  StarbotSettingsIcon,
  StarbotTopicsIcon,
  StarbotUsageIcon,
} from "./StarbotNavIcons";

type RailIconComponent = (props: {
  class?: string | undefined;
  "aria-hidden"?: "true" | "false" | undefined;
}) => JSX.Element;

interface RailMenuItem {
  label: string;
  icon: RailIconComponent;
  open: (button: HTMLElement) => void;
}

function RailContextMenu(props: {
  label: string;
  items: readonly RailMenuItem[];
  button: () => HTMLElement | undefined;
}) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content class="agent-context-menu" aria-label={props.label}>
        <For each={props.items}>
          {(item) => (
            <ContextMenu.Item
              onSelectAfterClose={() => {
                const button = props.button();
                if (button) item.open(button);
              }}
            >
              <Dynamic component={item.icon} class="agent-context-icon size-4" aria-hidden="true" />
              <span>{item.label}</span>
            </ContextMenu.Item>
          )}
        </For>
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}

function RailButton(props: {
  label: string;
  card?: () => JSX.Element;
  current?: boolean;
  class?: string;
  menu?: readonly RailMenuItem[] | undefined;
  onClick: (button: HTMLElement) => void;
  onPreload?: (() => void) | undefined;
  children: JSX.Element;
}) {
  const [menuOpen, setMenuOpen] = createSignal(false);
  const plain = () => (
    <Button
      variant="ghost"
      type="button"
      class={props.class ? `window-rail-button ${props.class}` : "window-rail-button"}
      aria-label={props.label}
      aria-current={props.current ? "page" : undefined}
      onPointerEnter={() => props.onPreload?.()}
      onFocus={() => props.onPreload?.()}
      onClick={(event) => props.onClick(event.currentTarget)}
    >
      {props.children}
    </Button>
  );
  const button = () => (
    <Show when={props.menu} fallback={plain()}>
      {(items) => {
        let element: HTMLElement | undefined;
        return (
          <ContextMenu.Root modal={false} onOpenChange={setMenuOpen}>
            <ContextMenu.Trigger
              as="button"
              type="button"
              ref={(trigger: HTMLElement) => {
                element = trigger;
              }}
              class={`${buttonVariants({ variant: "ghost" })} window-rail-button`}
              aria-label={props.label}
              aria-current={props.current ? "page" : undefined}
              onPointerEnter={() => props.onPreload?.()}
              onFocus={() => props.onPreload?.()}
              onClick={(event: MouseEvent) => {
                if (event.currentTarget instanceof HTMLElement) props.onClick(event.currentTarget);
              }}
            >
              {props.children}
            </ContextMenu.Trigger>
            <RailContextMenu label={props.label} items={items()} button={() => element} />
          </ContextMenu.Root>
        );
      }}
    </Show>
  );
  return (
    <Show
      when={props.card}
      fallback={
        <MotionTooltip content={props.label} suppressed={menuOpen()}>
          {button()}
        </MotionTooltip>
      }
    >
      {(card) => (
        <MotionTooltip
          content={card()()}
          class="ui-popover-menu-surface account-usage-popover window-rail-usage-card"
          placement="right-end"
          openDelay={250}
          closeDelay={75}
        >
          {button()}
        </MotionTooltip>
      )}
    </Show>
  );
}

function UsageCard(props: { rows: AccountUsageProviderRow[] }) {
  const { t } = useText();
  return (
    <AccountUsageDetails
      rows={props.rows}
      loading={false}
      error={null}
      refreshActive={false}
      refreshDisabled
      onRefresh={() => undefined}
      title={<h2 class="account-usage-popover-title">{t("account.usage.title")}</h2>}
    />
  );
}

const RING = { size: 34, stroke: 2.25, spacing: 4.5 };

function UsageRings(props: {
  row: AccountUsageProviderRow;
  shared: readonly AccountUsageProviderRow[];
  onOpen: (button: HTMLElement) => void;
  onRefresh?: (() => void) | undefined;
}) {
  const { t, format } = useText();
  const rows = () => [props.row, ...props.shared];
  const label = () =>
    unavailable()
      ? t("app.rail.usageUnavailable", { name: format.list(rows().map((row) => row.name)) })
      : t("app.rail.usageRings", {
          name: format.list(rows().map((row) => row.name)),
          windows: rows()
            .flatMap((row) => row.windows)
            .map((window) => t("account.usage.row.window", { window: window.label, percent: window.remainingPercent }))
            .join(", "),
        });
  const ringRow = () => {
    const read = rows().filter((row) => !row.readFailed);
    return (read.length > 0 ? read : rows()).reduce((lowest, row) =>
      (row.remainingPercent ?? 100) < (lowest.remainingPercent ?? 100) ? row : lowest,
    );
  };
  const windows = () => [...ringRow().ringWindows].reverse().slice(0, 2);
  const unavailable = () => props.row.readFailed && windows().length === 0;
  const outerRadius = (RING.size - RING.stroke) / 2;
  return (
    <RailButton
      label={label()}
      card={() => <UsageCard rows={rows()} />}
      class="window-rail-usage"
      onClick={props.onOpen}
      onPreload={props.onRefresh}
    >
      <svg class="window-rail-usage-ring" viewBox={`0 0 ${RING.size} ${RING.size}`} fill="none" aria-hidden="true">
        <For each={windows()} keyed={false}>
          {(window, index) => (
            <g>
              <circle
                class="window-rail-usage-track"
                cx={RING.size / 2}
                cy={RING.size / 2}
                r={outerRadius - index * RING.spacing}
                stroke-width={RING.stroke}
              />
              <Show when={window().remainingPercent > 0}>
                <circle
                  class="window-rail-usage-arc"
                  data-usage-tone={window().tone}
                  cx={RING.size / 2}
                  cy={RING.size / 2}
                  r={outerRadius - index * RING.spacing}
                  stroke-width={RING.stroke}
                  stroke-linecap="round"
                  pathLength={100}
                  stroke-dasharray={`${window().remainingPercent} 100`}
                />
              </Show>
            </g>
          )}
        </For>
        <Show when={unavailable()}>
          <circle
            class="window-rail-usage-track"
            cx={RING.size / 2}
            cy={RING.size / 2}
            r={outerRadius}
            stroke-width={RING.stroke}
            pathLength={100}
            stroke-dasharray="4 6"
          />
        </Show>
      </svg>
      <ProviderLogo provider={props.row.provider} class="window-rail-usage-logo" />
    </RailButton>
  );
}

interface UsageRing {
  row: AccountUsageProviderRow;
  shared: AccountUsageProviderRow[];
}

function ringLeft(ring: UsageRing): number {
  return Math.min(...[ring.row, ...ring.shared].map((row) => row.remainingPercent ?? 100));
}

function providerRings(rings: readonly UsageRing[]): UsageRing[] {
  const byProvider = new Map<AccountUsageProviderRow["provider"], UsageRing>();
  for (const ring of rings) {
    const first = byProvider.get(ring.row.provider);
    if (first) first.shared.push(ring.row, ...ring.shared);
    else byProvider.set(ring.row.provider, { row: ring.row, shared: [...ring.shared] });
  }
  return [...byProvider.values()];
}

function MoreUsageRings(props: {
  rings: readonly UsageRing[];
  onOpen: (button: HTMLElement) => void;
  onRefresh?: (() => void) | undefined;
}) {
  const { t } = useText();
  const rows = () => props.rings.flatMap((ring) => [ring.row, ...ring.shared]);
  return (
    <RailButton
      label={t("app.rail.moreUsage", { count: rows().length })}
      card={() => <UsageCard rows={rows()} />}
      class="window-rail-usage window-rail-usage-more"
      onClick={props.onOpen}
      onPreload={props.onRefresh}
    >
      <svg class="window-rail-usage-ring" viewBox={`0 0 ${RING.size} ${RING.size}`} fill="none" aria-hidden="true">
        <circle
          class="window-rail-usage-track"
          cx={RING.size / 2}
          cy={RING.size / 2}
          r={(RING.size - RING.stroke) / 2}
          stroke-width={RING.stroke}
        />
      </svg>
      <span class="window-rail-usage-count" aria-hidden="true">
        {t("app.rail.moreUsageCount", { count: rows().length })}
      </span>
    </RailButton>
  );
}

const START_RING_PLACES = 5;
const RAIL_MIN_FREE = 12;

export interface CustomAgentUsageRailRow {
  id: string;
  name: string;
  text: string;
}

function CustomAgentUsageButton(props: { row: CustomAgentUsageRailRow; onOpen: (button: HTMLElement) => void }) {
  const { t } = useText();
  return (
    <RailButton
      label={t("app.rail.customAgentUsage", { name: props.row.name })}
      card={() => (
        <div class="window-rail-agent-usage">
          <h2 class="account-usage-popover-title">{props.row.name}</h2>
          <p class="window-rail-agent-usage-text">{props.row.text}</p>
        </div>
      )}
      class="window-rail-usage"
      onClick={props.onOpen}
    >
      <ProviderLogo provider="acp" class="window-rail-usage-logo window-rail-agent-usage-logo" />
    </RailButton>
  );
}

export interface MediaCreditsRailRow {
  key: string;
  provider: "sunra" | "higgsfield";
  name: string;
  available: number;
  quota: number | null;
  number?: number | undefined;
}

function mediaCreditsPercent(row: MediaCreditsRailRow): number {
  const quota = row.quota ?? 0;
  return quota > 0 ? Math.min(100, Math.round((row.available / quota) * 100)) : 0;
}

function mediaCreditsTone(row: MediaCreditsRailRow) {
  if (row.quota !== null) return usageTone(mediaCreditsPercent(row));
  return row.available > 0 ? "neutral" : "critical";
}

const EXACT_CREDITS_LIMIT = 10_000;

function CreditsRailButton(props: { balance: number | undefined; current: boolean; onOpen: () => void }) {
  const { t, format } = useText();
  const amount = (credits: number) =>
    credits < EXACT_CREDITS_LIMIT
      ? format.number(credits, { maximumFractionDigits: 0, roundingMode: "trunc" })
      : format.number(credits, { notation: "compact", maximumFractionDigits: 1, roundingMode: "trunc" });
  const balance = () => props.balance;
  const label = () => {
    const credits = balance();
    return credits === undefined
      ? t("app.rail.credits")
      : t("app.rail.creditsBalance", { count: credits, amount: format.number(credits) });
  };
  const layout = () => (balance() === undefined ? "credit-rail-icon" : "credit-rail-icon window-rail-credits");
  return (
    <RailButton label={label()} class={layout()} current={props.current} onClick={props.onOpen}>
      <span class="credit-rail-tile">
        <CreditIcon />
      </span>
      <Show when={balance() !== undefined}>
        <span class="window-rail-credits-count" data-empty={(balance() ?? 0) <= 0 ? "" : undefined} aria-hidden="true">
          {amount(balance() ?? 0)}
        </span>
      </Show>
    </RailButton>
  );
}

function MediaCreditsButton(props: { row: MediaCreditsRailRow; onOpen: (button: HTMLElement) => void }) {
  const { t, format } = useText();
  const percent = () => mediaCreditsPercent(props.row);
  const label = () => {
    const credits = format.number(props.row.available);
    const quota = props.row.quota;
    return quota !== null
      ? t("app.rail.mediaCreditsQuota", { name: props.row.name, credits, quota: format.number(quota) })
      : t("app.rail.mediaCredits", { name: props.row.name, credits });
  };
  return (
    <RailButton
      label={label()}
      card={() => (
        <ul class="account-usage-providers" aria-label={props.row.name}>
          <li class="account-usage-provider">
            <ProviderLogo provider={props.row.provider} class="account-usage-provider-logo" />
            <Show
              when={props.row.quota !== null}
              fallback={
                <>
                  <span class="account-usage-provider-copy">
                    <strong class="account-usage-provider-name">{props.row.name}</strong>
                    <span class="account-usage-provider-meta">{t("app.rail.mediaCreditsMeta")}</span>
                  </span>
                  <strong class="account-usage-provider-remaining">{format.number(props.row.available)}</strong>
                </>
              }
            >
              <strong class="account-usage-provider-name">{props.row.name}</strong>
              <AccountUsageWindowList
                windows={[
                  {
                    label: t("app.rail.mediaCreditsWindow", {
                      credits: format.number(props.row.available),
                      quota: format.number(props.row.quota ?? 0),
                    }),
                    remainingPercent: percent(),
                    tone: usageTone(percent()),
                    durationMins: null,
                    resetsAt: null,
                    resetsAtLabel: null,
                  },
                ]}
                now={Date.now()}
              />
            </Show>
          </li>
        </ul>
      )}
      class="window-rail-credits"
      onClick={props.onOpen}
    >
      <ProviderLogo provider={props.row.provider} class="window-rail-credits-logo" />
      <span class="window-rail-credits-count" data-usage-tone={mediaCreditsTone(props.row)} aria-hidden="true">
        {format.compact(props.row.available)}
      </span>
      <Show when={props.row.number}>
        {(number) => (
          <span class="window-rail-credits-badge" aria-hidden="true">
            {number()}
          </span>
        )}
      </Show>
    </RailButton>
  );
}

export type PageRailPage =
  | "agents"
  | "workflows"
  | "tasks"
  | "schedule"
  | "usage"
  | "library"
  | "providers"
  | "crm"
  | "marketplace"
  | "credits"
  | "settings";

export const PAGE_RAIL_PINNABLE_PAGES = [
  "workflows",
  "tasks",
  "schedule",
  "usage",
  "library",
  "providers",
  "crm",
] as const satisfies readonly PageRailPage[];
export type PageRailPinnablePage = (typeof PAGE_RAIL_PINNABLE_PAGES)[number];

export interface PageRailProps {
  hidden: boolean;
  current: PageRailPage | null;
  pinned: readonly PageRailPinnablePage[];
  onPinChange: (page: PageRailPinnablePage, pinned: boolean) => void;
  usageRows: readonly AccountUsageProviderRow[];
  customAgentUsage?: readonly CustomAgentUsageRailRow[] | undefined;
  mediaCredits?: readonly MediaCreditsRailRow[] | undefined;
  onMediaCredits?: ((provider: MediaCreditsRailRow["provider"]) => void) | undefined;
  onAgents: () => void;
  onWorkflows?: (() => void) | undefined;
  onPreloadWorkflows?: (() => void) | undefined;
  onTasks?: ((button: HTMLElement) => void) | undefined;
  onSchedule?: ((button: HTMLElement) => void) | undefined;
  onUsage: (button: HTMLElement) => void;
  onRefreshUsage?: (() => void) | undefined;
  onLibrary?: ((button: HTMLElement) => void) | undefined;
  onProviders?: ((button: HTMLElement) => void) | undefined;
  onCrm?: ((button: HTMLElement) => void) | undefined;
  onCrmConnectors?: ((button: HTMLElement) => void) | undefined;
  onMarketplace?: (() => void) | undefined;
  onCredits?: (() => void) | undefined;
  creditBalance?: number | undefined;
  onSettings: (button: HTMLElement) => void;
  settingsNotice?: string | undefined;
  help: JSX.Element;
  server?: JSX.Element;
  logo?: { variant: AppLogoVariant; href?: string | undefined } | undefined;
}

interface RailPage {
  id: PageRailPinnablePage;
  label: string;
  icon: RailIconComponent;
  open: (button: HTMLElement) => void;
  preload?: (() => void) | undefined;
  menu?: readonly RailMenuItem[] | undefined;
}

function RailLogo(props: { variant: AppLogoVariant; href: string | undefined }) {
  const { t } = useText();
  return (
    <div class="window-rail-logo">
      <Show when={props.href} fallback={<AppLogo variant={props.variant} />}>
        {(href) => (
          <MotionTooltip content={t("app.rail.website")}>
            <a
              class="window-rail-logo-link"
              href={href()}
              target="_blank"
              rel="noopener"
              aria-label={t("app.rail.website")}
            >
              <AppLogo variant={props.variant} />
            </a>
          </MotionTooltip>
        )}
      </Show>
    </div>
  );
}

export function PageRail(props: PageRailProps) {
  const { t } = useText();
  const rings = createMemo((): UsageRing[] => {
    const rows = props.usageRows.filter((row) => row.reportsUsage && (row.windows.length > 0 || row.readFailed));
    const owner = (row: AccountUsageProviderRow) =>
      rows.find((other) => other.accountId === null && other.provider === row.sharedQuotaWith);
    return rows
      .filter((row) => !owner(row))
      .map((row) => ({ row, shared: rows.filter((other) => owner(other) === row) }));
  });
  const [ringSlots, setRingSlots] = createSignal(START_RING_PLACES);
  const ringLayout = createMemo(() => {
    if (rings().length <= ringSlots()) return { shown: rings(), more: [] };
    const all = providerRings(rings());
    if (all.length <= ringSlots()) return { shown: all, more: [] };
    const kept = new Set([...all].sort((a, b) => ringLeft(a) - ringLeft(b)).slice(0, ringSlots() - 1));
    return { shown: all.filter((ring) => kept.has(ring)), more: all.filter((ring) => !kept.has(ring)) };
  });
  let rail: HTMLElement | undefined;
  let pageGroup: HTMLElement | undefined;
  let railEnd: HTMLElement | undefined;
  let endGroup: HTMLElement | undefined;
  onSettled(() => {
    if (!rail || !pageGroup || !railEnd || !endGroup) return;
    const [nav, pagesBox, endBox, end] = [rail, pageGroup, railEnd, endGroup];
    const measure = () => {
      const button = end.lastElementChild;
      if (!(button instanceof HTMLElement) || nav.hidden) return;
      const slot = button.offsetHeight + Number.parseFloat(getComputedStyle(end).rowGap);
      const rendered = ringLayout().shown.length + (ringLayout().more.length > 0 ? 1 : 0);
      const endWithoutRings = endBox.offsetHeight - rendered * slot;
      const free =
        nav.getBoundingClientRect().bottom -
        Number.parseFloat(getComputedStyle(nav).paddingBlockEnd) -
        pagesBox.getBoundingClientRect().bottom -
        endWithoutRings -
        RAIL_MIN_FREE;
      setRingSlots(Math.max(1, Math.floor(free / slot)));
    };
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    for (const element of [nav, pagesBox, endBox]) observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  });
  const pages = createMemo((): RailPage[] => {
    const list: RailPage[] = [];
    const { onWorkflows, onTasks, onSchedule } = props;
    if (onWorkflows) {
      list.push({
        id: "workflows",
        label: t("app.rail.workflows"),
        icon: Waypoints,
        open: () => onWorkflows(),
        preload: props.onPreloadWorkflows,
      });
    }
    if (onTasks) {
      list.push({ id: "tasks", label: t("app.rail.tasks"), icon: StarbotTopicsIcon, open: onTasks });
    }
    if (onSchedule) {
      list.push({
        id: "schedule",
        label: t("app.rail.schedule"),
        icon: StarbotScheduleIcon,
        open: onSchedule,
      });
    }
    list.push({ id: "usage", label: t("app.rail.usage"), icon: StarbotUsageIcon, open: props.onUsage });
    const onLibrary = props.onLibrary;
    if (onLibrary) {
      list.push({ id: "library", label: t("app.rail.library"), icon: StarbotLibraryIcon, open: onLibrary });
    }
    const onProviders = props.onProviders;
    if (onProviders) {
      list.push({ id: "providers", label: t("app.rail.providers"), icon: StarbotProvidersIcon, open: onProviders });
    }
    const onCrm = props.onCrm;
    if (onCrm) {
      const onConnectors = props.onCrmConnectors;
      list.push({
        id: "crm",
        label: t("app.rail.crm"),
        icon: BriefcaseBusiness,
        open: onCrm,
        menu: onConnectors && [{ label: t("crm.connectors.title"), icon: Plug, open: onConnectors }],
      });
    }
    return list;
  });
  return (
    <nav
      class="window-rail"
      aria-label={t("app.rail.label")}
      hidden={props.hidden}
      ref={(element) => {
        rail = element;
      }}
    >
      <Show when={props.logo}>{(logo) => <RailLogo variant={logo().variant} href={logo().href} />}</Show>
      <div
        class="window-rail-group"
        ref={(element) => {
          pageGroup = element;
        }}
      >
        <RailButton label={t("app.rail.agents")} current={props.current === "agents"} onClick={props.onAgents}>
          <StarbotAgentsIcon aria-hidden="true" />
        </RailButton>
        <For each={pages()} keyed={(page) => page.id}>
          {(page) => (
            <RailButton
              label={page().label}
              current={props.current === page().id}
              menu={page().menu}
              onClick={page().open}
              onPreload={page().preload}
            >
              <Dynamic component={page().icon} aria-hidden="true" />
            </RailButton>
          )}
        </For>
        <RailButton
          label="随手问 · 闪念 (Shift + Space)"
          class="window-rail-quick-ask-btn"
          onClick={() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("starbot:open-quick-capture"));
            }
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.9"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
          </svg>
        </RailButton>
      </div>
      <div
        class="window-rail-end"
        ref={(element) => {
          railEnd = element;
        }}
      >
        <div
          class="window-rail-group"
          ref={(element) => {
            endGroup = element;
          }}
        >
          <For each={ringLayout().shown} keyed={(ring) => accountUsageRowKey(ring.row)}>
            {(ring) => (
              <UsageRings
                row={ring().row}
                shared={ring().shared}
                onOpen={props.onUsage}
                onRefresh={props.onRefreshUsage}
              />
            )}
          </For>
          <Show when={ringLayout().more.length > 0}>
            <MoreUsageRings rings={ringLayout().more} onOpen={props.onUsage} onRefresh={props.onRefreshUsage} />
          </Show>
          <For each={props.customAgentUsage ?? []} keyed={(row) => row.id}>
            {(row) => <CustomAgentUsageButton row={row()} onOpen={props.onUsage} />}
          </For>
          <For each={props.mediaCredits ?? []} keyed={(row) => row.key}>
            {(row) => <MediaCreditsButton row={row()} onOpen={() => props.onMediaCredits?.(row().provider)} />}
          </For>
          <Show when={props.onCredits}>
            {(onCredits) => (
              <CreditsRailButton
                balance={props.creditBalance}
                current={props.current === "credits"}
                onOpen={() => onCredits()()}
              />
            )}
          </Show>
          <Show when={props.onMarketplace}>
            {(onMarketplace) => (
              <RailButton
                label={t("app.rail.marketplace")}
                current={props.current === "marketplace"}
                onClick={() => onMarketplace()()}
              >
                <StarbotMarketplaceIcon aria-hidden="true" />
              </RailButton>
            )}
          </Show>
          {props.help}
          <RailButton
            label={
              props.settingsNotice
                ? t("app.rail.settingsNotice", { notice: props.settingsNotice })
                : t("app.rail.settings")
            }
            current={props.current === "settings"}
            onClick={props.onSettings}
          >
            <StarbotSettingsIcon aria-hidden="true" />
            <Show when={props.settingsNotice}>
              <span class="window-rail-notice" aria-hidden="true" />
            </Show>
          </RailButton>
        </div>
        <div class="window-rail-server-slot">{props.server}</div>
      </div>
    </nav>
  );
}
