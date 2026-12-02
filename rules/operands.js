// What the left side of `a ?? b` or `a || b` does with each part of its type:
// returns it itself, hands on to `b`, or both. Read from TypeScript's type
// flags, so enum members, aliases and type parameters count as what they are.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// The same TypeScript 6 the lint tooling gets; loaded only for typed files.
let flags;
function typeFlags() {
  flags ??= require("typescript6").TypeFlags;
  return flags;
}

function resolve(checker, type) {
  return type.isTypeParameter?.() ? checker.getBaseConstraintOfType(type) : type;
}

function partsOf(type) {
  return type.isUnion() ? type.types : [type];
}

function isNullish(type) {
  const F = typeFlags();
  return (type.flags & (F.Undefined | F.Null)) !== 0;
}

function isFalsyLiteral(type) {
  const F = typeFlags();
  if (type.flags & F.BooleanLiteral) return type.intrinsicName === "false";
  if (type.flags & F.NumberLiteral) return type.value === 0;
  if (type.flags & F.StringLiteral) return type.value === "";
  if (type.flags & F.BigIntLiteral) return type.value.base10Value === "0";
  return false;
}

function isTruthy(type) {
  const F = typeFlags();
  if (type.flags & (F.Object | F.NonPrimitive | F.ESSymbolLike)) return true;
  return (type.flags & (F.BooleanLiteral | F.NumberLiteral | F.StringLiteral | F.BigIntLiteral)) !== 0 && !isFalsyLiteral(type);
}

// Parts the left never returns itself (it hands them on to the right).
export function dropped(type, operator) {
  return operator === "??" ? isNullish(type) : isNullish(type) || isFalsyLiteral(type);
}

// Whether the left can hand on to the right. A type parameter counts as its
// constraint; one with none can be anything.
export function handsOn(checker, type, operator) {
  const F = typeFlags();
  const resolved = resolve(checker, type);
  if (!resolved) return true;
  return partsOf(resolved).some((part) => {
    if (part.isTypeParameter?.()) return handsOn(checker, part, operator);
    if (operator === "??") return (part.flags & (F.Undefined | F.Null | F.Void | F.AnyOrUnknown)) !== 0;
    return !isTruthy(part);
  });
}
