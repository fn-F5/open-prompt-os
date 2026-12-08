import { DEFAULT_PRICING_PLANS } from "@open-prompt-os/contracts";
import { Button } from "@open-prompt-os/ui-web";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronDown,
  CreditCard,
  Menu,
  MessageSquarePlus,
  Moon,
  Puzzle,
  Sun,
  User,
  X,
} from "lucide-react";
import * as React from "react";
import { Link, useLocation } from "react-router";
import { useAuthSession } from "../../hooks/use-auth-session.js";
import { trackAnalyticsEvent } from "../../lib/analytics-events.js";
import { orpcClient } from "../../lib/orpc.js";
import { queryKeys } from "../../lib/query-client.js";
import { safeGetItem, safeSetItem } from "../../lib/storage.js";
import { openAuthDialog } from "../../state/auth-dialog-store.js";
import { openFeedbackDialog } from "../../state/feedback-dialog-store.js";
import { BrandLogo } from "../brand/brand-logo.js";

const THEME_STORAGE_KEY = "open-prompt-os:theme";
const EXT_BANNER_DISMISSED_KEY = "open-prompt-os:ext-banner-dismissed";
export const CHROME_EXTENSION_URL =
  "https://chromewebstore.google.com/detail/oeliniiaianfhopngfmiappgnneaimio";

function ChromeExtensionBanner({
  surface,
}: { readonly surface: "marketing_navbar" | "app_navbar" }) {
  const [dismissed, setDismissed] = React.useState(() => {
    return safeGetItem(EXT_BANNER_DISMISSED_KEY) === "1";
  });

  if (dismissed) return null;

  return (
    <section
      aria-label="Chrome Extension announcement"
      className="w-full bg-[var(--accent-subtle-bg)] border-b border-[var(--separator-subtle)]"
    >
      <div className="mx-auto max-w-[1360px] pl-3 pr-9 sm:px-10 py-1.5 flex items-center justify-center gap-2 text-xs sm:text-[13px] relative">
        <a
          href={CHROME_EXTENSION_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-analytics-tracked="true"
          onClick={() =>
            trackAnalyticsEvent("navigation:nav_link_click", {
              link_name: "chrome_extension",
              target_path: CHROME_EXTENSION_URL,
              nav_surface: surface,
            })
          }
          className="inline-flex items-center gap-1.5 sm:gap-2 text-[var(--text-primary)] hover:text-[var(--accent-text)] transition-colors focus-ring rounded-lg px-1.5 py-0.5 min-w-0"
        >
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-[var(--accent-primary)] text-white shrink-0">
            <Puzzle className="w-3 h-3" aria-hidden="true" />
            <span>New</span>
          </span>
          <span className="sm:hidden font-medium truncate">Chrome Extension is live</span>
          <span className="hidden sm:inline font-medium">
            Chrome Extension is live — get prompts from YouTube &amp; AI chats in 1 click
          </span>
          <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-text)] whitespace-nowrap shrink-0 underline underline-offset-2">
            <span>Add to Chrome</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </a>
        <button
          type="button"
          aria-label="Dismiss Chrome Extension banner"
          onClick={() => {
            setDismissed(true);
            safeSetItem(EXT_BANNER_DISMISSED_KEY, "1");
          }}
          className="absolute right-2 sm:right-5 inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors focus-ring cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

function getSystemTheme(): "dark" | "light" {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: light)").matches
  ) {
    return "light";
  }
  return "dark";
}

