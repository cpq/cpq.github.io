import { h, html, useSignal } from "./bundle.js";
import { ICONS } from "./icons.js";
export const Icon = ({ name, css, classes, ...rest}) => html`
  <svg viewBox="0 0 32 32" ...${rest} class=${classes}
  style="fill:none; stroke: currentColor; stroke-linecap: round; stroke-width: 2px;
  stroke-linejoin: round; width:1rem; height:1rem; ${css ?? ''}"
  dangerouslySetInnerHTML=${{ __html: ICONS[name] }} />`;

// Link to another site
export const Link = ({ href, classes = "text-link hover:underline", children, ...rest }) => html`<a
  href=${href}
  target="_blank"
  rel="noreferrer"
  class=${classes}
  ...${rest}
>${children}<//>`;

// Vertical lines at the left of a row in a tree
export const Indent = ({ level }) => html`<div class="flex-none self-stretch flex -mr-1.5">
  ${Array.from({ length: level }, () => html`<span class="ml-[6px] w-[10px] border-l border-edge/60" />`)}
<//>`;

// Mark of a folder in a tree
export const Caret = ({ isOpen }) => html`<${Icon}
  name="chevron-right"
  classes="text-muted transition-transform ${isOpen ? "rotate-90" : ""}"
  css="flex:none; width:12px; height:0.6rem; stroke-width:4px"
/>`;

export const Input = ({ classes, height = "h-6", ...rest }) => html`<input type="text" ...${rest}
  class="input block bg-field ring-1 ring-inset ring-edge outline outline-transparent text-ink placeholder:text-muted
    px-2 rounded ${height} disabled:text-muted ${classes}" />`;

// A field at the end of a list, to add an item. classes: padding, same as of the items.
// onadd(text) is called on Enter, it returns an error message if the text is wrong
export function AddField({ classes, placeholder, label, onadd }) {
  const sigError = useSignal(null);
  const onkeydown = (ev) => {
    if (ev.key !== "Enter" && ev.key !== "Escape") return;
    const text = ev.target.value.trim();
    sigError.value = ev.key === "Enter" && text ? onadd(text) : null;
    if (!sigError.value) ev.target.value = "";
  };
  return html`<div>
    <label class="flex items-center gap-1.5 h-[22px] ${classes} cursor-text focus-within:bg-selected">
      <input
        type="text"
        class="flex-1 min-w-0 bg-transparent outline-none placeholder:text-faint"
        placeholder=${placeholder}
        aria-label=${label}
        spellcheck="false"
        oninput=${() => (sigError.value = null)}
        onkeydown=${onkeydown}
      />
    <//>
    ${sigError.value && html`<div class="${classes} text-xs text-red-400">${sigError.value}<//>`}
  <//>`;
}

const TOOLTIP = `z-20 px-2.5 py-1 rounded-md bg-neutral-300 shadow-lg shadow-black/40
  text-xs font-medium text-neutral-800 whitespace-nowrap pointer-events-none`;

// A button for an item of a list, which must have the "group" class. When the mouse is not over the
// item, the button is hidden, or dimmed if isAlwaysShown is set. title: text of the tooltip. It has a
// fixed position, because a list that scrolls would cut it off. The item can have its own title, the
// empty one here hides it
export function ItemButton({ icon, title, label, onclick, isAlwaysShown }) {
  const sigPlace = useSignal(null); // Position of the tooltip, null if it is hidden
  const onmouseenter = ({ currentTarget }) => {
    const { top, right } = currentTarget.getBoundingClientRect();
    sigPlace.value = `bottom:${window.innerHeight - top + 8}px; right:${window.innerWidth - right - 8}px`;
  };
  return html`<button
    type="button"
    class="flex-none ${isAlwaysShown
      ? "text-faint group-hover:text-ink"
      : "text-muted hover:text-ink opacity-0 group-hover:opacity-100 focus:opacity-100"}"
    title=""
    aria-label=${label}
    onmouseenter=${onmouseenter}
    onmouseleave=${() => (sigPlace.value = null)}
    onclick=${(ev) => {
      ev.stopPropagation(); // It is not a click on the item
      onclick();
    }}
  >
    <${Icon} name=${icon} css="width:0.8rem; height:0.8rem" />
    ${sigPlace.value && html`<span role="tooltip" class=${TOOLTIP} style="position:fixed; ${sigPlace.value}">
      <span class="absolute h-2 w-2 rotate-45 bg-neutral-300" style="bottom:-4px; right:10px" />
      ${title}
    <//>`}
  <//>`;
}

export const DeleteButton = (props) => html`<${ItemButton} icon="trash" title="Delete" ...${props} />`;

// Select arrow. The browser's own arrow sticks to the right edge and can't be moved
const ARROW = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23cccccc' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 4.5 6 8l3.5-3.5'/%3E%3C/svg%3E")`;

