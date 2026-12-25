// AI agent section of the right panel: how to connect Claude or ChatGPT, and what it does. See agent.js

import { html, useEffect, useLayoutEffect, useRef, useSignal } from "./bundle.js";
import { clearAgent, offerTools, PROMPT, sigAgent } from "./agent.js";
import { Button, Icon, Link } from "./controls.js";

// Link in the title of the section
export const AgentTitle = () => html`AI agent
  ${sigAgent.value.items.length > 0 && html`<button
    type="button"
    class="text-link hover:text-ink"
    title="Clear the list"
    aria-label="Clear the list"
    onclick=${clearAgent}
  ><${Icon} name="trash" css="width:0.8rem; height:0.8rem" /><//>`}`;

// How to connect an AI agent to this tab
function Intro() {
  const sigIsCopied = useSignal(false);
  const oncopy = async () => {
    await navigator.clipboard.writeText(PROMPT);
    sigIsCopied.value = true;
    setTimeout(() => (sigIsCopied.value = false), 2000);
  };
  return html`<div class="text-xs text-muted">
    <p class="mb-2">
      Install the <${Link}
        href="https://support.claude.com/en/articles/12012173-getting-started-with-claude-in-chrome"
      >Claude<//> or <${Link}
        href="https://learn.chatgpt.com/docs/chrome-extension"
      >ChatGPT<//> extension for Chrome, and give it this prompt with your task:
    <//>
    <${Button}
      title=${sigIsCopied.value ? "Copied" : "Copy prompt"}
      icon=${sigIsCopied.value ? "check" : "copy"}
      classes="w-32"
      onclick=${oncopy}
    />
  <//>`;
}

// One action of the AI agent
const Item = ({ text, isError }) => html`<div
  class="flex items-center gap-1.5 text-xs ${isError ? "text-red-400" : "text-muted"}"
>
  <${Icon} name=${isError ? "close" : "chevron-right"} css="flex:none; width:10px; height:10px; stroke-width:4px" />
  <span class="min-w-0 truncate" title=${text}>${text}<//>
<//>`;

export function AgentPanel({ sigState }) {
  const { items, result } = sigAgent.value;
  const box = useRef();
  useEffect(() => offerTools(sigState), []);
  useLayoutEffect(() => {
    box.current.scrollTop = box.current.scrollHeight; // Show the last action
  }, [items]);

  // The AI agent reads the text of <article>, it can be hidden
  return html`
    <div ref=${box} class="flex-grow min-h-0 overflow-auto px-3 py-1 flex flex-col gap-1">
      ${!items.length && html`<${Intro} />`}
      ${items.map((x) => html`<${Item} key=${x.id} ...${x} />`)}
    <//>
    <article class="hidden">${result}<//>
  `;
}
