import { html, useRef, useSignal } from "./bundle.js";

// Button arrows: [panel is open, panel is snapped shut]
const ARROWS = {
  bottom: ["6 9 12 15 18 9", "6 15 12 9 18 15"],
  left: ["15 6 9 12 15 18", "9 6 15 12 9 18"],
};

// Keep panel size between 10 and 90 percent
const clamp = (v) => Math.min(90, Math.max(10, v));

// Main area (children) plus a panel at the given side: "bottom" or "left".
// Drag the line between them to resize the panel, click the button on the line
// to snap it shut or open. defaultSize is percent of the whole area.
// Panel layout { size, open } is stored in sigState.value[name]
export function SnapPanel({ sigState, name, side, defaultSize, panel, children }) {
  const root = useRef();
  const sigSize = useSignal(null); // Size while the line is being dragged

  const { size: savedSize = defaultSize, open = true } = sigState.value[name] ?? {};
  const size = sigSize.value ?? savedSize;
  const isLeft = side === "left";

  const save = (changes) => {
    const layout = { size: savedSize, open, ...changes };
    sigState.value = { ...sigState.value, [name]: layout };
  };

  const stop = (ev) => ev.stopPropagation();
  const ondown = (ev) => {
    if (open && ev.button === 0) ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  const onmove = (ev) => {
    if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return;
    const rect = root.current.getBoundingClientRect();
    const part = isLeft
      ? (ev.clientX - rect.left) / rect.width
      : (rect.bottom - ev.clientY) / rect.height;
    sigSize.value = clamp(part * 100);
  };
  const onup = () => {
    if (sigSize.value !== null) save({ size: sigSize.value });
    sigSize.value = null;
  };

  return html` <div
    ref=${root}
    class="isolate flex-grow min-w-0 min-h-0 flex ${isLeft ? "flex-row-reverse" : "flex-col"}"
  >
    <div class="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col">${children}<//>
    <div
      class="relative z-20 flex-none select-none touch-none ${isLeft ? "border-l" : "border-t"}
        ${open ? "hover:border-teal-500" : ""}
        ${open ? (isLeft ? "cursor-col-resize" : "cursor-row-resize") : ""}
        ${sigSize.value === null ? "" : "border-teal-500"}"
      onpointerdown=${ondown}
      onpointermove=${onmove}
      onpointerup=${onup}
      onpointercancel=${() => (sigSize.value = null)}
      ondblclick=${() => open && save({ size: defaultSize })}
    >
      <div
        class="absolute ${isLeft ? "inset-y-0 -left-1 w-2" : "inset-x-0 -top-1 h-2"} ${open ? "" : "hidden"}"
      />
      <button
        type="button"
        title=${open ? "Hide panel" : "Show panel"}
        class="absolute flex items-center justify-center cursor-pointer
          rounded border border-neutral-600 bg-[#303030] text-neutral-400
          hover:border-teal-500 hover:bg-[#3a3a3a] hover:text-neutral-200
          ${isLeft
          ? `top-1/2 -translate-y-1/2 w-[15px] h-12 left-0 ${open ? "-translate-x-1/2" : ""}`
          : `left-1/2 -translate-x-1/2 w-12 h-[15px] ${open ? "top-0 -translate-y-1/2" : "bottom-0"}`}"
        onpointerdown=${stop}
        ondblclick=${stop}
        onclick=${() => save({ open: !open })}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points=${ARROWS[side][open ? 0 : 1]} />
        <//>
      <//>
    <//>
    <div
      class="min-w-0 min-h-0 overflow-hidden flex flex-col ${open ? "" : "hidden"}"
      style="flex:0 0 ${size}%"
    >
      ${panel}
    <//>
  <//>`;
}
