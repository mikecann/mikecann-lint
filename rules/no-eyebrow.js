// No eyebrows or kickers: the small (often all-caps) label above a heading
// that says what the heading already says. They're a very common AI design
// smell, and Mike has had them taken out by hand again and again: PGLOA's
// PageHeader (Jul 2026), about 20 places in Let's Build It (Aug 2026),
// Threadbear (4 Nov 2026). Cannvas still had six `<p className="eyebrow">`
// above an `<h1>`.
//
// Flags an element named for one (a class, a style or a component called
// eyebrow, kicker or overline), and a short all-caps label (Tailwind's
// `uppercase`, or `textTransform: "uppercase"`) that comes straight before a
// heading (h1-h3, or a component named ...Title or ...Heading) in the same
// parent. All-caps badges, table headers and buttons not above a heading pass.

const NAMED = /eyebrow|kicker/i;
const HEADINGS = new Set(["h1", "h2", "h3"]);
// Controls, cells and links say something of their own, even in capitals.
const NOT_LABELS = new Set(["button", "a", "th", "td", "label", "option", "input", "select", "textarea", "li", "Link", "NavLink", "Button", "Pressable", "TouchableOpacity"]);
const MAX_CHARS = 40;
const MAX_WORDS = 6;

function elementName(node) {
  const name = node.openingElement.name;
  if (name.type === "JSXIdentifier") return name.name;
  if (name.type === "JSXMemberExpression") return name.property.name;
  if (name.type === "JSXNamespacedName") return name.name.name;
  return "";
}

// A class or style name that calls the element an eyebrow. Tailwind's own
// `overline` is a text decoration, so only longer names count for that word.
function namesOne(token) {
  if (NAMED.test(token)) return true;
  const last = token.split(":").pop();
  return /overline/i.test(last) && last.toLowerCase() !== "overline";
}

// The static class tokens and style names an expression can produce:
// strings, template parts, cn()/clsx() arguments, object keys, `styles.x`.
function namesIn(node, out = []) {
  if (!node) return out;
  switch (node.type) {
    case "Literal":
      if (typeof node.value === "string") out.push(...node.value.split(/\s+/).filter(Boolean));
      break;
    case "TemplateLiteral":
      for (const q of node.quasis) out.push(...(q.value.cooked ?? "").split(/\s+/).filter(Boolean));
      for (const e of node.expressions) namesIn(e, out);
      break;
    case "JSXExpressionContainer":
      namesIn(node.expression, out);
      break;
    case "CallExpression":
      for (const a of node.arguments) namesIn(a, out);
      break;
    case "ArrayExpression":
      for (const e of node.elements) namesIn(e, out);
      break;
    case "ObjectExpression":
      for (const p of node.properties)
        if (p.type === "Property") {
          if (p.key.type === "Identifier" && !p.computed) out.push(p.key.name);
          else if (p.key.type === "Literal") namesIn(p.key, out);
        }
      break;
    case "ConditionalExpression":
      namesIn(node.consequent, out);
      namesIn(node.alternate, out);
      break;
    case "LogicalExpression":
      namesIn(node.left, out);
      namesIn(node.right, out);
      break;
    case "MemberExpression":
      if (!node.computed && node.property.type === "Identifier") out.push(node.property.name);
      else if (node.computed) namesIn(node.property, out);
      break;
    case "Identifier":
      out.push(node.name);
      break;
    default:
  }
  return out;
}

function attribute(element, ...names) {
  return element.openingElement.attributes.find((a) => a.type === "JSXAttribute" && names.includes(a.name.type === "JSXIdentifier" ? a.name.name : ""));
}

function isUppercaseObject(node) {
  return (
    node?.type === "ObjectExpression" &&
    node.properties.some(
      (p) => p.type === "Property" && !p.computed && (p.key.name ?? p.key.value) === "textTransform" && p.value.type === "Literal" && p.value.value === "uppercase",
    )
  );
}

// `style={...}`: an inline object, a `styles.x` whose sheet in this file
// says uppercase, or an array of those.
function styleIsUppercase(node, sheets) {
  if (!node) return false;
  switch (node.type) {
    case "JSXExpressionContainer":
      return styleIsUppercase(node.expression, sheets);
    case "ObjectExpression":
      return isUppercaseObject(node);
    case "ArrayExpression":
      return node.elements.some((e) => styleIsUppercase(e, sheets));
    case "LogicalExpression":
      return styleIsUppercase(node.right, sheets);
    case "ConditionalExpression":
      return styleIsUppercase(node.consequent, sheets) && styleIsUppercase(node.alternate, sheets);
    case "MemberExpression":
      return (
        node.object.type === "Identifier" &&
        !node.computed &&
        node.property.type === "Identifier" &&
        sheets.has(`${node.object.name}.${node.property.name}`)
      );
    default:
      return false;
  }
}

