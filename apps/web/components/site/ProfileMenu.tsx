"use client";

import { unsentGuard } from "@/components/ui/unsentGuard";
import Image from "next/image";
import Link from "@/components/ui/Link";
import { usePathname } from "next/navigation";
import { useState, useRef, useEffect, useId, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { logoutAction } from "@/app/actions/auth";
import { AUTHORIZATION_PREVIEW_STOP_PATH } from "@/lib/authorization-preview-constants";
import { OUTBOUND_EVENT, outboundHost, umamiEvent } from "@/lib/analytics";
import type { PostAdminLink } from "@/lib/postAdminLinks";
import type { Locale } from "@vtk/i18n";
import dynamic from "next/dynamic";

// Pas geladen wanneer iemand het venster opent. Dit menu staat in de header van
// elke pagina, en het venster trok met `getDictionary` beide woordenboeken mee
// in de bundel van elke pagina.
const FeedbackDialog = dynamic(() => import("./FeedbackDialog").then((m) => m.FeedbackDialog), {
  ssr: false,
});

export function ProfileMenu({
  name,
  email,
  avatarUrl = null,
  isAdmin,
  tools,
  canReserveGrocomeet,
  grocomeetNeedsAttention = false,
  labels,
  base,
  locale,
  variant = "default",
  previewActive = false,
}: {
  name: string;
  /** Gaat mee naar het feedbackformulier van Dopl, dat er anders om vraagt. */
  email: string;
  /** Profielfoto (`publicUrl(user.avatarKey)`); zonder foto blijft de initiaal staan. */
  avatarUrl?: string | null;
  isAdmin: boolean;
  /** Beheerschermen van een post op een andere site; leeg voor wie er geen heeft. */
  tools: PostAdminLink[];
  /** Postverantwoordelijken en Groep 5 bestellen hier hun broodje voor de GM. */
  canReserveGrocomeet: boolean;
  /** Een reservatie werd ongeldig; er moet opnieuw gekozen worden. */
  grocomeetNeedsAttention?: boolean;
  labels: {
    myAccount: string;
    admin: string;
    grocomeet: string;
    grocomeetAttention: string;
    feedback: string;
    logout: string;
  };
  base: string;
  locale: Locale;
  variant?: "default" | "editorial";
  /** Loopt er een authorisatievoorbeeld? Dan logt de knop uit via de stoproute. */
  previewActive?: boolean;
}) {
  const pathname = usePathname() ?? "/";
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Navigeren sluit het menu: anders blijft het paneel over de nieuwe pagina
  // hangen (bv. klikken op Admin).
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setOpen(false);
  }

  function cancelClose() {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function closeMenu() {
    cancelClose();
    setOpen(false);
  }

  function focusItem(target: "first" | "last" | number) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    );
    if (items.length === 0) return;
    const index =
      target === "first"
        ? 0
        : target === "last"
          ? items.length - 1
          : (target + items.length) % items.length;
    items[index]?.focus();
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      cancelClose();
      setOpen(true);
      requestAnimationFrame(() => focusItem("first"));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      cancelClose();
      setOpen(true);
      requestAnimationFrame(() => focusItem("last"));
    }
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    );
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      triggerRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      closeMenu();
      return;
    }
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusItem(currentIndex < 0 ? 0 : currentIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusItem(currentIndex < 0 ? items.length - 1 : currentIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusItem("first");
    } else if (event.key === "End") {
      event.preventDefault();
      focusItem("last");
    }
  }

  function hoverOpen() {
    cancelClose();
    setOpen(true);
  }

  // Small delay so moving the cursor across the gap to the menu does not close it.
  function hoverClose() {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  }

  useEffect(() => {
    if (!open) return;
    function onDocPointer(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      const hadFocusInside = ref.current?.contains(document.activeElement);
      setOpen(false);
      if (hadFocusInside) {
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onDocPointer);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDocPointer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Clean up a pending hover-close timer on unmount.
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const editorial = variant === "editorial";
  const initial = name.slice(0, 1).toUpperCase();

  const triggerClass = editorial
    ? "profile-menu-trigger"
    : "flex items-center gap-2 rounded-full border border-vtk-blue/15 bg-white px-2 py-1.5 text-sm text-vtk-blue shadow-sm transition hover:border-vtk-blue/25 hover:bg-vtk-blue-soft/60";

  const menuClass = editorial
    ? "profile-menu"
    : "absolute right-0 z-50 mt-2 w-52 rounded-xl border border-vtk-blue/10 bg-white py-1 text-zinc-800 shadow-[0_12px_40px_-8px_rgba(26,31,74,0.18)] ring-1 ring-black/[0.03]";

  const itemClass = editorial ? "profile-menu-item" : "block px-4 py-2.5 text-sm hover:bg-vtk-blue-soft";

  // In de header hangt het paneel altijd in de DOM en regelt de CSS het openen,
  // zodat het net als de navigatiepanelen kan in- en uitfaden. `visibility:
  // hidden` houdt het dicht ook uit de tabvolgorde en de screenreader.
  const openAttr = editorial && open ? "" : undefined;

  return (
    <div
      className={editorial ? "profile-shell" : "relative"}
      data-open={openAttr}
      ref={ref}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") hoverOpen();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") hoverClose();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) closeMenu();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          const fromKeyboard = event.detail === 0;
          setOpen((v) => {
            const next = !v;
            if (next && fromKeyboard) {
              requestAnimationFrame(() => focusItem("first"));
            }
            return next;
          });
        }}
        onKeyDown={handleTriggerKeyDown}
        className={triggerClass}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={editorial ? name : undefined}
        title={editorial ? name : undefined}
      >
        {editorial ? (
          avatarUrl ? (
            // De knop is 38px; 76 houdt de foto scherp op een retinascherm.
            <Image src={avatarUrl} alt="" width={76} height={76} className="profile-menu-avatar" />
          ) : (
            initial
          )
        ) : (
          <>
            <span className="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-vtk-yellow text-sm font-bold text-vtk-blue shadow-inner">
              {avatarUrl ? (
                <Image src={avatarUrl} alt="" width={64} height={64} className="h-full w-full object-cover" />
              ) : (
                initial
              )}
            </span>
            <span className="hidden max-w-[120px] truncate font-medium sm:inline">{name}</span>
          </>
        )}
      </button>
      {(editorial || open) && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          tabIndex={-1}
          aria-label={name}
          className={menuClass}
          data-open={openAttr}
          onKeyDown={handleMenuKeyDown}
        >
          <Link href={`${base}/account`} className={itemClass} role="menuitem" tabIndex={-1} onClick={closeMenu}>
            {labels.myAccount}
          </Link>
          {isAdmin && (
            <Link href={`${base}/admin`} className={itemClass} role="menuitem" tabIndex={-1} onClick={closeMenu}>
              {labels.admin}
            </Link>
          )}
          {/* De beheerschermen die elders wonen, meteen na /admin: ze horen bij
              hetzelfde "waar beheer ik mijn post". Ze openen in een nieuw tabblad,
              zoals elke externe bestemming in de header. */}
          {tools.map((tool) => (
            <a
              key={tool.key}
              href={tool.href}
              target="_blank"
              rel="noreferrer noopener"
              className={itemClass}
              role="menuitem"
              tabIndex={-1}
              onClick={closeMenu}
              {...umamiEvent(OUTBOUND_EVENT, {
                bestemming: outboundHost(tool.href),
                vanaf: "account",
              })}
            >
              {tool.label}
            </a>
          ))}
          {canReserveGrocomeet && (
            <Link href={`${base}/grocomeet`} className={itemClass} role="menuitem" tabIndex={-1} onClick={closeMenu}>
              {labels.grocomeet}
              {grocomeetNeedsAttention && (
                <>
                  {/* Een stip alleen zegt niets tegen een screenreader. */}
                  <span
                    aria-hidden="true"
                    className="ml-2 inline-block h-2 w-2 rounded-full bg-vtk-yellow align-middle"
                  />
                  <span className="sr-only">({labels.grocomeetAttention})</span>
                </>
              )}
            </Link>
          )}
          {/* Feedback over de site zelf hangt hier en niet in de navigatie: het
              gaat over jouw ervaring op de pagina waar je nét stond, en dat is
              hetzelfde menu waar je je eigen account beheert. Het paneel zelf
              staat buiten dit menu (zie onder). */}
          <button
            type="button"
            className={`${itemClass} text-left`}
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              setFeedbackOpen(true);
              setOpen(false);
            }}
          >
            {labels.feedback}
          </button>
          {previewActive ? (
            // Een gewone POST en geen server action: die laatste blokkeert
            // proxy.ts tijdens een voorbeeld, en dan crashte de pagina.
            <form action={AUTHORIZATION_PREVIEW_STOP_PATH} method="post">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="logout" value="1" />
              <button type="submit" className={`${itemClass} text-left`} role="menuitem" tabIndex={-1}>
                {labels.logout}
              </button>
            </form>
          ) : (
            <form action={unsentGuard.form(logoutAction)}>
              <button type="submit" className={`${itemClass} text-left`} role="menuitem" tabIndex={-1}>
                {labels.logout}
              </button>
            </form>
          )}
        </div>
      )}
      {/* Buiten het menu: de modal moet blijven staan wanneer het menu sluit,
          en bij de niet-editorial variant verdwijnt dat menu uit de DOM. */}
      {feedbackOpen ? (
        <FeedbackDialog
          locale={locale}
          name={name}
          email={email}
          onClose={() => {
            setFeedbackOpen(false);
            requestAnimationFrame(() => triggerRef.current?.focus());
          }}
        />
      ) : null}
    </div>
  );
}
