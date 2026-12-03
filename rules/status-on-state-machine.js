// In Mike's Convex apps, any row that moves through steps (a status, a job, a
// payment, a signup) runs on his state machines library,
// @convex-dev/state-machines (standing order, 17 Nov 2026), so every step and
// the moves between them are written down in one place with a description.
// Measured before this rule, about 13 of 18 such fields were real
// lifecycles still held as a string: PGLOA's newsletter emails, link and
// removal requests and members, Earshot's contact writes, Walkies' and
// Poddle's account deletion stage, Photobook's orders, Threadbear's tasks.
//
// Only on when the app uses the library. In a defineTable, flags a field
// named status, state, stage or phase (or ending Status, State, Stage,
// Phase) held as v.string() or a union of string literals. A machine's own
// state field (`state` or `<name>State`, a union of objects tagged with
// `kind`) isn't either, so it passes, as do booleans. Fields that aren't
// lifecycles go in the `ignore` option as "table.field".

const NAME = /^(status|state|stage|phase)$|(Status|State|Stage|Phase)$/;
// A field named `state` beside these is part of an address.
const ADDRESS = /^(postcode|postCode|zip|zipCode|postalCode|suburb|city|town|country|address|street|addressLine1|line1)$/;

function isV(node, method) {
  return (
    node?.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.property.name === method &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === "v"
  );
}

function keyName(property) {
  if (property.type !== "Property" || property.computed) return null;
  return property.key.type === "Identifier" ? property.key.name : typeof property.key.value === "string" ? property.key.value : null;
}

// The table's name: the defineSchema key, or the variable it's held in
// without a trailing "Table" (`waitlistSignupsTable` is `waitlistSignups`).
function tableName(call) {
  let at = call;
  // Climb out of `.index(...)`, `.searchIndex(...)` chains.
  while (at.parent && ((at.parent.type === "MemberExpression" && at.parent.object === at) || (at.parent.type === "CallExpression" && at.parent.callee === at)))
    at = at.parent;
  const parent = at.parent;
  if (parent?.type === "Property") return keyName(parent);
  if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") return parent.id.name.replace(/Table$/, "");
  return null;
}

// Each set of top-level fields: the object given to defineTable, a
// v.object, or each v.object of a v.union.
function fieldSets(node) {
  if (node?.type === "ObjectExpression") return [node];
  if (isV(node, "object")) return fieldSets(node.arguments[0]);
  if (isV(node, "union")) return node.arguments.flatMap(fieldSets);
  return [];
}

export default {
  meta: {
    type: "suggestion",
    docs: { description: "Lifecycle fields run on @convex-dev/state-machines" },
    schema: [
      {
        type: "object",
        properties: { ignore: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
    messages: {
      lifecycle:
        "`{{table}}.{{field}}` looks like a lifecycle (a row that moves through steps) held as {{what}}. In Mike's Convex apps lifecycles run on @convex-dev/state-machines: make it the machine's state (`state` or `<name>State`, a v.union of v.object({ kind: v.literal(...) })) and move it with defineMachine, with a description on every state and transition (see Let's Build It's convex/*/machine.ts; its widen/switch PR pairs show moving an existing table over). If it isn't a lifecycle (free text, or derived from something else), add \"{{table}}.{{field}}\" to this rule's `ignore` option in eslint.config.mjs, with a comment saying why.",
    },
  },
  create(context) {
    const ignore = new Set(context.options[0]?.ignore ?? []);
    const services = context.sourceCode.parserServices;
    const checker = services?.program && services.esTreeNodeToTSNodeMap ? services.program.getTypeChecker() : null;

    // A `const x = v.union(...)` in this file, followed through the identifier.
    const resolve = (node) => {
      if (node?.type !== "Identifier") return node;
      let scope = context.sourceCode.getScope(node);
      while (scope) {
        const variable = scope.set.get(node.name);
        if (variable) {
          const def = variable.defs[0];
          return def?.type === "Variable" && def.node.init && def.parent?.kind === "const" ? def.node.init : node;
        }
        scope = scope.upper;
      }
      return node;
    };

    // Through types, for a validator imported from another file: Convex's
    // validators carry `kind` ("string", "union", ...) and `type`.
    const typedKind = (node) => {
      if (!checker) return null;
      const type = checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));
      const prop = (name) => {
        const symbol = type.getProperty(name);
        return symbol ? checker.getTypeOfSymbolAtLocation(symbol, services.esTreeNodeToTSNodeMap.get(node)) : null;
      };
      const kind = prop("kind");
      if (!kind?.isStringLiteral()) return null;
      if (kind.value === "string") return "a string";
      if (kind.value !== "union") return null;
      const value = prop("type");
      if (!value) return null;
      const parts = (value.isUnion() ? value.types : [value]).filter((t) => !(t.flags & 32768) && !(t.flags & 65536)); // undefined, null
      return parts.length >= 2 && parts.every((t) => t.isStringLiteral()) ? "a union of strings" : null;
    };

    // "a string" / "a union of strings" when the validator is one, else null.
    const loose = (value) => {
      let node = resolve(value);
      if (isV(node, "optional")) node = resolve(node.arguments[0]);
      if (isV(node, "string")) return "a string";
      if (isV(node, "union")) {
        const members = node.arguments.map(resolve).filter((m) => !isV(m, "null"));
        const literals = members.filter((m) => isV(m, "literal") && typeof m.arguments[0]?.value === "string");
        return literals.length >= 2 && literals.length === members.length ? "a union of strings" : null;
      }
      if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && node.callee.object.type === "Identifier" && node.callee.object.name === "v") return null;
      return typedKind(value);
    };

    return {
      CallExpression(node) {
        const callee = node.callee;
        const name = callee.type === "Identifier" ? callee.name : callee.type === "MemberExpression" && !callee.computed ? callee.property.name : null;
        if (name !== "defineTable") return;
        const table = tableName(node) ?? "?";
        for (const fields of fieldSets(resolve(node.arguments[0]))) {
          const names = fields.properties.map(keyName);
          const address = names.some((n) => n && ADDRESS.test(n));
          for (const property of fields.properties) {
            const field = keyName(property);
            if (!field || !NAME.test(field) || ignore.has(`${table}.${field}`)) continue;
            if (field === "state" && address) continue;
            const what = loose(property.value);
            if (what) context.report({ node: property.key, messageId: "lifecycle", data: { table, field, what } });
          }
        }
      },
    };
  },
};