function useThemeMode() {
  const [userOverride, setUserOverride] = React.useState<"dark" | "light" | null>(() => {
    const saved = safeGetItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : null;
  });

  const [systemTheme, setSystemTheme] = React.useState<"dark" | "light">(() => getSystemTheme());
  const theme = userOverride ?? systemTheme;

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(prefers-color-scheme: light)");
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? "light" : "dark");
    };
    mql.addEventListener?.("change", handleChange);
    return () => {
      mql.removeEventListener?.("change", handleChange);
    };
  }, []);

  React.useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", theme);
      const themeColorMeta = document.querySelector('meta[name="theme-color"]');
      if (themeColorMeta) {
        themeColorMeta.setAttribute("content", theme === "light" ? "#F2F5FA" : "#0F0F11");
      }
    }
  }, [theme]);

  const selectTheme = React.useCallback((next: "dark" | "light") => {
    setUserOverride(next);
    safeSetItem(THEME_STORAGE_KEY, next);
  }, []);

  const toggleTheme = React.useCallback(() => {
    selectTheme(theme === "dark" ? "light" : "dark");
  }, [theme, selectTheme]);

  return { theme, toggleTheme, selectTheme };
}

function ThemeToggle({
  theme,
  onToggle,
}: {
  readonly theme: "dark" | "light";
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-analytics-tracked="true"
      onClick={() => {
        trackAnalyticsEvent("navigation:theme_toggle_click", {
          next_theme: theme === "dark" ? "light" : "dark",
        });
        onToggle();
      }}
      aria-label={`Theme is ${theme}. Switch to ${theme === "dark" ? "light" : "dark"} theme`}
      title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
      className="inline-flex items-center justify-center w-9 h-9 min-w-[38px] min-h-[38px] shrink-0 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--separator-subtle)] hover:border-[var(--separator-strong)] transition-colors focus-ring cursor-pointer"
    >
      {theme === "dark" ? (
        <Moon className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
      ) : (
        <Sun className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
      )}
    </button>
  );
}