// An option with an empty value is a placeholder, shown in gray
const optionColor = (value) => (value ? "text-ink" : "text-muted");

// options: texts, or [value, text, is it disabled]. isSmall: for rows of a list, lower and with less space around the text and the arrow
export const Select = ({ classes, isSmall, options, value, ...rest }) => html`<select ...${rest}
class="select appearance-none bg-field ring-1 ring-inset ring-edge outline outline-transparent ${optionColor(value)}
  ${isSmall ? "h-5 pl-1.5 pr-4" : "h-6 pl-2 pr-7"} rounded disabled:text-muted ${classes}"
style=${`background-image:${ARROW}; background-repeat:no-repeat;
  background-position:right ${isSmall ? 3 : 8}px center; background-size:12px`}>
  ${options.map(x => Array.isArray(x) ? h('option', {
    value: x[0], selected: x[0] == value, disabled: !!x[2], class: optionColor(!x[2] && x[0]),
  }, x[1]) : x)}
<//>`;

// Positions of the tooltip and its arrow. The arrow points to the middle of an icon button
const TOOLTIP_ALIGN = {
  center: ["left-1/2 -translate-x-1/2", "left-1/2 -translate-x-1/2"],
  left: ["left-0", "left-3.5"],
  right: ["right-0", "right-3.5"],
};

// Show a text below the children when the mouse is over them.
// align: "center", or "left" / "right" for children at the edge, where a centered text gets cut off
// Only the appearance is animated. Otherwise, tooltips fade out when the page loads
export const Tooltip = ({ text, align = "center", children }) => html`<span class="relative inline-flex group">
  ${children}
  <span
    role="tooltip"
    class="absolute top-full mt-2 ${TOOLTIP_ALIGN[align][0]} ${TOOLTIP}
      invisible opacity-0 group-hover:visible group-hover:opacity-100
      group-hover:transition-opacity group-hover:duration-150"
  >
    <span class="absolute -top-1 h-2 w-2 rotate-45 bg-neutral-300 ${TOOLTIP_ALIGN[align][1]}" />
    ${text}
  <//>
<//>`;

const BLUE = `enabled:text-link enabled:bg-accent/15 enabled:ring-accent
  enabled:hover:text-white enabled:hover:bg-accent/40 enabled:hover:ring-link`;
const RED = `enabled:text-red-300 enabled:bg-red-500/15 enabled:ring-red-500/75
  enabled:hover:text-red-100 enabled:hover:bg-red-500/30 enabled:hover:ring-red-400`;

// Colors are animated only under the mouse
// isBusy: show a spinner
export function Button({ title, onclick, disabled, classes, icon, isRed, isBusy, ...rest }) {
  const sigSpin = useSignal(false);
  const isSpinning = isBusy || sigSpin.value;
  // If onclick() returns a promise, show a spinner until it is done
  const onpress = () => {
    const promise = onclick?.();
    if (!promise?.finally) return;
    sigSpin.value = true;
    promise.finally(() => (sigSpin.value = false));
  };
  const styles = `ring-1 ring-inset ${isRed ? RED : BLUE}
    enabled:active:scale-95 hover:transition
    focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link
    disabled:text-neutral-500 disabled:ring-edge`;
  return html`
<button type="button"
  class="relative inline-flex justify-center items-center h-6 rounded px-2.5 font-semibold ${styles} ${classes ?? ''}"
  ...${rest} onclick=${onpress} disabled=${disabled || isSpinning} >
  ${isSpinning && html`
    <span
      aria-hidden="true"
      class="absolute inset-0 flex items-center justify-center"
    >
      <span class="h-3 w-3 rounded-full border-2 border-link/30 border-t-link animate-spin"><//>
    <//>
  `}
  <span class="inline-flex items-center gap-2 ${isSpinning ? 'opacity-0' : ''}">
    <span class=${title ? '' : 'hidden'}>${title}<//>
    <${Icon} name=${icon} classes="${icon ? '' : 'hidden'}" />
  <//>
<//>`
};

// Icon buttons without gaps between them. buttons: list of [title, icon, isEnabled, onclick,
// isBusy]. align: see Tooltip. Borders of neighbours overlap, enabled buttons are drawn over
// disabled ones
export const ButtonSet = ({ buttons, align }) => html`<div class="flex items-center">
  ${buttons.map(([title, icon, isEnabled, onclick, isBusy], i) => html`<${Tooltip} text=${title} align=${align}>
    <${Button}
      icon=${icon}
      isRed=${icon === "stop"}
      isBusy=${isBusy}
      classes="enabled:z-[1] focus-visible:z-10 ${i > 0 ? "rounded-l-none -ml-px" : ""}
        ${i < buttons.length - 1 ? "rounded-r-none" : ""}"
      aria-label=${title}
      disabled=${!isEnabled}
      onclick=${onclick}
    />
  <//>`)}
<//>`;
