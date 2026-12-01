// Discriminated unions are tagged with `kind`, the way the state machines
// library and Let's Build It do. Ported from Let's Build It's rule; Mike asked
// for discriminated unions over loose optional fields in at least five threads
// (Apr-Nov 2026).

function isLiteralUnion(node) {
  if (node?.type === "TSLiteralType") return true;
  return node?.type === "TSUnionType" && node.types.every((t) => t.type === "TSLiteralType");
}

function typeTag(member) {
  if (member.type !== "TSTypeLiteral") return null;
  for (const m of member.members) {
    if (m.type !== "TSPropertySignature" || m.key.type !== "Identifier" || m.key.name !== "type") continue;
    if (isLiteralUnion(m.typeAnnotation?.typeAnnotation)) return m;
  }
  return null;
}

function hasKind(member) {
  return (
    member.type === "TSTypeLiteral" &&
    member.members.some((m) => m.type === "TSPropertySignature" && m.key.type === "Identifier" && m.key.name === "kind")
  );
}

export default {
  meta: {
    type: "suggestion",
    docs: { description: "Tag discriminated unions with `kind`, not `type`" },
    schema: [],
    messages: {
      kind: "Tag this union with `kind` instead of `type`, as the rest of the code does (and the state machines library tags its states). Rename the field in every member and where it's read. If something else fixes the name (the state machines library's events, a protocol or API's wire format), keep `type` and say which in an eslint-disable comment.",
    },
  },
  create(context) {
    return {
      TSTypeAliasDeclaration(node) {
        if (node.typeAnnotation.type !== "TSUnionType") return;
        // A tagged member already has a `kind` field, so the rename would collide.
        if (node.typeAnnotation.types.some((m) => typeTag(m) && hasKind(m))) return;
        for (const member of node.typeAnnotation.types) {
          const tag = typeTag(member);
          if (tag) context.report({ node: tag.key, messageId: "kind" });
        }
      },
    };
  },
};
