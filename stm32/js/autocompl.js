import { html, useEffect, useRef, useSignal } from "./bundle.js";
import { Input } from "./controls.js";

// Text field with a list of suggestions, those options that contain the text. oninput(text)
export function AutoComplete({ value, oninput, options, ...rest }) {
  const box = useRef();
  const sigIsOpen = useSignal(false);
  const sigSelected = useSignal(0); // Number of the suggestion that Enter takes
  const found = options.filter((x) => x.includes((value ?? "").toLowerCase()));

  const change = (text, isOpen) => {
    sigIsOpen.value = isOpen;
    sigSelected.value = 0;
    oninput(text);
  };

  const onkeydown = (ev) => {
    if (!sigIsOpen.value || !found.length) return;
    const move = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (ev.key === "Enter") change(found[sigSelected.value], false);
    if (move) sigSelected.value = (sigSelected.value + move + found.length) % found.length;
  };

  // Keep the selected line visible
  useEffect(() => {
    box.current.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }, [sigSelected.value]);

  return html`<div ref=${box} class="relative">
    <${Input}
      value=${value}
      autocomplete="off"
      onInput=${(ev) => change(ev.target.value, !!ev.target.value)}
      onKeyDown=${onkeydown}
      onBlur=${() => (sigIsOpen.value = false)}
      ...${rest}
    />
    ${sigIsOpen.value && html`<div
      class="px-1 w-full max-h-32 overflow-auto bg-panel ring-1 ring-edge absolute z-10"
    >
      ${found.map((text, i) => html`<div
        class="cursor-pointer ${i === sigSelected.value ? "active bg-selected" : ""}"
        onmousedown=${() => change(text, false)}
      >${text}<//>`)}
    <//>`}
  <//>`;
}
