// AI agent section of the right panel: how to connect Claude or ChatGPT, and what it does. See agent.js

import { html, useEffect, useLayoutEffect, useRef, useSignal } from "./bundle.js";
import { clearAgent, offerTools, PROMPT, sigAgent, undo } from "./agent.js";
import { Button, Icon } from "./controls.js";
import { canUndo } from "./tools.js";

// Link in the title of the section
export const AgentTitle = () => html`AI agent
  ${sigAgent.value.items.length > 0 && html`<button
    type="button"
    class="font-normal normal-case text-link hover:underline"
    title="Clear the list and keep the changes"
    onclick=${clearAgent}
  >clear<//>`}`;

const Link = ({ href, children }) => html`<a
  href=${href}
  target="_blank"
  rel="noreferrer"
  class="text-link hover:underline"
>${children}<//>`;

// How to connect an AI agent to this tab
function Intro() {
  const sigIsCopied = useSignal(false);
  const oncopy = async () => {
    await navigator.clipboard.writeText(PROMPT);
    sigIsCopied.value = true;
    setTimeout(() => (sigIsCopied.value = false), 2000);
  };
  return html`<div class="text-xs text-muted">
    Claude or ChatGPT can edit, build, flash and debug this project, right in this tab:
    <ol class="my-2 pl-5 list-decimal">
      <li>
        Install a Chrome extension: <${Link}
          href="https://support.claude.com/en/articles/12012173-getting-started-with-claude-in-chrome"
        >Claude<//> (needs a paid plan) or <${Link}
          href="https://learn.chatgpt.com/docs/chrome-extension"
        >ChatGPT<//>
      <//>
      <li>Copy the prompt, change the task and give it to the AI<//>
    <//>
    <${Button} title=${sigIsCopied.value ? "Copied" : "Copy prompt"} onclick=${oncopy} />
  <//>`;
}

// One action of the AI agent
const Item = ({ text, isError }) => html`<div
  class="flex items-center gap-1.5 text-xs ${isError ? "text-red-400" : "text-muted"}"
>
  <${Icon} name=${isError ? "close" : "chevron-right"} css="flex:none; width:10px; height:10px; stroke-width:4px" />
  <span class="min-w-0 truncate" title=${text}>${text}<//>
<//>`;

// The AI agent wants to do something that the user must allow
const Approval = ({ text, resolve }) => html`<div class="p-2 rounded ring-1 ring-inset ring-accent">
  <div class="mb-2">Allow the AI agent to do this? <b>${text}<//><//>
  <div class="flex flex-wrap gap-2">
    <${Button} title="Allow" onclick=${() => resolve("yes")} />
    <${Button} title="Always allow" onclick=${() => resolve("always")} />
    <${Button} title="Don't allow" isRed=${true} onclick=${() => resolve("no")} />
  <//>
<//>`;

export function AgentPanel({ sigState }) {
  const { items, approval, result } = sigAgent.value;
  const box = useRef();
  useEffect(() => offerTools(sigState), []);
  useLayoutEffect(() => {
    box.current.scrollTop = box.current.scrollHeight; // Show the last action
  }, [items, approval]);

  // The AI agent reads the text of <article>, it can be hidden
  return html`
    <div ref=${box} class="flex-grow min-h-0 overflow-auto px-3 py-1 flex flex-col gap-1">
      ${!items.length && html`<${Intro} />`}
      ${items.map((x) => html`<${Item} key=${x.id} ...${x} />`)}
      ${approval && html`<${Approval} ...${approval} />`}
      ${canUndo(sigState.value) && html`<div class="mt-1">
        <${Button} title="Undo changes" onclick=${() => undo(sigState)} />
      <//>`}
    <//>
    <article class="hidden">${result}<//>
  `;
}
