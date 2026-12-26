import { html, useRef, useSignal } from "./bundle.js";
import { Icon } from "./controls.js";
import { update } from "./util.js";

const MIN_SIZE = 7; // Smallest size of an open panel
const TITLE_SIZE = "1.75rem"; // Height of a title, a line of text and py-1
const OPPOSITE = { bottom: "top", left: "right", right: "left" };

// Panels in a row or in a column: [{ name, title, size, content }]. title is optional and
// stays visible when the panel is shut, size is the default one. Heights are percent of all
// panels together, widths are percent of the window: left and right panels do not depend on
// each other.
// The first panel is the main area: it is always open and takes the space that is left.
// The rest are at the given side of it: "bottom", "left" or "right".
// Drag a line to resize the two open panels next to it, double click to reset the size,
// click the button on the line to snap the panel shut or open.
// The layout { size, open } of a panel is stored in sigState.value[panel name]
export function Panels({ sigState, side = "bottom", panels }) {
  const root = useRef();
  const sigDrag = useSignal({}); // Changes of the layout while a line is being dragged
  const isBottom = side === "bottom";
  // Snapping is animated. Dragging is not, the line must stay under the mouse
  const transition = Object.keys(sigDrag.value).length ? "" : "transition-size";
  const length = isBottom ? "height" : "width";
  const unit = isBottom ? "%" : "vw";

  const layout = panels.map(({ name, size }) => (
    { size, open: true, ...sigState.value[name], ...sigDrag.value[name] }));
  const save = (changes) => update(sigState, changes);

  // Panels and lines alternate, so panel i is child i * 2
  const getRect = (i) => root.current.children[i * 2].getBoundingClientRect();
  const toPercent = (pixels) =>
    (pixels / (isBottom ? root.current.getBoundingClientRect().height : window.innerWidth)) * 100;

  // Get the layout with a new size of panel i, at the expense of the open panel before it
  const resize = (i, size) => {
    const sizes = layout.map((x, k) => (x.open ? toPercent(getRect(k)[length]) : x.size));
    const before = layout.findLastIndex((x, k) => k < i && x.open);
    const sum = sizes[before] + sizes[i];
    sizes[i] = Math.min(sum - MIN_SIZE, Math.max(MIN_SIZE, size));
    sizes[before] = sum - sizes[i];
    return Object.fromEntries(
      panels.map(({ name }, k) => [name, { ...layout[k], size: sizes[k] }]).slice(1));
  };

  const onmove = (ev, i) => {
    if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return;
    const { bottom, left, right } = getRect(i);
    const { clientX: x, clientY: y } = ev;
    const pixels = { bottom: bottom - y, left: x - left, right: right - x }[side];
    sigDrag.value = resize(i, toPercent(pixels));
  };
  const onend = () => {
    save(sigDrag.value);
    sigDrag.value = {};
  };

  const renderLine = ({ name, title, size: defaultSize }, i, { size, open }) => html`<div
    class="group relative z-20 flex-none select-none touch-none ${isBottom ? "border-t" : "border-l"}
      ${open ? `hover:border-accent active:border-accent ${isBottom ? "cursor-row-resize" : "cursor-col-resize"}` : ""}"
    onpointerdown=${(ev) => open && ev.button === 0 && ev.currentTarget.setPointerCapture(ev.pointerId)}
    onpointermove=${(ev) => onmove(ev, i)}
    onlostpointercapture=${onend}
    ondblclick=${() => open && save(resize(i, defaultSize))}
  >
    <div class="absolute ${isBottom ? "inset-x-0 -top-1 h-2" : "inset-y-0 -left-1 w-2"} ${open ? "" : "hidden"}" />
    <button
      type="button"
      title=${open ? "Hide panel" : "Show panel"}
      class="absolute flex items-center justify-center cursor-pointer
        rounded border border-edge bg-handle text-muted group-active:border-accent
        group-hover:border-accent group-hover:bg-selected group-hover:text-ink
        ${isBottom
        ? `left-1/2 -translate-x-1/2 w-12 h-[15px] ${open || title ? "top-0 -translate-y-1/2" : "bottom-0"}`
        : `top-1/2 -translate-y-1/2 w-[15px] h-12 ${open ? "left-0 -translate-x-1/2" : `${side}-0`}`}"
      onpointerdown=${(ev) => ev.stopPropagation()}
      ondblclick=${(ev) => ev.stopPropagation()}
      onclick=${() => save({ [name]: { size, open: !open } })}
    >
      <${Icon} name="chevron-${open ? side : OPPOSITE[side]}" css="width:7px; height:7px; stroke-width:3.5px" />
    <//>
  <//>`;

  return html`<div
    ref=${root}
    class="isolate flex-grow min-w-0 min-h-0 flex
      ${{ bottom: "flex-col", left: "flex-row-reverse", right: "flex-row" }[side]}"
  >
    ${panels.map((panel, i) => {
      const { size, open } = layout[i];
      const min = open ? `${MIN_SIZE}${unit}` : panel.title ? TITLE_SIZE : "0px";
      const flex = i === 0 ? "1 1 0" : `0 1 ${open ? `${size}${unit}` : min}`;
      return html`
        ${i > 0 && renderLine(panel, i, layout[i])}
        <div
          class="overflow-hidden flex flex-col ${transition}"
          style="flex:${flex}; min-${length}:${min}"
        >
          ${panel.title && html`<div
            class="flex-none flex items-center justify-between gap-2 px-3 py-1 text-[11px] font-bold uppercase whitespace-nowrap"
          >${panel.title}<//>`}
          <div class="flex-grow min-h-0 flex flex-col ${transition} ${open ? "" : "invisible"}">${panel.content}<//>
        <//>
      `;
    })}
  <//>`;
}
