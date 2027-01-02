// The only file that uses Bootstrap's JavaScript. It comes from a CDN on the
// web, so it may be missing. The app works without the tooltips.

interface Tooltip {
  show(): void;
  dispose(): void;
  setContent(content: Record<string, string>): void;
}

interface TooltipOptions {
  title?: string;
  trigger: string;
  placement: string;
  container?: string;
  delay?: { show: number; hide: number };
}

export interface Modal {
  show(): void;
  hide(): void;
}

interface Bootstrap {
  Tooltip: {
    new (el: Element, options: TooltipOptions): Tooltip;
    getInstance(el: Element): Tooltip | null;
  };
  Modal: new (el: Element) => Modal;
  Offcanvas: { getInstance(el: Element): { hide(): void } | null };
}

const bootstrap = () => (window as { bootstrap?: Bootstrap }).bootstrap;

// Shows the element's title as a tooltip: on a tap in touch mode, and otherwise
// on hover (after `showDelay` ms) or focus.
export function addTooltip(el: Element, showDelay = 0): void {
  const Tooltip = bootstrap()?.Tooltip;
  if (!Tooltip) return;
  const touch = document.body.classList.contains("touch-mode");
  new Tooltip(el, {
    trigger: touch ? "click" : "hover focus",
    placement: "right",
    container: "body", // avoid clipping inside the offcanvas
    delay: { show: touch ? 0 : showDelay, hide: 0 },
  });
}

// Bootstrap moves an element's title into its tooltip, so the text must then be
// changed through the tooltip. An element without one gets a plain title.
export function setTooltipText(el: Element, text: string): void {
  const tooltip = bootstrap()?.Tooltip?.getInstance(el);
  if (tooltip) {
    tooltip.setContent({ ".tooltip-inner": text });
  } else {
    el.setAttribute("title", text);
  }
}

// Shows a short message beside the element for a moment.
export function showNotice(el: Element, message: string): void {
  const Tooltip = bootstrap()?.Tooltip;
  if (!Tooltip) return;
  const tip = new Tooltip(el, { title: message, trigger: "manual", placement: "left" });
  tip.show();
  setTimeout(() => tip.dispose(), 2500);
}

// Throws without Bootstrap, because a modal can't work without it.
export function createModal(el: Element): Modal {
  const Modal = bootstrap()?.Modal;
  if (!Modal) throw new Error("Bootstrap is missing");
  return new Modal(el);
}

export function hideSideMenu(el: Element): void {
  bootstrap()?.Offcanvas?.getInstance(el)?.hide();
}
