// A small subset of GNU make: variables, explicit rules and recipes.
// Anything else (functions, conditionals, pattern rules, shell operators)
// throws an error, so that a Makefile is never built the wrong way silently

// Makefile variables of this IDE: use its compiler and its C library, picolibc
export const MAKE_VARS = {
  CLANG: "clang",
  OBJCOPY: "llvm-objcopy",
  LIBC_CFLAGS: "",
  LIBC_LDFLAGS: "-lc -lclang_rt.builtins",
};

// Expand $(NAME), ${NAME}, $@, $<, $^ and $$ in the text
function expand(text, vars, auto = {}, seen = []) {
  return text.replace(/\$(?:\(([^()]*)\)|\{([^{}]*)\}|(.))/g, (all, a, b, c) => {
    if (c === "$") return "$";
    const name = a ?? b ?? c;
    if (name in auto) return auto[name];
    if (!/^[\w.-]+$/.test(name)) throw new Error(`make: unsupported: ${all}`);
    if (seen.includes(name)) throw new Error(`make: variable ${name} references itself`);
    return expand(vars[name] ?? "", vars, auto, [...seen, name]);
  });
}

// Split a command line into arguments, like shell does
function splitArgs(line) {
  const args = [];
  let arg = null; // Current argument, null between arguments
  let quote = ""; // Current quote character
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && '"\\$`'.includes(line[i + 1])) arg += line[++i];
      else arg += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      arg ??= "";
    } else if (/\s/.test(c)) {
      if (arg !== null) args.push(arg);
      arg = null;
    } else if ("|&;<>`".includes(c)) {
      throw new Error(`make: shell operator ${c} is not supported: ${line}`);
    } else {
      arg = (arg ?? "") + (c === "\\" ? (line[++i] ?? "") : c);
    }
  }
  if (quote) throw new Error(`make: unterminated quote: ${line}`);
  if (arg !== null) args.push(arg);
  return args;
}

// Parse Makefile text. Overrides are variables that take priority over the
// Makefile ones, like "make NAME=VALUE" does. Return { vars, rules, first }:
// rules is { target: { deps, recipe } }, first is the default target
export function parseMakefile(text, overrides = {}) {
  const vars = { ...overrides };
  const rules = {};
  let first = null; // Default target
  let current = []; // Targets that get the recipe lines that follow

  for (const line of text.replace(/\r/g, "").replace(/\\\n[ \t]*/g, " ").split("\n")) {
    if (line.startsWith("\t")) {
      if (line.trim()) current.forEach((t) => rules[t].recipe.push(line.trim()));
      continue;
    }
    const s = line.replace(/(^|[^\\])#.*$/, "$1").trim();
    if (!s) continue;

    const assign = s.match(/^([\w.-]+)\s*(=|:=|::=|\?=|\+=)\s*(.*)$/);
    if (assign) {
      const [, name, op, value] = assign;
      current = [];
      if (name in overrides) continue;
      if (op === "?=") vars[name] ??= value;
      else if (op === "+=") vars[name] = name in vars ? `${vars[name]} ${value}` : value;
      else vars[name] = op === "=" ? value : expand(value, vars).replaceAll("$", "$$$$");
      continue;
    }

    const rule = expand(s, vars).match(/^([^:=]+):(?![:=])([^;=]*)$/);
    if (!rule || rule[0].includes("%")) throw new Error(`make: unsupported line: ${s}`);
    current = rule[1].trim().split(/\s+/);
    const deps = rule[2].split(/\s+/).filter((x) => x && x !== "|");
    for (const t of current) {
      rules[t] ??= { deps: [], recipe: [] };
      rules[t].deps.push(...deps);
      if (!t.startsWith(".")) first ??= t;
    }
  }
  return { vars, rules, first };
}

// Return true if the Makefile is valid, and its default target is built with clang
export function usesClang(makefile) {
  const seen = new Set(); // Visited targets
  try {
    const { vars, rules, first } = parseMakefile(makefile, MAKE_VARS);
    const visit = (name) => {
      if (seen.has(name) || !rules[name]) return false;
      seen.add(name);
      const { deps, recipe } = rules[name];
      const isClang = (cmd) => /^[@+\s-]*(\S*\/)?clang\s/.test(expand(cmd, vars, { "@": "", "<": "", "^": "" }));
      return recipe.some(isClang) || deps.some(visit);
    };
    return visit(first);
  } catch {
    return false; // Not supported by make()
  }
}

// Build a target. Parameters:
//   makefile - Makefile text
//   files    - project files, { path: contents }. Commands add their output here
//   run      - async function (args), executes one command, throws on failure
//   target   - what to build. Default: the first target in the Makefile
//   vars     - variables that override the Makefile ones
//   log      - called with every command line before it is executed
// Files have no timestamps here. Therefore a target is built if it does not
// exist, or if any of its dependencies was built. To rebuild, delete the target
export async function make({ makefile, files, run, target, vars, log = () => {} }) {
  const mk = parseMakefile(makefile, vars);
  const done = {}; // Visited targets: true if built, false if up to date
  const exists = (name) =>
    name in files || Object.keys(files).some((f) => f.startsWith(`${name}/`));

  async function build(name, parent) {
    if (name in done) return done[name];
    const rule = mk.rules[name];
    if (!rule) {
      if (exists(name)) return (done[name] = false);
      const by = parent ? `, needed by '${parent}'` : "";
      throw new Error(`make: no rule to make target '${name}'${by}`);
    }
    done[name] = false; // Breaks circular dependencies
    let stale = !exists(name);
    for (const dep of rule.deps) if (await build(dep, name)) stale = true;
    if (!stale) return false;

    const deps = [...new Set(rule.deps)];
    const auto = { "@": name, "<": deps[0] ?? "", "^": deps.join(" ") };
    for (const cmd of rule.recipe) {
      const [, flags, body] = cmd.match(/^([@+-]*)\s*(.*)$/);
      const line = expand(body, mk.vars, auto).trim();
      if (!line) continue;
      if (!flags.includes("@")) log(line.replace(/\s+/g, " "));
      try {
        await run(splitArgs(line));
      } catch (err) {
        if (!flags.includes("-")) throw new Error(`make: [${name}] ${err.message}`);
        log(`make: [${name}] ${err.message} (ignored)`);
      }
    }
    return (done[name] = true);
  }

  target ??= mk.first;
  if (!target) throw new Error("make: no targets");
  await build(target);
}
