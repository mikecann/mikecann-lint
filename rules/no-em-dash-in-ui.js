// No em dashes in UI copy. They read as AI-written, and Mike takes them out
// (Threadbear's AGENTS.md: "no em dashes"). Measured before this rule: 9 real
// ones across Earshot, Photobook, Let's Build It and Port Geo.
//
// Flags JSX text, and strings in JSX attributes and children, that use an em
// dash to join words. A lone "—" (with only spaces around it) as the
// placeholder for an empty value passes. No fix: the right punctuation
// depends on the sentence.

const DASH = "—";
// Attributes that never reach the screen as text.
const NOT_TEXT = new Set(["className", "class", "style", "key", "id", "href", "src", "to", "d", "viewBox", "testID", "data-testid"]);

function hasWords(text) {
  return /[\p{L}\p{N}]/u.test(text);
}

function dashed(text) {
  return text.includes(DASH) || text.includes("&mdash;");
}

export default {
  meta: {
    type: "suggestion",
    docs: { description: "No em dashes joining words in UI text" },
    schema: [],
    messages: {
      dash:
        "An em dash (—) in UI text. Mike's UI copy doesn't use them; they read as AI-written. Rewrite it with a comma, full stop, colon or brackets (\"Saved — 2 files\" becomes \"Saved: 2 files\"). A lone \"—\" as the placeholder for an empty value is fine.",
    },
  },
  create(context) {
    // Point at the dash itself: JSX text often runs over several lines.
    const report = (node) => {
      const raw = context.sourceCode.getText(node);
      const at = [raw.indexOf(DASH), raw.indexOf("&mdash;"), raw.indexOf("\\u2014")].filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
      const start = context.sourceCode.getLocFromIndex(node.range[0] + at);
      context.report({ node, loc: { start, end: { line: start.line, column: start.column + 1 } }, messageId: "dash" });
    };

    // Strings an expression shows as they are: literals, templates, and the
    // branches of `a ? "x" : "y"` and `a ?? "x"`. Not call arguments or objects.
    const check = (node) => {
      if (!node) return;
      switch (node.type) {
        case "Literal":
          if (typeof node.value === "string" && dashed(node.value) && hasWords(node.value)) report(node);
          break;
        case "TemplateLiteral": {
          // `${a} — ${b}` joins two values, so expressions count as words.
          const text = node.quasis.map((q) => q.value.cooked ?? "").join("x");
          if (dashed(text) && hasWords(text)) report(node);
          for (const e of node.expressions) check(e);
          break;
        }
        case "ConditionalExpression":
          check(node.consequent);
          check(node.alternate);
          break;
        case "LogicalExpression":
          check(node.left);
          check(node.right);
          break;
        default:
      }
    };

    return {
      JSXText(node) {
        if (!dashed(node.value)) return;
        if (hasWords(node.value)) {
          report(node);
          return;
        }
        // Only a dash: a placeholder on its own, but `{a} — {b}` joins two things.
        const kids = node.parent.children ?? [];
        const shown = (c) => !(c.type === "JSXText" && !c.value.trim()) && !(c.type === "JSXExpressionContainer" && c.expression.type === "JSXEmptyExpression");
        const at = kids.indexOf(node);
        if (kids.slice(0, at).some(shown) && kids.slice(at + 1).some(shown)) report(node);
      },
      JSXExpressionContainer(node) {
        if (node.parent.type === "JSXAttribute") return;
        check(node.expression);
      },
      JSXAttribute(node) {
        const name = node.name.type === "JSXIdentifier" ? node.name.name : node.name.name.name;
        if (NOT_TEXT.has(name) || /ClassName$|Style$/.test(name) || !node.value) return;
        check(node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value);
      },
    };
  },
};