export function MarketingNavbar() {
  const location = useLocation();
  const { theme, toggleTheme } = useThemeMode();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const navLinks = [
    { to: "/", label: "Video/Image to Prompt" },
    { to: "/compile", label: "Prompt Generator" },
    { to: "/improve", label: "Fix My Prompt" },
    { to: "/templates", label: "Templates" },
    { to: "/pricing", label: "Pricing" },
  ];

  return (
    <>
      <ChromeExtensionBanner surface="marketing_navbar" />
      <header className="sticky top-0 z-40 w-full glass-surface rounded-none border-t-0 border-x-0">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-5 xl:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 xl:gap-5 min-w-0">
            <Link
              to="/"
              data-analytics-tracked="true"
              onClick={() =>
                trackAnalyticsEvent("navigation:brand_logo_click", {
                  target_path: "/",
                  nav_surface: "marketing_navbar",
                })
              }
              className="inline-flex items-center gap-2 xl:gap-3 font-bold tracking-tight text-sm sm:text-base xl:text-lg whitespace-nowrap shrink-0 focus-ring rounded-xl py-1"
            >
              <BrandLogo className="w-8 h-8 xl:w-9 xl:h-9 shrink-0 shadow-sm" />
              <span>Open Prompt OS</span>
            </Link>

            <nav
              aria-label="Primary marketing navigation"
              className="hidden lg:flex items-center gap-0.5 xl:gap-1.5 min-w-0"
            >
              {navLinks.map((item) => {
                const isActive =
                  item.to === "/"
                    ? location.pathname === "/" || location.pathname === "/video-to-prompt"
                    : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={isActive ? "page" : undefined}
                    data-analytics-tracked="true"
                    onClick={() =>
                      trackAnalyticsEvent("navigation:nav_link_click", {
                        link_name: item.label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
                        target_path: item.to,
                        nav_surface: "marketing_navbar",
                        is_authenticated: false,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-1.5 xl:px-2.5 py-1.5 rounded-xl text-xs xl:text-sm whitespace-nowrap shrink-0 transition-all focus-ring ${
                      isActive
                        ? "bg-[var(--accent-subtle-bg)] text-[var(--text-primary)] font-semibold border border-[var(--separator-strong)] shadow-sm"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] font-medium border border-transparent"
                    }`}
                  >
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full bg-[var(--accent-primary)]"
                      />
                    ) : null}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 xl:gap-3 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              aria-label="Send feedback or feature request"
              title="Feedback & Feature Requests"
              className="whitespace-nowrap shrink-0 px-2 xl:px-3"
              data-analytics-tracked="true"
              onClick={() => {
                trackAnalyticsEvent("feedback:open_button_click", {
                  source: "navbar",
                  feedback_kind: "feature_request",
                });
                openFeedbackDialog({ defaultKind: "feature_request", source: "navbar" });
              }}
            >
              <MessageSquarePlus className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="hidden xl:inline">Feedback</span>
            </Button>

            <ThemeToggle theme={theme} onToggle={toggleTheme} />

            <Button
              variant="ghost"
              size="sm"
              className="whitespace-nowrap shrink-0"
              data-analytics-tracked="true"
              onClick={() => {
                trackAnalyticsEvent("auth:sign_in_button_click", {
                  source: "navbar",
                  auth_mode: "signin",
                });
                openAuthDialog({ reason: "navbar_signin", mode: "signin" });
              }}
            >
              Sign In
            </Button>
            <Button
              variant="solid"
              size="sm"
              className="whitespace-nowrap shrink-0"
              data-analytics-tracked="true"
              onClick={() => {
                trackAnalyticsEvent("auth:get_started_button_click", {
                  source: "navbar",
                  auth_mode: "signup",
                });
                openAuthDialog({ reason: "navbar_signin", mode: "signup" });
              }}
            >
              Get Started
            </Button>
          </div>

          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
            <Button
              variant="icon"
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileOpen}
              data-analytics-tracked="true"
              onClick={() => {
                trackAnalyticsEvent("navigation:mobile_menu_click", {
                  menu_state: mobileOpen ? "close" : "open",
                  nav_surface: "marketing_navbar",
                });
                setMobileOpen((o) => !o);
              }}
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </Button>
          </div>
        </div>

        {mobileOpen ? (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden border-t border-[var(--separator-subtle)] bg-[var(--surface-1)] px-4 py-5 space-y-2"
          >
            {navLinks.map((item) => {
              const isActive = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 px-4 py-3 rounded-xl text-base ${
                    isActive
                      ? "bg-[var(--accent-subtle-bg)] text-[var(--text-primary)] font-semibold border border-[var(--separator-strong)]"
                      : "text-[var(--text-secondary)] font-medium"
                  }`}
                >
                  {isActive ? (
                    <span
                      className="w-2 h-2 rounded-full bg-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <div className="pt-3 flex flex-col gap-2.5 border-t border-[var(--separator-subtle)]">
              <Button
                variant="ghost"
                onClick={() => {
                  setMobileOpen(false);
                  openFeedbackDialog({ defaultKind: "feature_request", source: "navbar" });
                }}
              >
                <MessageSquarePlus
                  className="w-4 h-4 text-[var(--accent-text)]"
                  aria-hidden="true"
                />
                <span>Feedback &amp; Feature Requests</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setMobileOpen(false);
                  openAuthDialog({ reason: "navbar_signin", mode: "signin" });
                }}
              >
                Sign In
              </Button>
              <Button
                variant="solid"
                onClick={() => {
                  setMobileOpen(false);
                  openAuthDialog({ reason: "navbar_signin", mode: "signup" });
                }}
              >
                Get Started
              </Button>
            </div>
          </nav>
        ) : null}
      </header>
    </>
  );
}

export function AppNavbar() {
  const location = useLocation();
  const { user } = useAuthSession();
  const { theme, toggleTheme } = useThemeMode();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const profileMenuRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileMenuOpen]);

  const billingQuery = useQuery({
    queryKey: queryKeys.billing.status(),
    queryFn: () => orpcClient.billing.status(),
  });

  const navLinks = [
    { to: "/", label: "Video/Image to Prompt" },
    { to: "/compile", label: "Prompt Generator" },
    { to: "/improve", label: "Fix My Prompt" },
    { to: "/library", label: "Library" },
    { to: "/templates", label: "Templates" },
  ];

  const isSettingsActive = location.pathname.startsWith("/settings");
  const isPricingActive = location.pathname === "/pricing";

  const defaultFreeLimit =
    DEFAULT_PRICING_PLANS.find((plan) => plan.id === "free")?.dailyPromptLimit ?? 20;
  const limit = billingQuery.data?.dailyLimit ?? defaultFreeLimit;
  const remaining = billingQuery.data?.remainingDailyPrompts ?? limit;

  return (
    <>
      <ChromeExtensionBanner surface="app_navbar" />
      <header className="sticky top-0 z-40 w-full glass-surface rounded-none border-t-0 border-x-0">
        <div className="mx-auto max-w-[1360px] px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 xl:gap-4 min-w-0">
            <Link
              to="/"
              data-analytics-tracked="true"
              onClick={() =>
                trackAnalyticsEvent("navigation:brand_logo_click", {
                  target_path: "/",
                  nav_surface: "app_navbar",
                })
              }
              className="inline-flex items-center gap-2.5 font-bold tracking-tight text-base sm:text-lg whitespace-nowrap shrink-0 focus-ring rounded-xl py-1"
            >
              <BrandLogo className="w-9 h-9 shrink-0 shadow-sm" />
              <span>Open Prompt OS</span>
            </Link>

            <nav
              aria-label="Workspace navigation"
              className="hidden lg:flex items-center gap-0.5 xl:gap-1.5 min-w-0"
            >
              {navLinks.map((item) => {
                const isActive =
                  item.to === "/"
                    ? location.pathname === "/" || location.pathname === "/video-to-prompt"
                    : location.pathname === item.to || location.pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={isActive ? "page" : undefined}
                    data-analytics-tracked="true"
                    onClick={() =>
                      trackAnalyticsEvent("navigation:nav_link_click", {
                        link_name: item.label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
                        target_path: item.to,
                        nav_surface: "marketing_navbar",
                        is_authenticated: false,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 rounded-xl text-xs xl:text-sm whitespace-nowrap shrink-0 transition-all focus-ring ${
                      isActive
                        ? "bg-[var(--accent-subtle-bg)] text-[var(--text-primary)] font-semibold border border-[var(--separator-strong)] shadow-sm"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] font-medium border border-transparent"
                    }`}
                  >
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full bg-[var(--accent-primary)]"
                      />
                    ) : null}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="hidden lg:flex items-center gap-2 xl:gap-2.5 shrink-0">
            <span
              aria-label="Daily prompt quota"
              className="hidden 2xl:inline-flex text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--separator-subtle)]"
            >
              {remaining}/{limit} runs left
            </span>

            <Button
              variant="ghost"
              size="sm"
              aria-label="Send feedback or feature request"
              className="whitespace-nowrap shrink-0"
              data-analytics-tracked="true"
              onClick={() => {
                trackAnalyticsEvent("feedback:open_button_click", {
                  source: "navbar",
                  feedback_kind: "feature_request",
                });
                openFeedbackDialog({ defaultKind: "feature_request", source: "navbar" });
              }}
            >
              <MessageSquarePlus className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="hidden xl:inline">Feedback</span>
            </Button>

            <ThemeToggle theme={theme} onToggle={toggleTheme} />

            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                aria-label={user?.name ?? "Operator"}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs xl:text-sm whitespace-nowrap shrink-0 transition-colors focus-ring cursor-pointer ${
                  isSettingsActive || isPricingActive || profileMenuOpen
                    ? "bg-[var(--accent-subtle-bg)] text-[var(--text-primary)] font-semibold border border-[var(--separator-strong)] shadow-sm"
                    : "bg-[var(--surface-2)] text-[var(--text-primary)] font-medium border border-[var(--separator-subtle)] hover:border-[var(--separator-strong)]"
                }`}
              >
                <User className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                <span className="max-w-[120px] xl:max-w-[150px] truncate">
                  {user?.name ?? "Operator"}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0 transition-transform duration-150 ${
                    profileMenuOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {profileMenuOpen ? (
                <div
                  role="menu"
                  aria-label="User profile menu"
                  className="absolute right-0 mt-2 w-48 rounded-xl bg-[var(--surface-1)] border border-[var(--separator-strong)] shadow-lg py-1.5 z-50"
                >
                  <Link
                    to="/settings/profile"
                    role="menuitem"
                    aria-current={isSettingsActive ? "page" : undefined}
                    data-analytics-tracked="true"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      trackAnalyticsEvent("navigation:nav_link_click", {
                        link_name: "settings_profile",
                        target_path: "/settings/profile",
                        nav_surface: "app_navbar",
                        is_authenticated: true,
                      });
                    }}
                    className={`flex items-center gap-2.5 px-3.5 py-2 text-sm transition-colors focus-ring ${
                      isSettingsActive
                        ? "bg-[var(--accent-subtle-bg)] text-[var(--text-primary)] font-semibold"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] font-medium"
                    }`}
                  >
                    <User
                      className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Profile</span>
                  </Link>
                  <Link
                    to="/pricing"
                    role="menuitem"
                    aria-current={isPricingActive ? "page" : undefined}
                    data-analytics-tracked="true"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      trackAnalyticsEvent("navigation:nav_link_click", {
                        link_name: "pricing",
                        target_path: "/pricing",
                        nav_surface: "app_navbar",
                        is_authenticated: true,
                      });
                    }}
                    className={`flex items-center gap-2.5 px-3.5 py-2 text-sm transition-colors focus-ring ${
                      isPricingActive
                        ? "bg-[var(--accent-subtle-bg)] text-[var(--text-primary)] font-semibold"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] font-medium"
                    }`}
                  >
                    <CreditCard
                      className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Plans &amp; Pricing</span>
                  </Link>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
            <Button
              variant="icon"
              aria-label={mobileOpen ? "Close workspace menu" : "Open workspace menu"}
              aria-expanded={mobileOpen}
              data-analytics-tracked="true"
              onClick={() => {
                trackAnalyticsEvent("navigation:mobile_menu_click", {
                  menu_state: mobileOpen ? "close" : "open",
                  nav_surface: "app_navbar",
                });
                setMobileOpen((o) => !o);
              }}
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </Button>
          </div>
        </div>

        {mobileOpen ? (
          <nav
            aria-label="Mobile workspace navigation"
            className="lg:hidden border-t border-[var(--separator-subtle)] bg-[var(--surface-1)] px-4 py-5 space-y-2"
          >
            {navLinks.map((item) => {
              const isActive = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 px-4 py-3 rounded-xl text-base ${
                    isActive
                      ? "bg-[var(--accent-subtle-bg)] text-[var(--text-primary)] font-semibold border border-[var(--separator-strong)]"
                      : "text-[var(--text-secondary)] font-medium"
                  }`}
                >
                  {isActive ? (
                    <span
                      className="w-2 h-2 rounded-full bg-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <div className="pt-3 border-t border-[var(--separator-subtle)] space-y-2.5">
              <Button
                variant="ghost"
                className="w-full justify-start"
                onClick={() => {
                  setMobileOpen(false);
                  openFeedbackDialog({ defaultKind: "feature_request", source: "navbar" });
                }}
              >
                <MessageSquarePlus
                  className="w-4 h-4 text-[var(--accent-text)]"
                  aria-hidden="true"
                />
                <span>Feedback &amp; Feature Requests</span>
              </Button>
              <Link
                to="/pricing"
                aria-current={isPricingActive ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] focus-ring"
              >
                <CreditCard
                  className="w-4 h-4 text-[var(--accent-text)] shrink-0"
                  aria-hidden="true"
                />
                <span>Plans &amp; Pricing</span>
              </Link>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-[var(--text-secondary)] tabular-nums">
                  {remaining}/{limit} runs left
                </span>
                <Link
                  to="/settings/profile"
                  aria-current={isSettingsActive ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-medium bg-[var(--surface-2)] text-[var(--text-primary)] border border-[var(--separator-subtle)] hover:border-[var(--separator-strong)] focus-ring max-w-[180px]"
                >
                  <User className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  <span className="truncate">{user?.name ?? "Operator"}</span>
                </Link>
              </div>
            </div>
          </nav>
        ) : null}
      </header>
    </>
  );
}
