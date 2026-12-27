export default function format(input: string, opts: Record<string, unknown>) {
  if (!input.trim()) throw Error("Enter JSON or choose a file.");
  if (input.length > 5000000)
    throw Error("Use JSON smaller than 5 million characters.");
  try {
    JSON.parse(input);
  } catch (error) {
    const position = String(error).match(/position (\d+)/)?.[1];
    const lines = position ? input.slice(0, +position).split("\n") : null;
    throw Error(
      lines
        ? "Invalid JSON at line " +
            lines.length +
            ", column " +
            (lines.at(-1)!.length + 1) +
            ". Check the preceding comma, quotes and brackets."
        : "Invalid JSON. Check quotes, commas and brackets.",
    );
  }
  if (opts.mode === "validate") return { text: input, message: "Valid JSON" };
  // Rewrite whitespace only. Preserve number literals, duplicate keys and escape sequences.
  const pretty = opts.mode === "format";
  const indent =
    opts.indent === "tabs" ? "\t" : opts.indent === "4 spaces" ? "    " : "  ";
  let depth = 0,
    output = "",
    prev = "";
  const newline = () => (pretty ? "\n" + indent.repeat(depth) : "");
  for (const [token] of input.matchAll(
    /"(?:[^"\\]|\\.)*"|[^\s"{}\[\],:]+|[^\s]/g,
  )) {
    const closing = token === "]" || token === "}";
    const afterOpen = prev === "[" || prev === "{";
    if (closing) depth--;
    if ((closing && !afterOpen) || (!closing && afterOpen) || prev === ",")
      output += newline();
    output += token === ":" && pretty ? ": " : token;
    if (token === "[" || token === "{") depth++;
    if (depth > 512 || output.length > 10000000)
      throw Error("JSON is too deeply nested or the output is too large.");
    prev = token;
  }
  return { text: output, message: "Valid JSON" };
}