function isUppercase(element, sheets) {
  const cls = attribute(element, "className", "class");
  if (cls && namesIn(cls.value).some((t) => t.split(":").pop() === "uppercase")) return true;
  const style = attribute(element, "style");
  return Boolean(style && styleIsUppercase(style.value, sheets));
}

// The element's text, if it's all static; null if any of it is computed.
function staticText(element) {
  let text = "";
  for (const child of element.children) {
    if (child.type === "JSXText") text += child.value;
    else if (child.type === "JSXElement") {
      const inner = staticText(child);
      if (inner === null) return null;
      text += ` ${inner}`;
    } else if (child.type === "JSXExpressionContainer") {
      const e = child.expression;
      if (e.type === "JSXEmptyExpression") continue;
      if (e.type === "Literal" && typeof e.value === "string") text += e.value;
      else return null;
    } else return null;
  }
  return text.replace(/\s+/g, " ").trim();
}

function isShortLabel(element) {
  const text = staticText(element);
  if (!text || !/\p{L}/u.test(text)) return false;
  return text.length <= MAX_CHARS && text.split(" ").length <= MAX_WORDS;
}

function isHeading(element) {
  const name = elementName(element);
  return HEADINGS.has(name) || /^[A-Z]\w*(Title|Heading)$/.test(name) || name === "Heading" || name === "Title";
}

// The next sibling that renders something, skipping whitespace and comments.
function nextSibling(element) {
  const parent = element.parent;
  if (parent?.type !== "JSXElement" && parent?.type !== "JSXFragment") return null;
  const kids = parent.children.filter(
    (c) => !(c.type === "JSXText" && !c.value.trim()) && !(c.type === "JSXExpressionContainer" && c.expression.type === "JSXEmptyExpression"),
  );
  const next = kids[kids.indexOf(element) + 1];
  return next?.type === "JSXElement" ? next : null;
}

export default {
  meta: {
    type: "suggestion",
    docs: { description: "No eyebrow or kicker labels above headings" },
    schema: [],
    messages: {
      named:
        "\"{{name}}\" is an eyebrow (a kicker): a small label above a heading. It's a very common AI design smell, and Mike has had them removed from PGLOA, Let's Build It, Threadbear and Cannvas. Drop the label: the heading already says what this is. If the label carries something the heading doesn't, put it in the heading itself or the text under it.",
      uppercase:
        "A short all-caps label right before a heading is an eyebrow (a kicker), a very common AI design smell that Mike keeps having removed. Drop the label: the heading already says what this is. If it carries something the heading doesn't, put it in the heading itself or the text under it. If it's really a badge or status, not a section label, say so in a disable comment.",
    },
  },
  create(context) {
    // `styles.x` keys whose style object says textTransform: "uppercase",
    // from StyleSheet.create({...}) or a plain object in this file.
    const sheets = new Set();
    const elements = [];
    return {
      VariableDeclarator(node) {
        if (node.id.type !== "Identifier" || !node.init) return;
        let init = node.init;
        if (init.type === "CallExpression" && init.arguments[0]?.type === "ObjectExpression") init = init.arguments[0];
        if (init.type !== "ObjectExpression") return;
        for (const p of init.properties)
          if (p.type === "Property" && !p.computed && isUppercaseObject(p.value)) sheets.add(`${node.id.name}.${p.key.name ?? p.key.value}`);
      },
      JSXElement(node) {
        elements.push(node);
      },
      "Program:exit"() {
        for (const element of elements) {
          const name = elementName(element);
          const styling = ["className", "class", "style"].map((a) => attribute(element, a)).filter(Boolean);
          // MUI's Typography variant="overline" is the eyebrow style itself.
          const variant = attribute(element, "variant");
          const named =
            [name, ...styling.flatMap((a) => namesIn(a.value))].find((t) => t && namesOne(t)) ??
            (variant ? namesIn(variant.value).find((t) => /eyebrow|kicker|overline/i.test(t)) : undefined);
          if (named) {
            context.report({ node: element.openingElement, messageId: "named", data: { name: named } });
            continue;
          }
          if (NOT_LABELS.has(name) || isHeading(element)) continue;
          const next = nextSibling(element);
          if (next && isHeading(next) && isUppercase(element, sheets) && isShortLabel(element))
            context.report({ node: element.openingElement, messageId: "uppercase" });
        }
      },
    };
  },
};
